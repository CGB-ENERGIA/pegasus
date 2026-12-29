import { useEffect, useMemo, useRef, useState } from "react";
import { MapPin, Search } from "lucide-react";
import type { PlanVisitRow, PlanVisits as Answer } from "../../server/plan-visits";
import { cityLabel } from "../map/place-name";
import { BASE_LABELS } from "../map/team-groups";
import {
  RESULTS,
  VISIT_CHOICES_KEY,
  VISIT_PERIODS,
  dayToSave,
  daySummaries,
  detailOf,
  listRows,
  readVisitChoices,
  resultLabel,
  resultOf,
  savedDay,
  statusText,
  summaryOf,
  type VisitChoices,
  type VisitSummary
} from "../map/plan-visits-page";
import { clockOf } from "../map/site-days";
import { hours } from "../map/repetition-page";
import { GateLoader } from "./GateLoader";
import { Segmented } from "./controls";
import "./plan-visits.css";

type Loaded = Answer & { configured: boolean };

/** O servidor guarda a conta por 5 minutos; buscar com mais frequência só devolveria o mesmo. */
const REFRESH_MS = 5 * 60_000;
const count = (value: number, one: string, many: string) => `${value.toLocaleString("pt-BR")} ${value === 1 ? one : many}`;
const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const weekDay = (day: string) => new Date(`${day}T12:00:00-03:00`).toLocaleDateString("pt-BR", { weekday: "short", timeZone: "America/Fortaleza" }).replace(".", "");
const percent = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;

/** Um dia da faixa: a barra diz em quantas obras a equipe foi, e o número repete. */
function DayButton({ day, isToday, summary, on, onPick }: { day: string; isToday: boolean; summary: VisitSummary; on: boolean; onPick: () => void }) {
  const { checked, visited, total, results } = summary;
  const text = isToday ? `${visited} de ${visited + results.pending}` : checked ? `${visited} de ${checked}` : total ? "sem dado" : "sem obra";
  const whole = isToday ? visited + results.pending : checked;
  return (
    <button type="button" aria-pressed={on} onClick={onPick}>
      <span>{isToday ? "Hoje" : `${weekDay(day)} ${shortDay(day)}`}</span>
      <strong>{text}</strong>
      <i aria-hidden="true">{whole ? <b style={{ width: percent(visited, whole) }} /> : null}</i>
    </button>
  );
}

function Row({ row, showDay, sameTeam, onTrace }: { row: PlanVisitRow; showDay: boolean; sameTeam: boolean; onTrace: Props["onTrace"] }) {
  const detail = detailOf(row);
  const result = resultOf(row.state);
  const { plate } = row;
  return (
    <tr className={sameTeam ? "is-same" : undefined}>
      <th scope="row" className="visits__team">
        <strong>{row.prefix}</strong>
        <small>{[plate, row.supervisor].filter(Boolean).join(" · ") || "Sem veículo"}</small>
      </th>
      {showDay ? <td className="visits__day">{shortDay(row.day)}<small>{weekDay(row.day)}</small></td> : null}
      <td className="visits__work">
        {row.city ? cityLabel(row.city) : "Sem município"}
        <small>{[row.note && `Nota ${row.note}`, row.pep].filter(Boolean).join(" · ")}</small>
      </td>
      <td className="visits__result">
        <span className={`visits__mark is-${result}`}>
          <i aria-hidden="true" />
          {resultLabel(row.state)}
        </span>
        {detail ? <small>{detail}</small> : null}
      </td>
      <td className="visits__time" data-label="Chegou">{row.arriveAt === null ? <span className="visits__none">–</span> : clockOf(row.day, row.arriveAt)}</td>
      <td className="visits__time" data-label="Saiu">{row.still ? "ainda lá" : row.leaveAt === null ? <span className="visits__none">–</span> : clockOf(row.day, row.leaveAt)}</td>
      <td className="visits__time" data-label="Parado lá">{row.minutes ? hours(Math.round(row.minutes)) : <span className="visits__none">–</span>}</td>
      <td className="visits__status" data-label="No SGPO">{statusText(row.status)}</td>
      <td className="visits__map">
        {plate ? (
          <button type="button" className="compact-button" aria-label={`Ver ${row.prefix} no mapa em ${shortDay(row.day)}`} title="Ver o dia no mapa" onClick={() => onTrace(plate, row.day)}>
            <MapPin size={15} aria-hidden="true" />
          </button>
        ) : null}
      </td>
    </tr>
  );
}

