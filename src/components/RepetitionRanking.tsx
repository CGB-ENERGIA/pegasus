import { Suspense, lazy, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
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
  nightKey,
  nightStrip,
  parseMoney,
  readChoices,
  routeOf,
  type RepetitionChoices
} from "../map/repetition-page";
import { rankRepetitions, type RepetitionApiRow, type RepetitionSort, type SleptFilter } from "../map/repetition-rank";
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
  { value: "nights", label: "Mais noites" },
  { value: "run", label: "Maior sequência" },
  { value: "km", label: "Mais km" }
];
const NIGHTS: Array<{ value: SleptFilter; label: string }> = [
  { value: "all", label: "Todas fora de hotel" },
  { value: "base", label: "Na base" },
  { value: "other", label: "Lugar não reconhecido" }
];
const SLEPT_TEXT = { base: "dormiu na base", other: "dormiu em lugar não reconhecido", hotel: "dormiu em hotel" } as const;
const km = (value: number) => `${Math.round(value).toLocaleString("pt-BR")} km`;
const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const count = (value: number, one: string, many: string) => `${value.toLocaleString("pt-BR")} ${value === 1 ? one : many}`;
const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const weekDay = (day: string) => ["D", "S", "T", "Q", "Q", "S", "S"][new Date(`${day}T12:00:00Z`).getUTCDay()];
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

interface Props {
  vehicles: Vehicle[];
  theme: Theme;
  onCompare: (selection: CompareSelection) => void;
}

