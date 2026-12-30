import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ChevronDown, Clock, Eye, EyeOff, Info, Pause, Play, X } from "lucide-react";
import type { Coordinate, FuelStation, Hotel, StopPoint, WorkshopOrder } from "../types";
import { annotateStopsWithBases } from "../map/bases";
import { compareDays, type ComparedDay, type DaySummary, type DayTrace, type PairSummary } from "../map/day-compare";
import { stopsTitle, type MomentPoint } from "../map/day-moments";
import type { Place } from "../map/day-trace";
import { annotateStopsWithFuel } from "../map/fuel";
import { annotateStopsWithHotels } from "../map/hotels";
import { nameStops, type TeamPlace } from "../map/team-places";
import { ruleTrace, type RawDay } from "../map/rule-trace";
import { estimateLunch, needsSi } from "../map/estimated-lunch";
import { fillRestaurantLunch, joinRestaurantLunch } from "../map/restaurant-lunch";
import { formatWorkdayDuration, markWorkday } from "../map/workday";
import { annotateStopsWithWorkshop } from "../map/workshop";
import { plateKey } from "../map/checklist";
import { CHOICES_KEY, MIN_KM_OPTIONS, hours, readChoices, type RepetitionChoices } from "../map/repetition-page";
import { DayChecklistButton, useChecklistDays } from "./Checklist";
import { DayInsightsModal } from "./DayInsightsModal";
import { extraDoDia, extraNoTotal } from "../map/ponto-real";
import { today, usePonto, useSiEquipe } from "./usePonto";
import type { CompareLayer } from "./OperationsMap";
import "./day-compare.css";

/** Uma cor por dia, na ordem. Distintas entre si no mapa escuro e no satélite. */
export const COMPARE_COLORS = ["#4cc9f0", "#f2c94c", "#ef476f", "#8fd14f", "#b388ff", "#ff9f43"];
export const COMPARE_MAX_DAYS = COMPARE_COLORS.length;

export interface CompareVehicleOption {
  plate: string;
  prefix: string;
  name: string;
  supervisor: string;
  base?: string;
}

export interface CompareSelection {
  plate: string;
  prefix: string;
  name: string;
  base?: string;
  /** Dias em AAAA-MM-DD. */
  days: string[];
}

const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const km = (value: number) => `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: value < 10 ? 1 : 0 })} km`;
// ---------------------------------------------------------------------------------------------
// Dados
// ---------------------------------------------------------------------------------------------

/** `sleeps`: onde o veículo costuma dormir, pelo histórico. */
type LoadedDay = RawDay & { sleeps?: Place[]; workshop?: WorkshopOrder[] };

