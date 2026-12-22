import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { GitCompareArrows, Map as MapIcon, MapPin, Search, X } from "lucide-react";
import type { Vehicle } from "../types";
import { BASES } from "../map/bases";
import { plateKey } from "../map/checklist";
import {
  CHOICES_KEY,
  MIN_KM_OPTIONS,
  PERIODS,
  baseTotals,
  flowsOf,
  hotelVerdict,
  hours,
  moment,
  parseMoney,
  readChoices,
  type RepetitionChoices
} from "../map/repetition-page";
import { rankRepetitions, type RepetitionApiRow, type RepetitionPair, type RepetitionSort } from "../map/repetition-rank";
import { clockOf, dayRows, type SiteDay } from "../map/site-days";
import type { Theme } from "../theme/theme";
import { COMPARE_MAX_DAYS, type CompareSelection } from "./DayCompare";
import { GateLoader } from "./GateLoader";
import { LayerToggle, Segmented } from "./controls";
import "./repetition-ranking.css";

const RepetitionMap = lazy(() => import("./RepetitionMap"));

const COST_KEY = "pegasus.costPerKm";
const NIGHTLY_KEY = "pegasus.hotelNightly";
/** O servidor guarda o ranking por 10 minutos; buscar com mais frequência só devolveria o mesmo. */
export const REFRESH_MS = 10 * 60_000;
const SORTS: Array<{ value: RepetitionSort; label: string }> = [
  { value: "returns", label: "Mais voltas" },
  { value: "run", label: "Mais dias seguidos" },
  { value: "km", label: "Mais km" }
];
const km = (value: number) => `${Math.round(value).toLocaleString("pt-BR")} km`;
const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const count = (value: number, one: string, many: string) => `${value.toLocaleString("pt-BR")} ${value === 1 ? one : many}`;
const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const baseName = (code: string) => BASES.find((base) => base.code === code)?.name ?? code;

/** Quem rola a página: o cartão dela no computador, a janela no celular. */
function scrollerOf(element: Element): Element {
  const page = element.closest(".alerts-page");
  return page && page.scrollHeight > page.clientHeight + 1 ? page : (document.scrollingElement ?? document.documentElement);
}