/** Equipes que dormiram fora de hotel e voltaram à mesma região em dias seguidos: onde, quanto andaram e se valia um hotel. */
export function RepetitionRanking({ vehicles, theme, onCompare }: Props) {
  const [choices, setChoices] = useState(() => readChoices(typeof window === "undefined" ? undefined : window.localStorage));
  const { period, sort, slept, minKm, base, showMap } = choices;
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
  const ranked = useMemo(() => (loaded ? rankRepetitions(loaded.rows, minKm, { sort, slept }) : []), [loaded, minKm, sort, slept]);
  const bases = useMemo(() => baseTotals(ranked, (entry) => byPlate.get(plateKey(entry.row.plate))?.team?.base), [byPlate, ranked]);
  const term = query.trim().toLocaleLowerCase("pt-BR");
  const shown = useMemo(
    () =>
      ranked.filter((entry) => {
        const team = byPlate.get(plateKey(entry.row.plate))?.team;
        if (base && team?.base !== base) return false;
        if (!term) return true;
        const places = entry.pairs.map((pair) => `${pair.bed?.label ?? ""} ${pair.area?.label ?? ""}`).join(" ");
        return `${entry.row.plate} ${entry.row.name} ${team?.prefix ?? ""} ${team?.supervisor ?? ""} ${team?.base ?? ""} ${places}`.toLocaleLowerCase("pt-BR").includes(term);
      }),
    [base, byPlate, ranked, term]
  );
  const flows = useMemo(() => flowsOf(shown), [shown]);
  const perKm = parseMoney(cost);
  const nightlyCost = parseMoney(nightly);
  const verdict = hotelVerdict(shown, perKm, nightlyCost);
  const totalKm = shown.reduce((sum, entry) => sum + entry.totalKm, 0);
  const nights = shown.reduce((sum, entry) => sum + entry.nights, 0);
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
    <section className="repetition" aria-label="Equipes que repetiram a região">
      <div className="repetition__controls">
        <Segmented label="Período" value={String(period)} onChange={(value) => choose({ period: Number(value) as RepetitionChoices["period"] })} options={PERIODS.map((value) => ({ value: String(value), label: `${value} dias` }))} />
        <label className="repetition__select">
          <span className="sr-only">Noites que contam</span>
          <select value={slept} onChange={(event) => choose({ slept: event.target.value as SleptFilter })}>
            {NIGHTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <label className="repetition__select">
          <span className="sr-only">Km mínimo por noite</span>
          <select value={minKm} onChange={(event) => choose({ minKm: Number(event.target.value) as RepetitionChoices["minKm"] })}>
            {MIN_KM_OPTIONS.map((value) => <option key={value} value={value}>{value} km ou mais por noite</option>)}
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
                <strong>{count(nights, "noite", "noites")}</strong> de {count(shown.length, "equipe", "equipes")}, <strong>{km(totalKm)}</strong> entre dormir e trabalhar, de {shortDay(loaded.days[0])} a{" "}
                {shortDay(loaded.days[loaded.days.length - 1])}
              </p>
              <p className="repetition__verdict">
                {verdict ? (
                  verdict.nights ? (
                    <>
                      Em <b>{count(verdict.nights, "noite", "noites")}</b> um hotel perto sairia mais barato: <b>{brl(verdict.saving)}</b> a menos. Os km custaram {brl(verdict.kmCost)}; a diária compensa acima de {km(verdict.breakEvenKm)} por noite.
                    </>
                  ) : (
                    <>Voltar saiu mais barato em todas as noites. A diária só compensa acima de {km(verdict.breakEvenKm)} por noite. Os km custaram {brl(verdict.kmCost)}.</>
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
                  <small>{count(item.nights, "noite", "noites")}</small>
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
              <div className="repetition__table" style={{ "--nights": loaded.days.length - 1 } as CSSProperties}>
                <div className="repetition__head" aria-hidden="true">
                  <span className="repetition__key">
                    <span><i className="is-base" />na base</span>
                    <span><i className="is-other" />não reconhecido</span>
                    <span><i className="is-hotel" />hotel</span>
                    <span><i className="is-other is-out" />menos de {minKm} km</span>
                  </span>
                  <span className="repetition__days">
                    {loaded.days.slice(1).map((day, index) => <span key={day} title={`Noite de ${shortDay(loaded.days[index])} para ${shortDay(day)}`}>{weekDay(loaded.days[index])}</span>)}
                  </span>
                </div>
                <ol ref={list} className="repetition__list">
                  {shown.map((entry, index) => {
                    const { id, plate, name } = entry.row;
                    const vehicle = byPlate.get(plateKey(plate));
                    const team = vehicle?.team;
                    const route = routeOf(entry);
                    const own = hotelVerdict([entry], perKm, nightlyCost);
                    const strip = nightStrip(loaded.days, entry.row.pairs, new Set(entry.pairs.map(nightKey)));
                    return (
                      <li key={id} data-id={id} className={`repetition__row${id === chosenId ? " is-chosen" : ""}`} onMouseEnter={() => setHovered(id)} onMouseLeave={() => setHovered(null)}>
                        <span className="repetition__rank">{index + 1}</span>
                        <div className="repetition__who">
                          <strong>{team?.prefix || name.split(" · ")[1] || name}</strong>
                          <small>{[plate, team?.supervisor].filter(Boolean).join(" · ")}</small>
                        </div>
                        <div className="repetition__where">
                          <span>{route ? <>{route.from} <b aria-hidden="true">→</b><span className="sr-only"> para </span> {route.to}</> : "Lugar sem posição"}</span>
                          <small>
                            {count(entry.nights, "noite", "noites")}
                            {entry.run.length > 2 ? `, ${entry.run.length} dias seguidos` : ""}
                            {route?.others ? ` · mais ${count(route.others, "trajeto", "trajetos")}` : ""}
                          </small>
                        </div>
                        <div className="repetition__strip" role="img" aria-label={entry.pairs.map((pair) => `${shortDay(pair.from)}: ${SLEPT_TEXT[pair.slept ?? "other"]}, ${km(pair.shuttleKm)}`).join("; ")}>
                          {strip.map((night) => (
                            <i
                              key={night.from}
                              className={night.slept ? `is-${night.slept}${night.counted ? "" : " is-out"}` : ""}
                              title={night.slept ? `${shortDay(night.from)} para ${shortDay(night.to)}: ${SLEPT_TEXT[night.slept]}, ${km(night.km)}` : undefined}
                            />
                          ))}
                        </div>
                        <div className="repetition__km">
                          <strong>{km(entry.totalKm)}</strong>
                          <small>
                            {own?.nights ? <span className="repetition__save" title={`Um hotel perto da área sairia ${brl(own.saving)} mais barato`}>hotel −{brl(own.saving)}</span> : perKm ? brl(entry.totalKm * perKm) : `${km(entry.averageKm)} por noite`}
                          </small>
                        </div>
                        <div className="repetition__actions">
                          <button type="button" className="compact-button" aria-pressed={id === chosenId} title="Mostrar o trajeto no mapa" onClick={() => pick(id === chosenId ? null : id)}>
                            <MapPin size={15} aria-hidden="true" />
                            <span>Mapa</span>
                          </button>
                          <button
                            type="button"
                            className="compact-button"
                            title="Comparar os dias desta equipe"
                            onClick={() => onCompare({ plate, prefix: team?.prefix ?? "", name: vehicle?.name ?? name, base: team?.base, days: entry.run.slice(-COMPARE_MAX_DAYS) })}
                          >
                            <GitCompareArrows size={15} aria-hidden="true" />
                            <span>Comparar</span>
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
            ) : (
              <p className="repetition__state">
                Nenhuma equipe repetiu a região com esses filtros.{" "}
                <button type="button" className="repetition__clear" onClick={() => { setQuery(""); choose({ base: null, slept: "all", minKm: 30 }); }}>Limpar filtros</button>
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