/** Carrega os dias escolhidos da mesma equipe e confere, pela regra da Repetição de região, se voltou à base e ao mesmo local. */
export function useDayCompare(selection: CompareSelection | null, hotels: Hotel[], stations: FuelStation[], places: readonly TeamPlace[]) {
  const [loaded, setLoaded] = useState<{ key: string; days: Array<LoadedDay | null> } | null>(null);
  const key = selection ? `${selection.plate}|${selection.days.join(",")}` : null;

  useEffect(() => {
    if (!selection || !key) {
      setLoaded(null);
      return;
    }
    let cancelled = false;
    setLoaded(null);
    Promise.all(
      selection.days.map(async (day): Promise<LoadedDay | null> => {
        try {
          const response = await fetch(`/api/vehicle-day?imei=${encodeURIComponent(plateKey(selection.plate))}&day=${day}&sleeps=1`);
          if (!response.ok) return null;
          const payload = (await response.json()) as { day?: string; route?: Coordinate[]; stops?: StopPoint[]; distanceKm?: number; sleeps?: Place[]; workshop?: WorkshopOrder[] };
          // O servidor devolve o último dia quando o pedido não existe: só vale o dia pedido.
          if (payload.day && payload.day !== day) return null;
          return { day, route: payload.route ?? [], stops: payload.stops ?? [], distanceKm: payload.distanceKm ?? 0, sleeps: payload.sleeps, workshop: payload.workshop };
        } catch {
          return null;
        }
      })
    ).then((days) => {
      if (!cancelled) setLoaded({ key, days });
    });
    return () => {
      cancelled = true;
    };
    // `selection` só muda junto com `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  /** Cada dia só com o que o GPS mostra. */
  const seen = useMemo(() => {
    if (!selection || !loaded || loaded.key !== key) return null;
    const traces: DayTrace[] = [];
    for (const raw of loaded.days) {
      if (!raw) continue;
      const annotated = annotateStopsWithBases(annotateStopsWithHotels(annotateStopsWithFuel(raw.stops, stations), hotels), selection.base);
      const { workday, stops } = markWorkday(annotated, { day: raw.day, now: Date.now(), moved: raw.route.length > 1, route: raw.route });
      const seenLunch = joinRestaurantLunch({ workday, stops: annotateStopsWithWorkshop(stops, raw.workshop, Date.now()) }, places);
      traces.push({ day: raw.day, route: raw.route, stops: nameStops(seenLunch.stops, places), workday: seenLunch.workday, distanceKm: raw.distanceKm, workshop: raw.workshop });
    }
    return traces;
  }, [selection, loaded, key, hotels, stations, places]);

  // O almoço dentro de uma parada longa depende de o dia ter SI: o SGPO só é consultado quando faz diferença.
  const doubtful = useMemo(() => (seen ?? []).filter((trace) => needsSi(trace, { day: trace.day, now: Date.now() })).map((trace) => trace.day).sort(), [seen]);
  const { si } = useSiEquipe(selection && doubtful.length ? selection.prefix : "", doubtful[0], doubtful[doubtful.length - 1]);

  return useMemo(() => {
    if (!selection || !loaded || !seen) return { loading: Boolean(selection), traces: [] as DayTrace[], missing: [] as string[], days: [] as ComparedDay[], pairs: [] as PairSummary[] };
    const missing: string[] = [];
    const traces = seen.map((trace) => fillRestaurantLunch(estimateLunch(trace, si?.ok ? (si.dias[trace.day] ?? null) : null, { day: trace.day, now: Date.now() }), places, { day: trace.day }));
    for (const day of selection.days) if (!traces.some((trace) => trace.day === day) || !traces.find((trace) => trace.day === day)!.route.length) missing.push(day);
    const moved = loaded.days.filter((raw): raw is LoadedDay => raw !== null && raw.route.length > 1);
    const { days, pairs } = compareDays(
      traces.filter((trace) => trace.route.length > 1),
      hotels,
      moved.find((raw) => raw.sleeps)?.sleeps,
      moved.map((raw) => ruleTrace(raw))
    );
    return { loading: false, traces, missing, days, pairs };
  }, [selection, loaded, seen, si, hotels, places]);
}

/** O que o mapa desenha: um traçado por dia, com onde acordou, onde dormiu e as paradas de trabalho. */
export function compareLayers(selectionDays: string[], traces: DayTrace[], days: ComparedDay[], hidden: ReadonlySet<string>): CompareLayer[] {
  const sorted = [...selectionDays].sort();
  return sorted.flatMap((day, index): CompareLayer[] => {
    const trace = traces.find((item) => item.day === day);
    const summary = days.find((item) => item.day === day);
    if (!trace || hidden.has(day)) return [];
    const points: CompareLayer["points"] = (summary?.stops ?? []).map((stop) => ({
      latitude: stop.latitude,
      longitude: stop.longitude,
      kind: stop.kind === "meal" ? "meal" : "stop",
      label: "",
      at: stop.at,
      title: stop.kind === "meal" ? (stop.place ? `Almoço · ${stop.place}` : "Almoço") : "Parada de serviço",
      detail: `${shortDay(day)}, ${stop.time} às ${stop.until}, ficou ${hours(stop.minutes)}`
    }));
    if (summary?.wake) points.push({ ...summary.wake, kind: "wake", label: "" });
    if (summary?.bed) points.push({ ...summary.bed, kind: "bed", label: `${shortDay(day)} dorme` });
    return [{ day, color: COMPARE_COLORS[index % COMPARE_COLORS.length], route: trace.route, points }];
  });
}

// ---------------------------------------------------------------------------------------------
// Janela: escolher a equipe e os dias
// ---------------------------------------------------------------------------------------------

interface ModalProps {
  vehicles: CompareVehicleOption[];
  availableDays: string[];
  initialPlate: string | null;
  initialDay: string | null;
  formatDay: (day: string) => string;
  onConfirm: (selection: CompareSelection) => void;
  onClose: () => void;
}

export function CompareModal({ vehicles, availableDays, initialPlate, initialDay, formatDay, onConfirm, onClose }: ModalProps) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const newestFirst = useMemo(() => [...availableDays].sort().reverse(), [availableDays]);
  const initialVehicle = initialPlate ? vehicles.find((item) => plateKey(item.plate) === plateKey(initialPlate)) ?? null : null;
  const [chosen, setChosen] = useState<CompareVehicleOption | null>(initialVehicle);
  const [query, setQuery] = useState("");
  const [days, setDays] = useState<string[]>(() => {
    const anchor = initialDay && newestFirst.includes(initialDay) ? newestFirst.indexOf(initialDay) : 0;
    return newestFirst.slice(anchor, anchor + 2);
  });

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const matches = useMemo(() => {
    const term = normalize(query.trim());
    if (!term) return [];
    return vehicles
      .filter((item) => normalize(`${item.plate} ${item.prefix} ${item.name} ${item.supervisor}`).includes(term))
      .slice(0, 8);
  }, [query, vehicles]);

  const toggle = (day: string) =>
    setDays((current) => {
      if (current.includes(day)) return current.filter((item) => item !== day);
      return current.length >= COMPARE_MAX_DAYS ? current : [...current, day];
    });
  const recent = (count: number) => setDays(newestFirst.slice(0, count));
  const sorted = [...days].sort();
  const consecutive = sorted.every((day, index) => index === 0 || Date.parse(`${day}T12:00:00-03:00`) - Date.parse(`${sorted[index - 1]}T12:00:00-03:00`) === 86_400_000);
  const ready = Boolean(chosen) && days.length >= 2;

  return createPortal(
    <div className="compare-modal" onClick={onClose}>
      <div className="compare-modal__panel" role="dialog" aria-modal="true" aria-label="Comparar dias" onClick={(event) => event.stopPropagation()}>
        <header>
          <div>
            <h2>Comparar dias da mesma equipe</h2>
            <p>Veja se a equipe voltou à base e ao mesmo local no dia seguinte.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar">
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="compare-modal__body">
          <section>
            <label htmlFor={`${listId}-q`}>Equipe ou placa</label>
            {chosen ? (
              <div className="compare-chosen">
                <span>
                  <strong>{chosen.plate}</strong> · {chosen.prefix || chosen.name}
                  {chosen.supervisor ? <small>{chosen.supervisor}</small> : null}
                </span>
                <button type="button" onClick={() => { setChosen(null); setQuery(""); }}>Trocar</button>
              </div>
            ) : (
              <>
                <input
                  id={`${listId}-q`}
                  ref={inputRef}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Digite a placa, o prefixo ou o nome"
                  autoComplete="off"
                  role="combobox"
                  aria-expanded={matches.length > 0}
                  aria-controls={listId}
                />
                <ul id={listId} className="compare-options" role="listbox">
                  {matches.map((item) => (
                    <li key={item.plate}>
                      <button type="button" role="option" aria-selected="false" onClick={() => setChosen(item)}>
                        <strong>{item.plate}</strong>
                        <span>{item.prefix || item.name}</span>
                        <small>{item.supervisor}</small>
                      </button>
                    </li>
                  ))}
                  {query.trim() && !matches.length ? <li className="compare-options__empty">Nenhuma equipe encontrada.</li> : null}
                </ul>
              </>
            )}
          </section>
          <section>
            <div className="compare-days__head">
              <label>Dias <small>(até {COMPARE_MAX_DAYS})</small></label>
              <div className="compare-presets">
                {[2, 3, 5].map((count) => (
                  <button key={count} type="button" onClick={() => recent(count)}>
                    Últimos {count}
                  </button>
                ))}
              </div>
            </div>
            <div className="compare-days" role="group" aria-label="Dias disponíveis">
              {newestFirst.map((day) => {
                const index = sorted.indexOf(day);
                return (
                  <button
                    key={day}
                    type="button"
                    className={index >= 0 ? "is-on" : ""}
                    aria-pressed={index >= 0}
                    onClick={() => toggle(day)}
                    style={index >= 0 ? ({ "--day-color": COMPARE_COLORS[index % COMPARE_COLORS.length] } as React.CSSProperties) : undefined}
                  >
                    {index >= 0 ? <i aria-hidden="true" /> : null}
                    {formatDay(day)}
                  </button>
                );
              })}
            </div>
            <p className="compare-modal__hint">
              {days.length < 2
                ? "Escolha pelo menos 2 dias."
                : consecutive
                  ? `${days.length} dias seguidos.`
                  : `${days.length} dias, nem todos seguidos: a volta à base só é conferida entre dias seguidos.`}
            </p>
          </section>
        </div>
        <footer>
          <button type="button" className="is-quiet" onClick={onClose}>Cancelar</button>
          <button
            type="button"
            disabled={!ready}
            onClick={() => chosen && onConfirm({ plate: chosen.plate, prefix: chosen.prefix, name: chosen.name, base: chosen.base, days: sorted })}
          >
            Comparar
          </button>
        </footer>
      </div>
    </div>,
    document.body
  );
}

// ---------------------------------------------------------------------------------------------
// Painel: legenda dos dias e as voltas entre eles
// ---------------------------------------------------------------------------------------------

interface PanelProps {
  selection: CompareSelection;
  loading: boolean;
  days: ComparedDay[];
  pairs: PairSummary[];
  missing: string[];
  hidden: ReadonlySet<string>;
  onToggleDay: (day: string) => void;
  /** Horário mostrado no mapa. */
  shownAt: number | null;
  /** null volta ao percurso inteiro. */
  onShow: (point: MomentPoint | null, day: string) => void;
  /** Dia em reprodução, tocando ou pausado. */
  replayDay: string | null;
  replaying: boolean;
  onReplay: (day: string) => void;
  onClose: () => void;
  onChange: () => void;
  formatDay: (day: string) => string;
}

/** O que aconteceu entre um dia e o seguinte, numa linha. */
function pairText(pair: PairSummary, minKm: number): ReactNode {
  if (pair.proof)
    return (
      <>
        <b>Voltou à base e ao mesmo local</b>, {km(pair.proof.km)}{pair.proof.km < minKm ? ` (abaixo de ${minKm} km)` : ""}
      </>
    );
  if (pair.verdict === "same") return pair.consecutive ? "Mesmo local, sem volta à base" : "Mesmo local, em dias não seguidos";
  if (pair.verdict === "unknown") return "Sem trabalho nos dois dias para comparar";
  return (pair.centerKm ?? 0) < 2 ? "Perto do dia anterior, com pouco tempo no mesmo local" : `Mudou de local: trabalho a ${km(pair.centerKm ?? 0)} do dia anterior`;
}

const OPEN_DAYS_KEY = "pegasus.compareStops";
function readOpenDays(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(OPEN_DAYS_KEY) ?? "[]") as unknown;
    return Array.isArray(saved) ? saved.filter((day): day is string => typeof day === "string") : [];
  } catch {
    return [];
  }
}