interface Props {
  /** Abre o mapa no percurso do carro naquele dia. */
  onTrace: (plate: string, day: string) => void;
}

/** Programado x Realizado: as obras do SGPO e o que o percurso do carro mostra de cada uma. */
export function PlanVisits({ onTrace }: Props) {
  const [choices, setChoices] = useState(() => readVisitChoices(typeof window === "undefined" ? undefined : window.localStorage));
  const { period, result, base, onlyWorks } = choices;
  const [term, setTerm] = useState("");
  const [state, setState] = useState<Loaded | "error" | null>(null);
  const lastLoad = useRef(0);

  const choose = (change: Partial<VisitChoices>) => {
    const next = { ...choices, ...change };
    setChoices(next);
    try {
      localStorage.setItem(VISIT_CHOICES_KEY, JSON.stringify(next));
    } catch {
      // Sem armazenamento: a escolha só não fica lembrada.
    }
  };

  useEffect(() => {
    let cancelled = false;
    // `silent`: atualização em segundo plano, que mantém a lista na tela e ignora uma falha passageira.
    const load = (silent: boolean) =>
      fetch(`/api/programado-realizado?days=${period}`)
        .then(async (response) => {
          if (!response.ok) throw new Error();
          return (await response.json()) as Loaded;
        })
        .then((payload) => {
          lastLoad.current = Date.now();
          if (!cancelled) setState(payload);
        })
        .catch(() => {
          if (!cancelled && !silent) setState("error");
        });
    setState((current) => (current === "error" ? null : current));
    void load(false);
    const timer = window.setInterval(() => void load(true), REFRESH_MS);
    // Aba escondida não roda o relógio: ao voltar, atualiza se já passou o prazo.
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - lastLoad.current >= REFRESH_MS) void load(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [period]);

  const loaded = state && state !== "error" && state.configured ? state : null;
  const rows = loaded?.rows ?? [];
  const days = loaded?.days ?? [];
  const today = loaded?.today ?? "";
  const day = loaded ? savedDay(choices.day, days, today, rows) : "all";
  const pickDay = (next: string) => choose({ day: dayToSave(next, days, today, rows) });

  // A faixa de dias e os cartões contam o recorte inteiro; o resultado escolhido só filtra a lista.
  const scoped = useMemo(() => listRows(rows, { day: "all", result: null, base, onlyWorks, term }), [rows, base, onlyWorks, term]);
  const strip = useMemo(() => daySummaries(days, scoped), [days, scoped]);
  const ofDay = useMemo(() => (day === "all" ? scoped : scoped.filter((row) => row.day === day)), [day, scoped]);
  const summary = useMemo(() => summaryOf(ofDay), [ofDay]);
  const shown = useMemo(() => listRows(ofDay, { day, result, base: null, onlyWorks: false, term: "" }), [ofDay, day, result]);
  const bases = useMemo(() => Object.keys(BASE_LABELS).filter((code) => rows.some((row) => row.base === code)), [rows]);
  // Com 14 dias a faixa rola: abre com o dia escolhido à vista.
  const strips = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = strips.current;
    const chosen = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (box && chosen && day !== "all") box.scrollLeft = chosen.offsetLeft - box.offsetLeft - (box.clientWidth - chosen.offsetWidth) / 2;
  }, [day, days.length]);
  const isToday = day !== "all" && day === today;
  const showDay = day === "all";
  const noun = onlyWorks ? (["obra", "obras"] as const) : (["programação", "programações"] as const);
  const when = day === "all" ? (days.length ? `De ${shortDay(days[0])} a ${shortDay(days[days.length - 1])}` : "") : isToday ? "Hoje" : `Em ${shortDay(day)}`;

  return (
    <section className="visits" aria-label="Programado x Realizado">
      <div className="visits__controls">
        <Segmented label="Período" value={String(period)} onChange={(value) => choose({ period: Number(value) as VisitChoices["period"] })} options={VISIT_PERIODS.map((value) => ({ value: String(value), label: `${value} dias` }))} />
        <Segmented label="Programações" value={onlyWorks ? "obra" : "todas"} onChange={(value) => choose({ onlyWorks: value === "obra" })} options={[{ value: "obra", label: "Só obras" }, { value: "todas", label: "Todas as programações" }]} />
        <label className="visits__select">
          <span className="sr-only">Base</span>
          <select value={base ?? ""} onChange={(event) => choose({ base: event.target.value || null })}>
            <option value="">Todas as bases</option>
            {(base && !bases.includes(base) ? [...bases, base] : bases).map((code) => <option key={code} value={code}>{BASE_LABELS[code] ?? code}</option>)}
          </select>
        </label>
        <label className="search-field visits__search">
          <Search size={16} aria-hidden="true" />
          <input type="search" placeholder="Buscar equipe, placa, cidade ou nota" value={term} onChange={(event) => setTerm(event.target.value)} />
        </label>
      </div>

      {state === "error" ? <p className="visits__state" role="alert">Não foi possível comparar a programação com o percurso agora. Tente de novo em instantes.</p> : null}
      {state === null ? <GateLoader label="Comparando a programação com o percurso" /> : null}
      {state && state !== "error" && !state.configured ? <p className="visits__state">A programação do SGPO não está ligada neste ambiente.</p> : null}

      {loaded ? (
        <>
          <div ref={strips} className="visits__days" role="group" aria-label="Dia">
            <button type="button" aria-pressed={day === "all"} onClick={() => pickDay("all")}>
              <span>Período</span>
              <strong>{period} dias</strong>
            </button>
            {strip.map(({ day: each, ...own }) => (
              <DayButton key={each} day={each} isToday={each === today} summary={own} on={each === day} onPick={() => pickDay(each)} />
            ))}
          </div>

          <div className="visits__summary">
            {isToday ? (
              <p><strong>Hoje, {count(summary.visited, `${noun[0]} já recebeu`, `${noun[1]} já receberam`)} a equipe</strong> e {count(summary.results.pending, "ainda não", "ainda não")}.</p>
            ) : summary.checked ? (
              <p>
                {when}, a equipe foi a <strong>{summary.visited.toLocaleString("pt-BR")} de {count(summary.checked, `${noun[0]} conferida`, `${noun[1]} conferidas`)}</strong> ({percent(summary.visited, summary.checked)}).
              </p>
            ) : (
              <p>{when}, nenhuma {noun[0]} pôde ser conferida.</p>
            )}
            <p className="visits__note">
              {summary.doneWithoutVisit ? <b>{count(summary.doneWithoutVisit, "consta como concluída", "constam como concluídas")} no SGPO sem o carro ter parado lá. </b> : null}
              Quem responde é o GPS do carro: “não foi” também pode ser local errado no SGPO ou equipe remanejada.
              {loaded.stale ? " A leitura do SGPO está atrasada." : ""}
            </p>
          </div>

          <div className="visits__results" role="group" aria-label="Filtrar por resultado">
            {RESULTS.filter(({ id }) => summary.results[id] || id === result).map(({ id, label }) => (
              <button key={id} type="button" aria-pressed={id === result} onClick={() => choose({ result: id === result ? null : id })}>
                <span className={`visits__mark is-${id}`}><i aria-hidden="true" />{label}</span>
                <strong>{summary.results[id].toLocaleString("pt-BR")}</strong>
              </button>
            ))}
          </div>

          {shown.length ? (
            <div className="visits__table">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Equipe</th>
                    {showDay ? <th scope="col">Dia</th> : null}
                    <th scope="col">{onlyWorks ? "Obra" : "Programação"}</th>
                    <th scope="col">Resultado</th>
                    <th scope="col">Chegou</th>
                    <th scope="col">Saiu</th>
                    <th scope="col">Parado lá</th>
                    <th scope="col">No SGPO</th>
                    <th scope="col"><span className="sr-only">Mapa</span></th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((row, index) => (
                    <Row key={`${row.day}-${row.id}`} row={row} showDay={showDay} sameTeam={showDay && shown[index - 1]?.prefix === row.prefix} onTrace={onTrace} />
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="visits__state">
              {ofDay.length || term || base ? "Nada com esses filtros." : `Sem ${noun[1]} no SGPO neste dia.`}{" "}
              {result || term || base ? <button type="button" className="visits__clear" onClick={() => { setTerm(""); choose({ result: null, base: null }); }}>Limpar filtros</button> : null}
            </p>
          )}
        </>
      ) : null}
    </section>
  );
}
