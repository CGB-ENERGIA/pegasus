import { useEffect, useMemo, useRef, useState } from "react";
import { MapPin, Search } from "lucide-react";
import type { ChecklistPeriod, ChecklistRow } from "../../server/checklist-period";
import { checklistOfDay } from "../map/checklist";
import {
  CHECKLIST_CHOICES_KEY,
  CHECKLIST_STATES,
  cellState,
  countStates,
  listChecklistRows,
  missedDays,
  readChecklistChoices,
  type ChecklistChoices
} from "../map/checklist-page";
import { listRepairs, type ChecklistRepairs } from "../map/checklist-repairs";
import { BASE_LABELS } from "../map/team-groups";
import { DayChecklistButton } from "./Checklist";
import { ChecklistRepairsLine } from "./ChecklistRepairs";
import { DayCell, shortDay, weekDay } from "./DayCell";
import { GateLoader } from "./GateLoader";
import { Segmented } from "./controls";
import "./plan-visits.css";
import "./checklists-page.css";

type Loaded = ChecklistPeriod & { configured: boolean };

const REFRESH_MS = 2 * 60_000;
const count = (value: number, one: string, many: string) => `${value.toLocaleString("pt-BR")} ${value === 1 ? one : many}`;
const km = (value: number) => `${value.toLocaleString("pt-BR", { maximumFractionDigits: value < 10 ? 1 : 0 })} km`;
const label = (state: string) => CHECKLIST_STATES.find((item) => item.id === state)!.label;

/** O botão da comparação de dias, com o checklist que já veio na linha. */
function Cell({ row, day }: { row: ChecklistRow; day: string }) {
  const cell = row.cells[day];
  if (!cell) return <span className="visits__none" title="Não rodou neste dia">–</span>;
  return (
    <DayChecklistButton
      load={{ configured: true, day, plates: cell.mark ? { [row.plate]: cell.mark } : {} }}
      day={day}
      label={`${row.prefix}, ${shortDay(day)}`}
      plate={row.plate}
      moved
      onRetry={() => undefined}
    />
  );
}

function Who({ row }: { row: ChecklistRow }) {
  return (
    <th scope="row" className="visits__team">
      <strong>{row.prefix}</strong>
      <small>{[row.plate, row.supervisor || "sem supervisor no cadastro"].join(" · ")}</small>
    </th>
  );
}

interface Props {
  /** Abre o mapa no percurso do carro naquele dia. */
  onTrace: (plate: string, day: string) => void;
}