export function ComparePanel({ selection, loading, days, pairs, missing, hidden, onToggleDay, shownAt, onShow, replayDay, replaying, onReplay, onClose, onChange, formatDay }: PanelProps) {
  const sortedDays = [...selection.days].sort();
  const checklists = useChecklistDays(selection.days);
  const { ponto, loading: pontoLoading } = usePonto(selection.prefix, sortedDays[0], sortedDays[sortedDays.length - 1]);
  const extraTotal = extraNoTotal(ponto, sortedDays, today());
  const [infoOpen, setInfoOpen] = useState(false);
  const infoButton = useRef<HTMLButtonElement>(null);
  const closeInfo = useCallback(() => {
    setInfoOpen(false);
    infoButton.current?.focus();
  }, []);
  // O mínimo de km é o mesmo da Repetição de região: mudar aqui muda lá, e fica lembrado.
  const [minKm, setMinKm] = useState(() => readChoices(window.localStorage).minKm);
  const chooseMinKm = (value: RepetitionChoices["minKm"]) => {
    setMinKm(value);
    try {
      localStorage.setItem(CHOICES_KEY, JSON.stringify({ ...readChoices(window.localStorage), minKm: value }));
    } catch {
      // Sem armazenamento: a escolha vale só enquanto o painel está aberto.
    }
  };
  // Dias com a lista de paradas aberta: volta como ficou.
  const [openDays, setOpenDays] = useState<string[]>(readOpenDays);
  const toggleStops = (day: string) => {
    const next = openDays.includes(day) ? openDays.filter((item) => item !== day) : [...openDays, day].slice(-30);
    setOpenDays(next);
    try {
      localStorage.setItem(OPEN_DAYS_KEY, JSON.stringify(next));
    } catch {
      // Sem armazenamento: vale só enquanto o painel está aberto.
    }
  };
  const returns = pairs.filter((pair) => pair.proof && pair.proof.km >= minKm);
  const totalKm = returns.reduce((sum, pair) => sum + pair.proof!.km, 0);
  const hotels = [...new Map(returns.flatMap((pair) => (pair.hotelNear ? [[pair.hotelNear.name, pair.hotelNear] as const] : []))).values()];

  return (
    <aside className="compare-panel" aria-label="Comparação de dias">
      <header>
        <div>
          <h3>
            {selection.plate}
            <button
              ref={infoButton}
              type="button"
              className={`compare-info ${infoOpen ? "is-on" : ""}`}
              onClick={() => setInfoOpen(true)}
              aria-haspopup="dialog"
              aria-label="Resumo da operação"
              title="Resumo da operação"
            >
              <Info size={14} aria-hidden="true" />
            </button>
          </h3>
          <p>{selection.prefix || selection.name}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Sair da comparação" title="Sair da comparação">
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      {loading ? <p className="compare-panel__state">Carregando {sortedDays.length} dias…</p> : null}
      {!loading && returns.length > 0 ? (
        <p className="compare-panel__summary">
          Voltou à base e ao mesmo local no dia seguinte <b>{returns.length} {returns.length === 1 ? "vez" : "vezes"}</b>. Rodou <b>{km(totalKm)}</b> {returns.length === 1 ? "nessa ida e volta" : "nessas idas e voltas"}.
          {hotels.length ? ` Hotel mais perto do local: ${hotels.map((hotel) => `${hotel.name} (${km(hotel.km)})`).join(", ")}.` : ""}
        </p>
      ) : null}
      {extraTotal ? (
        <p className="compare-extra-total" title="Pelo ponto do Gerenciador de Equipes: o que cada pessoa trabalhou além da carga do dia, somado">
          {extraTotal.value ? <b>{extraTotal.value}</b> : null} {extraTotal.text}
        </p>
      ) : null}
      {ponto && !ponto.ok && ponto.motivo === "indisponivel" ? <p className="compare-panel__state">Não foi possível buscar o ponto agora.</p> : null}
      {!loading && missing.length > 0 ? <p className="compare-panel__state">Sem percurso em {missing.map(shortDay).join(", ")}.</p> : null}
      <ol className="compare-days-list">
        {sortedDays.map((day, index) => {
          const summary = days.find((item) => item.day === day);
          const pair = pairs.find((item) => item.to === day);
          const off = replayDay ? replayDay !== day : hidden.has(day);
          const show = (point: MomentPoint) => {
            if (hidden.has(day)) onToggleDay(day);
            // Na reprodução, o clique leva o carro até lá, mesmo se ele já passou por ali.
            onShow(shownAt === point.at && replayDay !== day ? null : point, day);
          };
          const extra = loading ? null : extraDoDia(ponto, day, summary ? (summary.insight.inProgress ? null : summary.insight.overtimeMinutes) : null, today());
          const color = COMPARE_COLORS[index % COMPARE_COLORS.length];
          return (
            <li key={day}>
              {pair ? (
                <p className={`compare-link is-${pair.verdict}${pair.proof && pair.proof.km < minKm ? " is-below" : ""}`} title={pair.proof ? "Km do local até a base e da base até o local" : undefined}>
                  <ArrowDown size={14} aria-hidden="true" />
                  <span>{pairText(pair, minKm)}</span>
                </p>
              ) : null}
              <div className={`compare-day ${off ? "is-off" : ""}`}>
                <button
                  type="button"
                  className="compare-day__toggle"
                  onClick={() => onToggleDay(day)}
                  aria-pressed={!off}
                  aria-label={`${off ? "Mostrar" : "Ocultar"} ${formatDay(day)}`}
                  style={{ "--day-color": color } as React.CSSProperties}
                >
                  <i aria-hidden="true" />
                  {off ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                </button>
                <p className="compare-day__title">
                  <strong>{formatDay(day)}</strong>
                  {summary ? (
                    <button
                      type="button"
                      className={`day-replay ${replayDay === day ? "is-on" : ""}`}
                      onClick={() => onReplay(day)}
                      aria-label={`${replayDay === day && replaying ? "Pausar" : "Reproduzir"} o percurso de ${formatDay(day)}`}
                      title={replayDay === day && replaying ? "Pausar" : "Reproduzir o percurso"}
                    >
                      {replayDay === day && replaying ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                    </button>
                  ) : null}
                  <DayChecklistButton
                    key={`${selection.plate}-${day}`}
                    load={loading ? "loading" : checklists.of(day)}
                    day={day}
                    label={formatDay(day)}
                    plate={selection.plate}
                    moved={Boolean(summary)}
                    onRetry={() => checklists.retry(day)}
                  />
                  {summary ? <small>{km(summary.km)}{summary.workday ? ` · ${formatWorkdayDuration(summary.workday.minutes)}` : ""}</small> : null}
                </p>
                {summary ? (
                    <ol className="compare-moments">
                      {summary.moments.map((moment, step) => (
                        <li key={step} className={`is-${moment.mark}${moment.points.some((point) => point.at === shownAt) ? " is-shown" : ""}`}>
                          <span className="compare-moments__times">
                            {moment.points.map((point, order) => (
                              <Fragment key={point.at}>
                                {order ? " às " : null}
                                <button
                                  type="button"
                                  aria-pressed={shownAt === point.at}
                                  aria-label={`Mostrar no mapa: ${point.label}`}
                                  title="Mostrar no mapa onde o veículo estava"
                                  onClick={() => show(point)}
                                >
                                  {point.time}
                                </button>
                              </Fragment>
                            ))}
                          </span>
                          <span>{moment.text}</span>
                        </li>
                      ))}
                    </ol>
                ) : (
                  <small className="compare-day__empty">{loading ? "Carregando…" : "Sem percurso neste dia."}</small>
                )}
                {extra ? (
                  <p className="compare-extra">
                    <Clock size={13} aria-hidden="true" />
                    <span>
                      {extra.value ? <b>{extra.value}</b> : null} {extra.text}
                      {extra.gps ? <em>{extra.gps}</em> : null}
                    </span>
                  </p>
                ) : null}
                {summary?.stops.length ? (
                  <div className="compare-stops">
                    <button type="button" className="compare-stops__toggle" aria-expanded={openDays.includes(day)} onClick={() => toggleStops(day)}>
                      <ChevronDown size={14} aria-hidden="true" />
                      {stopsTitle(summary.stops)}
                    </button>
                    {openDays.includes(day) ? (
                      <ol style={{ "--day-color": color } as React.CSSProperties}>
                        {summary.stops.map((stop) => (
                          <li key={stop.at} className={`is-${stop.kind}`}>
                            <button
                              type="button"
                              aria-pressed={shownAt === stop.at}
                              title="Mostrar no mapa"
                              onClick={() => show(stop)}
                            >
                              <strong>{stop.time} às {stop.until}</strong>
                              <span>{stop.kind === "meal" ? "almoço" : "ficou"} {hours(stop.minutes)}</span>
                            </button>
                          </li>
                        ))}
                      </ol>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="compare-threshold" role="group" aria-label="Km mínimo de ida e volta">
        <span>Contar a partir de</span>
        {MIN_KM_OPTIONS.map((value) => (
          <button key={value} type="button" className={value === minKm ? "is-on" : ""} aria-pressed={value === minKm} onClick={() => chooseMinKm(value)}>
            {value} km
          </button>
        ))}
      </div>
      <footer>
        <button type="button" onClick={onChange}>Trocar equipe ou dias</button>
      </footer>
      {infoOpen ? (
        <DayInsightsModal plate={selection.plate} prefix={selection.prefix} ponto={ponto} pontoLoading={pontoLoading} label={selection.prefix || selection.name} sortedDays={sortedDays} days={days} loading={loading} onClose={closeInfo} />
      ) : null}
    </aside>
  );
}

/** Hook auxiliar para o estado dos dias ocultos. */
export function useHiddenDays() {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const toggle = useCallback(
    (day: string) =>
      setHidden((current) => {
        const next = new Set(current);
        if (next.has(day)) next.delete(day);
        else next.add(day);
        return next;
      }),
    []
  );
  const reset = useCallback(() => setHidden(new Set()), []);
  return { hidden, toggle, reset };
}