/** Rola o bastante para o elemento aparecer. `scrollIntoView` rolaria também a moldura do sistema. */
function reveal(element: Element | null | undefined) {
  if (!element) return;
  const scroller = scrollerOf(element);
  const box = element.getBoundingClientRect();
  const view = scroller.matches(".alerts-page") ? scroller.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
  const move = box.top < view.top ? box.top - view.top - 8 : box.bottom > view.bottom ? Math.min(box.bottom - view.bottom + 8, box.top - view.top) : 0;
  if (move) scroller.scrollBy({ top: move, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

/** Número que a pessoa digita e o navegador guarda. */
function useStoredText(key: string) {
  const [text, setText] = useState(() => {
    try {
      return localStorage.getItem(key) ?? "";
    } catch {
      return "";
    }
  });
  const update = (value: string) => {
    setText(value);
    try {
      localStorage.setItem(key, value);
    } catch {
      // Sem armazenamento local, o valor vale só enquanto a tela está aberta.
    }
  };
  return [text, update] as const;
}


/**
 * Um ponto do dia. O marcador é o do mapa: anel vinho na base, ponto cheio no local, anel cinza em outro lugar.
 * O rótulo só aparece no celular, onde não há cabeçalho de coluna.
 */
function Moment({ label, time, mark, children }: { label: string; time: string; mark: "base" | "site" | "other"; children: ReactNode }) {
  return (
    <div className="repetition__moment">
      <span className="repetition__label">{label}</span>
      <span className="repetition__when">
        <i className={`is-${mark}`} aria-hidden="true" />
        <strong>{time}</strong>
      </span>
      <small>{children}</small>
    </div>
  );
}

const LEGS: Record<SiteDay["legs"], string> = { both: "ida e volta", back: "só a volta", out: "só a ida" };

/** Um dia da equipe, do começo ao fim da jornada. */
function DayLine({ row, sameDay }: { row: SiteDay; sameDay: boolean }) {
  const via = (at: number | null) => (at === null ? null : <em>passou na {row.baseLabel} às {clockOf(row.day, at)}</em>);
  return (
    <li className="repetition__return">
      <strong className={`repetition__day${sameDay ? " is-same" : ""}`}>{row.date}</strong>
      <Moment label="Começou" time={row.carried ? "00:00" : clockOf(row.day, row.startAt)} mark={row.start.base ? "base" : "other"}>
        {row.carried ? "já vinha rodando" : row.start.label}
        {via(row.baseBefore)}
      </Moment>
      <Moment label="No local" time={`${clockOf(row.day, row.arriveAt)} às ${clockOf(row.day, row.leaveAt)}`} mark="site">
        {row.site.label}, ficou {hours(row.minutes)}{(row.leaveAt - row.arriveAt) / 60_000 - row.minutes > 30 ? " no total" : ""}
      </Moment>
      <Moment label="Terminou" time={row.continues ? "24:00" : clockOf(row.day, row.endAt)} mark={row.end.base ? "base" : "other"}>
        {row.continues ? "seguiu depois da meia-noite" : row.end.label}
        {via(row.baseAfter)}
      </Moment>
      <div className="repetition__km" title={row.legs === "both" ? undefined : row.legs === "back" ? "A ida do primeiro dia não entra na conta: ela aconteceria de qualquer jeito" : "A volta do último dia não entra na conta: ela aconteceria de qualquer jeito"}>
        <strong>{km(row.km)}</strong>
        <small>{LEGS[row.legs]}</small>
      </div>
    </li>
  );
}

interface Props {
  vehicles: Vehicle[];
  theme: Theme;
  onCompare: (selection: CompareSelection) => void;
}

/** Equipes que voltaram à base e foram ao mesmo local no dia seguinte: a prova, os km e se valia um hotel. */
export function RepetitionRanking({ vehicles, theme, onCompare }: Props) {
  const [choices, setChoices] = useState(() => readChoices(typeof window === "undefined" ? undefined : window.localStorage));
  const { period, sort, minKm, base, showMap } = choices;
  const [cost, setCost] = useStoredText(COST_KEY);
  const [nightly, setNightly] = useStoredText(NIGHTLY_KEY);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [state, setState] = useState<{ period: number; days: string[]; rows: RepetitionApiRow[] } | "error" | null>(null);
  const lastLoad = useRef(0);
  const list = useRef<HTMLOListElement>(null);
  const mapBox = useRef<HTMLDivElement>(null);

  const choose = (change: Partial<RepetitionChoices>) => {
    const next = { ...choices, ...change };
    setChoices(next);
    try {
      localStorage.setItem(CHOICES_KEY, JSON.stringify(next));
    } catch {
      // Sem armazenamento: a escolha só não fica lembrada.
    }
  };

  useEffect(() => {
    let cancelled = false;
    // `silent`: atualização em segundo plano, que mantém a lista na tela e ignora uma falha passageira.
    const load = (silent: boolean) =>
      fetch(`/api/repeticao?days=${period}`)
        .then(async (response) => {
          if (!response.ok) throw new Error();
          return (await response.json()) as { days: string[]; rows: RepetitionApiRow[] };
        })
        .then((payload) => {
          lastLoad.current = Date.now();
          if (!cancelled) setState({ period, ...payload });
        })
        .catch(() => {
          if (!cancelled && !silent) setState("error");
        });

    setState(null);
    setChosen(null);
    void load(false);
    const timer = window.setInterval(() => void load(true), REFRESH_MS);
    // Aba que ficou escondida (ou computador dormindo) não roda o relógio: ao voltar, atualiza se já passou o prazo.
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

  const byPlate = useMemo(() => new Map(vehicles.map((vehicle) => [plateKey(vehicle.plate), vehicle])), [vehicles]);
  const loaded = state && state !== "error" ? state : null;
  const ranked = useMemo(() => (loaded ? rankRepetitions(loaded.rows, minKm, sort) : []), [loaded, minKm, sort]);
  const bases = useMemo(() => baseTotals(ranked, (entry) => byPlate.get(plateKey(entry.row.plate))?.team?.base), [byPlate, ranked]);
  const term = query.trim().toLocaleLowerCase("pt-BR");
  const shown = useMemo(
    () =>
      ranked.filter((entry) => {
        const team = byPlate.get(plateKey(entry.row.plate))?.team;
        if (base && team?.base !== base) return false;
        if (!term) return true;
        const places = entry.pairs.map((pair) => `${pair.base.label} ${pair.site.label}`).join(" ");
        return `${entry.row.plate} ${entry.row.name} ${team?.prefix ?? ""} ${team?.supervisor ?? ""} ${team?.base ?? ""} ${places}`.toLocaleLowerCase("pt-BR").includes(term);
      }),
    [base, byPlate, ranked, term]
  );
  const flows = useMemo(() => flowsOf(shown), [shown]);
  const perKm = parseMoney(cost);
  const nightlyCost = parseMoney(nightly);
  const verdict = hotelVerdict(shown, perKm, nightlyCost);
  const returns = shown.reduce((sum, entry) => sum + entry.pairs.length, 0);
  const totalKm = shown.reduce((sum, entry) => sum + entry.totalKm, 0);
  const widest = bases[0]?.km ?? 1;
  const chosenId = shown.some((entry) => entry.row.id === chosen) ? chosen : null;

  const pick = (id: string | null, scroll = false) => {
    setChosen(id);
    if (id && !showMap) choose({ showMap: true });
    // Em tela estreita o mapa fica acima da lista: leva a pessoa até ele.
    if (id && !scroll) window.requestAnimationFrame(() => reveal(mapBox.current));
    if (id && scroll) reveal(list.current?.querySelector(`[data-id="${CSS.escape(id)}"]`));
  };

  return (
    <section className="repetition" aria-label="Equipes que voltaram à base e ao mesmo local">
      <div className="repetition__controls">
        <Segmented label="Período" value={String(period)} onChange={(value) => choose({ period: Number(value) as RepetitionChoices["period"] })} options={PERIODS.map((value) => ({ value: String(value), label: `${value} dias` }))} />
        <label className="repetition__select">
          <span className="sr-only">Km mínimo de ida e volta</span>
          <select value={minKm} onChange={(event) => choose({ minKm: Number(event.target.value) as RepetitionChoices["minKm"] })}>
            {MIN_KM_OPTIONS.map((value) => <option key={value} value={value}>{value} km ou mais de ida e volta</option>)}
          </select>
        </label>
        <label className="repetition__select">
          <span className="sr-only">Ordem da lista</span>
          <select value={sort} onChange={(event) => choose({ sort: event.target.value as RepetitionSort })}>
            {SORTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <label className="search-field repetition__search">
          <Search size={16} aria-hidden="true" />
          <input type="search" placeholder="Buscar equipe, supervisor ou cidade" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <LayerToggle icon={<MapIcon size={15} aria-hidden="true" />} label="Mapa" on={showMap} onToggle={() => choose({ showMap: !showMap })} />
      </div>

      {state === "error" ? <p className="repetition__state" role="alert">Não foi possível montar o ranking agora. Tente de novo em instantes.</p> : null}
      {state === null ? <GateLoader label={`Calculando ${period} dias de percursos`} /> : null}
      {loaded && loaded.days.length < 2 ? <p className="repetition__state">O histórico ainda não tem dias seguidos para comparar.</p> : null}

      {loaded && loaded.days.length >= 2 ? (
        <>
          <div className="repetition__summary">
            <div className="repetition__total">
              <p>
                <strong>{count(shown.length, "equipe voltou", "equipes voltaram")}</strong> à base e ao mesmo local no dia seguinte, {count(returns, "vez", "vezes")}, de {shortDay(loaded.days[0])} a{" "}
                {shortDay(loaded.days[loaded.days.length - 1])}. Rodaram <strong>{km(totalKm)}</strong> nessas idas e voltas.
              </p>
              <p className="repetition__verdict">
                {verdict ? (
                  verdict.nights ? (
                    <>
                      Em <b>{count(verdict.nights, "volta", "voltas")}</b> um hotel perto sairia mais barato: <b>{brl(verdict.saving)}</b> a menos. Os km custaram {brl(verdict.kmCost)}; a diária compensa acima de {km(verdict.breakEvenKm)} de ida e volta.
                    </>
                  ) : (
                    <>Voltar saiu mais barato em todas as vezes. A diária só compensa acima de {km(verdict.breakEvenKm)} de ida e volta. Os km custaram {brl(verdict.kmCost)}.</>
                  )
                ) : perKm ? (
                  <>Os km custaram cerca de <b>{brl(totalKm * perKm)}</b>. Informe a diária para comparar com hotel.</>
                ) : (
                  "Informe o custo por km e a diária da equipe para saber quando valia dormir perto."
                )}
              </p>
            </div>
            <label className="repetition__money">
              <span>Custo por km</span>
              <span className="repetition__money-field">R$ <input inputMode="decimal" value={cost} onChange={(event) => setCost(event.target.value)} placeholder="1,20" /></span>
            </label>
            <label className="repetition__money">
              <span>Diária da equipe</span>
              <span className="repetition__money-field">R$ <input inputMode="decimal" value={nightly} onChange={(event) => setNightly(event.target.value)} placeholder="180" /></span>
            </label>
          </div>

          {bases.length > 1 || base ? (
            <div className="repetition__bases" role="group" aria-label="Filtrar por base">
              {bases.map((item) => (
                <button key={item.base} type="button" aria-pressed={item.base === base} onClick={() => choose({ base: item.base === base ? null : item.base })}>
                  <span>{baseName(item.base)}{item.base === base ? <X size={13} aria-hidden="true" /> : null}</span>
                  <strong>{km(item.km)}</strong>
                  <small>{count(item.teams, "equipe", "equipes")}</small>
                  <i aria-hidden="true" style={{ width: `${(item.km / widest) * 100}%` }} />
                </button>
              ))}
              {base && !bases.some((item) => item.base === base) ? (
                <button type="button" aria-pressed onClick={() => choose({ base: null })}>
                  <span>{baseName(base)}<X size={13} aria-hidden="true" /></span>
                  <small>Nada neste recorte</small>
                </button>
              ) : null}
            </div>
          ) : null}

          <div className={`repetition__body${showMap ? " has-map" : ""}`}>
            {shown.length ? (
              <div className="repetition__table">
                <div className="repetition__head" aria-hidden="true">
                  <span>Dia</span>
                  <span>Começou</span>
                  <span>No local</span>
                  <span>Terminou</span>
                  <span>Base e local</span>
                </div>
                <ol ref={list} className="repetition__list">
                  {shown.map((entry) => {
                    const { id, plate, name } = entry.row;
                    const vehicle = byPlate.get(plateKey(plate));
                    const team = vehicle?.team;
                    const rows = dayRows(entry.pairs);
                    const saving = hotelVerdict([entry], perKm, nightlyCost)?.saving;
                    return (
                      <li key={id} data-id={id} className={`repetition__row${id === chosenId ? " is-chosen" : ""}`} onMouseEnter={() => setHovered(id)} onMouseLeave={() => setHovered(null)}>
                        <div className="repetition__team">
                          <div className="repetition__who">
                            <strong>{team?.prefix || name.split(" · ")[1] || name}</strong>
                            <small>{[plate, team?.supervisor].filter(Boolean).join(" · ")}</small>
                          </div>
                          <div className="repetition__actions">
                            <button type="button" className="compact-button" aria-pressed={id === chosenId} aria-label="Mostrar no mapa" title="Mostrar no mapa" onClick={() => pick(id === chosenId ? null : id)}>
                              <MapPin size={15} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="compact-button"
                              aria-label="Comparar os dias desta equipe"
                              title="Comparar os dias desta equipe"
                              onClick={() => onCompare({ plate, prefix: team?.prefix ?? "", name: vehicle?.name ?? name, base: team?.base, days: entry.run.slice(-COMPARE_MAX_DAYS) })}
                            >
                              <GitCompareArrows size={15} aria-hidden="true" />
                            </button>
                          </div>
                          <div className="repetition__sum">
                            <strong>{km(entry.totalKm)}</strong>
                            <small>{count(entry.pairs.length, "volta", "voltas")}<span> em {entry.days} dias</span></small>
                            {perKm ? <small>{brl(entry.totalKm * perKm)}{saving ? <span className="repetition__save" title="Quanto dormir perto do local sairia mais barato, nas voltas em que compensa"> hotel −{brl(saving)}</span> : null}</small> : null}
                          </div>
                        </div>
                        <ul className="repetition__returns">
                          {rows.map((row, index) => <DayLine key={row.key} row={row} sameDay={row.day === rows[index - 1]?.day} />)}
                        </ul>
                      </li>
                    );
                  })}
                </ol>
              </div>
            ) : (
              <p className="repetition__state">
                Nenhuma equipe voltou à base e ao mesmo local com esses filtros.{" "}
                <button type="button" className="repetition__clear" onClick={() => { setQuery(""); choose({ base: null, minKm: 30 }); }}>Limpar filtros</button>
              </p>
            )}
            {showMap ? (
              <div ref={mapBox} className="repetition-map">
                <Suspense fallback={null}>
                  <RepetitionMap flows={flows} activeId={hovered ?? chosenId} chosenId={chosenId} theme={theme} onChoose={(id) => pick(id, true)} />
                </Suspense>
              </div>
            ) : null}
          </div>
        </>
      ) : null}
    </section>
  );
}