/** Quem rodou sem checklist no dia e quem mais repete no período. */
export function ChecklistsPage({ onTrace }: Props) {
  const [choices, setChoices] = useState(() => readChecklistChoices(typeof window === "undefined" ? undefined : window.localStorage));
  const { period, state, base, wholeFleet } = choices;
  const [term, setTerm] = useState("");
  const [load, setLoad] = useState<Loaded | "error" | null>(null);
  const [workshop, setWorkshop] = useState<(ChecklistRepairs & { days: number }) | null>(null);

  const choose = (change: Partial<ChecklistChoices>) => {
    const next = { ...choices, ...change };
    setChoices(next);
    try {
      localStorage.setItem(CHECKLIST_CHOICES_KEY, JSON.stringify(next));
    } catch {
      // Sem armazenamento: a escolha só não fica lembrada.
    }
  };

  useEffect(() => {
    let cancelled = false;
    const read = (silent: boolean) =>
      fetch(`/api/checklists/periodo?days=${period}`)
        .then(async (response) => {
          if (!response.ok) throw new Error();
          return (await response.json()) as Loaded;
        })
        .then((payload) => {
          if (!cancelled) setLoad(payload);
        })
        .catch(() => {
          if (!cancelled && !silent) setLoad("error");
        });
    // A linha da oficina chega à parte: sem ela, a página segue igual.
    const readWorkshop = () =>
      fetch(`/api/checklists/oficina?days=${period}`)
        .then(async (response) => (response.ok ? ((await response.json()) as ChecklistRepairs) : null))
        .then((payload) => {
          if (!cancelled && payload) setWorkshop({ ...payload, days: period });
        })
        .catch(() => undefined);
    setLoad((current) => (current === "error" ? null : current));
    void read(false);
    void readWorkshop();
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void read(true);
      void readWorkshop();
    }, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [period]);

  const loaded = load && load !== "error" && load.configured ? load : null;
  const rows = loaded?.rows ?? [];
  const days = loaded?.days ?? [];
  const today = loaded?.today ?? "";
  const asked = choices.day === "today" ? today : choices.day;
  // Hoje pode ainda não ter chegado, e um dia salvo sai do período com o tempo: vale o mais novo.
  const day = asked === "all" ? "all" : days.includes(asked) ? asked : (days[days.length - 1] ?? "all");
  const isToday = day === today;
  const showAll = day === "all";

  // A faixa de dias e os botões contam o recorte inteiro; a situação escolhida só filtra a lista.
  const scoped = useMemo(() => listChecklistRows(rows, { day: "all", state: null, base, wholeFleet, term }), [rows, base, wholeFleet, term]);
  const strip = useMemo(() => days.map((each) => ({ day: each, counts: countStates(scoped, each) })), [days, scoped]);
  const counts = useMemo(() => countStates(scoped, day), [scoped, day]);
  const shown = useMemo(() => listChecklistRows(scoped, { day, state, base: null, wholeFleet: true, term: "" }), [scoped, day, state]);
  const repairs = useMemo(() => (workshop?.days === period ? listRepairs(workshop.repairs, { base, wholeFleet, term }) : []), [workshop, period, base, wholeFleet, term]);
  const bases = useMemo(() => Object.keys(BASE_LABELS).filter((code) => rows.some((row) => row.base === code)), [rows]);
  const missed = counts.missing + counts.denied;
  const ran = Object.values(counts).reduce((sum, value) => sum + value, 0);
  const repeated = scoped.filter((row) => missedDays(row).missed >= 3).length;

  const strips = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = strips.current;
    const chosen = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (box && chosen && !showAll) box.scrollLeft = chosen.offsetLeft - box.offsetLeft - (box.clientWidth - chosen.offsetWidth) / 2;
  }, [day, days.length, showAll]);

  return (
    <section className="visits checklists" aria-label="Checklists">
      <div className="visits__controls">
        <Segmented label="Período" value={String(period)} onChange={(value) => choose({ period: value === "14" ? 14 : 7 })} options={[{ value: "7", label: "7 dias" }, { value: "14", label: "14 dias" }]} />
        <Segmented label="Carros" value={wholeFleet ? "all" : "field"} onChange={(value) => choose({ wholeFleet: value === "all" })} options={[{ value: "field", label: "Só operacionais" }, { value: "all", label: "Toda a frota" }]} />
        <label className="visits__select">
          <span className="sr-only">Base</span>
          <select value={base ?? ""} onChange={(event) => choose({ base: event.target.value || null })}>
            <option value="">Todas as bases</option>
            {(base && !bases.includes(base) ? [...bases, base] : bases).map((code) => <option key={code} value={code}>{BASE_LABELS[code] ?? code}</option>)}
          </select>
        </label>
        <label className="search-field visits__search">
          <Search size={16} aria-hidden="true" />
          <input type="search" placeholder="Buscar equipe, placa ou supervisor" value={term} onChange={(event) => setTerm(event.target.value)} />
        </label>
      </div>

      {load === "error" ? <p className="visits__state" role="alert">Não foi possível ler os checklists agora. Tente de novo em instantes.</p> : null}
      {load === null ? <GateLoader label="Juntando os checklists" /> : null}
      {load && load !== "error" && !load.configured ? <p className="visits__state">O sistema de checklist não está ligado neste ambiente.</p> : null}

      {loaded ? (
        <>
          <div ref={strips} className="visits__days" role="group" aria-label="Dia">
            <button type="button" aria-pressed={showAll} onClick={() => choose({ day: "all" })}>
              <span>Quem repete</span>
              <strong>{period} dias</strong>
            </button>
            {strip.map(({ day: each, counts: own }) => {
              const total = Object.values(own).reduce((sum, value) => sum + value, 0);
              const without = own.missing + own.denied;
              return (
                <button key={each} type="button" aria-pressed={each === day} onClick={() => choose({ day: each === today ? "today" : each })}>
                  <span>{each === today ? "Hoje" : `${weekDay(each)} ${shortDay(each)}`}</span>
                  <strong>{total ? `${without} sem` : "ninguém"}</strong>
                  <i aria-hidden="true">{total ? <b style={{ width: `${((total - without) / total) * 100}%` }} /> : null}</i>
                </button>
              );
            })}
          </div>

          <div className="visits__summary">
            <p>
              {showAll ? (
                <>Nos {days.length} dias, <strong>{count(repeated, "carro rodou", "carros rodaram")} 3 vezes ou mais sem checklist</strong>. Ao todo foram {count(missed, "vez", "vezes")} em {ran.toLocaleString("pt-BR")}.</>
              ) : ran ? (
                <>{isToday ? "Hoje" : `Em ${shortDay(day)}`}, <strong>{missed.toLocaleString("pt-BR")} de {count(ran, "carro que rodou", "carros que rodaram")}</strong> {missed === 1 ? "está" : "estão"} sem checklist.</>
              ) : (
                <>{isToday ? "Hoje ninguém rodou ainda" : `Em ${shortDay(day)} ninguém rodou`} com esses filtros.</>
              )}
            </p>
            <p className="visits__note">
              Conta quem rodou 1 km ou mais. Quem justificou “não rodou” e rodou conta como sem checklist.
              {loaded.unknown.length ? ` ${loaded.unknown.length === 1 ? "Ficou" : "Ficaram"} de fora, por não ter placa válida no rastreador: ${loaded.unknown.join(", ")}.` : null}
              {loaded.failed.length ? <b> O sistema de checklist não respondeu por {loaded.failed.map(shortDay).join(", ")}: {loaded.failed.length === 1 ? "esse dia ficou" : "esses dias ficaram"} de fora.</b> : null}
            </p>
            <ChecklistRepairsLine repairs={repairs} days={period} failed={workshop?.failed ?? 0} />
          </div>

          <div className="visits__results" role="group" aria-label="Filtrar por situação">
            {CHECKLIST_STATES.filter(({ id }) => counts[id] || id === state).map(({ id, label: text }) => (
              <button key={id} type="button" aria-pressed={id === state} onClick={() => choose({ state: id === state ? null : id })}>
                <span className={`visits__mark is-${id}`}><i aria-hidden="true" />{text}</span>
                <strong>{counts[id].toLocaleString("pt-BR")}</strong>
              </button>
            ))}
          </div>

          {shown.length ? (
            <div className="visits__table">
              {showAll ? (
                <table className="checklists__grid">
                  <thead>
                    <tr>
                      <th scope="col">Equipe</th>
                      <th scope="col">Sem checklist</th>
                      {days.map((each) => <th key={each} scope="col">{each === today ? "Hoje" : <>{weekDay(each)}<br />{shortDay(each)}</>}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((row) => {
                      const { missed: without, ran: total } = missedDays(row);
                      return (
                        <tr key={row.plate}>
                          <Who row={row} />
                          <td className="checklists__score">
                            <strong>{without}</strong> de {count(total, "dia", "dias")}
                            {without === total && total >= 5 ? <small>nenhum no período: conferir o cadastro no CGB Frota</small> : null}
                          </td>
                          {days.map((each) => <td key={each} className="checklists__cell" data-label={each === today ? "Hoje" : shortDay(each)}><Cell row={row} day={each} /></td>)}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <table className="checklists__day">
                  <thead>
                    <tr>
                      <th scope="col">Equipe</th>
                      <th scope="col">Dia</th>
                      <th scope="col">Situação</th>
                      <th scope="col">Rodou</th>
                      <th scope="col">No período</th>
                      <th scope="col">Checklist</th>
                      <th scope="col"><span className="sr-only">Mapa</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((row) => {
                      const { km: distance, mark } = row.cells[day];
                      const each = cellState(day, mark);
                      const { missed: without, ran: total } = missedDays(row);
                      const text = checklistOfDay(day, mark ?? undefined, true).text;
                      return (
                        <tr key={row.plate}>
                          <Who row={row} />
                          <DayCell day={day} />
                          <td className="visits__result">
                            <span className={`visits__mark is-${each}`}><i aria-hidden="true" />{label(each)}</span>
                            {each === "missing" ? null : <small>{text}</small>}
                          </td>
                          <td className="visits__time" data-label="Rodou">{km(distance)}</td>
                          <td className="visits__time" data-label="No período">{without ? `faltou ${without} de ${total}` : "sem faltas"}</td>
                          <td className="checklists__cell" data-label="Checklist"><Cell row={row} day={day} /></td>
                          <td className="visits__map">
                            <button type="button" className="compact-button" aria-label={`Ver ${row.prefix} no mapa em ${shortDay(day)}`} title="Ver o dia no mapa" onClick={() => onTrace(row.plate, day)}>
                              <MapPin size={15} aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          ) : (
            <p className="visits__state">
              {state && ran ? `Nenhum carro em “${label(state)}”.` : "Nada com esses filtros."}{" "}
              {state || term || base ? <button type="button" className="visits__clear" onClick={() => { setTerm(""); choose({ state: null, base: null }); }}>Limpar filtros</button> : null}
            </p>
          )}
        </>
      ) : null}
    </section>
  );
}
