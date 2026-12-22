import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Eye, EyeOff, Info, X } from "lucide-react";
import type { Coordinate, FuelStation, Hotel, StopPoint } from "../types";
import { annotateStopsWithBases } from "../map/bases";
import { compareDays, type DaySummary, type DayTrace, type PairSummary } from "../map/day-compare";
import type { Place } from "../map/day-trace";
import { annotateStopsWithFuel } from "../map/fuel";
import { annotateStopsWithHotels } from "../map/hotels";
import { ruleTrace, type RawDay } from "../map/rule-trace";
import { formatWorkdayDuration, markWorkday } from "../map/workday";
import { plateKey } from "../map/checklist";
import { CHOICES_KEY, MIN_KM_OPTIONS, hours, moment, readChoices, type RepetitionChoices } from "../map/repetition-page";
import { DayInsightsModal } from "./DayInsightsModal";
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
const clock = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" });
const km = (value: number) => `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: value < 10 ? 1 : 0 })} km`;
// ---------------------------------------------------------------------------------------------
// Dados
// ---------------------------------------------------------------------------------------------

/** `sleeps`: onde o veículo costuma dormir, pelo histórico. */
type LoadedDay = RawDay & { sleeps?: Place[] };

/** Carrega os dias escolhidos da mesma equipe e confere, pela regra da Repetição de região, se voltou à base e ao mesmo local. */
export function useDayCompare(selection: CompareSelection | null, hotels: Hotel[], stations: FuelStation[]) {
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
          const payload = (await response.json()) as { day?: string; route?: Coordinate[]; stops?: StopPoint[]; distanceKm?: number; sleeps?: Place[] };
          // O servidor devolve o último dia quando o pedido não existe: só vale o dia pedido.
          if (payload.day && payload.day !== day) return null;
          return { day, route: payload.route ?? [], stops: payload.stops ?? [], distanceKm: payload.distanceKm ?? 0, sleeps: payload.sleeps };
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

  return useMemo(() => {
    if (!selection || !loaded || loaded.key !== key) return { loading: Boolean(selection), traces: [] as DayTrace[], missing: [] as string[], days: [] as DaySummary[], pairs: [] as PairSummary[] };
    const traces: DayTrace[] = [];
    const missing: string[] = [];
    for (const raw of loaded.days) {
      if (!raw) continue;
      const annotated = annotateStopsWithBases(annotateStopsWithHotels(annotateStopsWithFuel(raw.stops, stations), hotels), selection.base);
      const { workday, stops } = markWorkday(annotated, { day: raw.day, now: Date.now(), moved: raw.route.length > 1, route: raw.route });
      traces.push({ day: raw.day, route: raw.route, stops, workday, distanceKm: raw.distanceKm });
    }
    for (const day of selection.days) if (!traces.some((trace) => trace.day === day) || !traces.find((trace) => trace.day === day)!.route.length) missing.push(day);
    const moved = loaded.days.filter((raw): raw is LoadedDay => raw !== null && raw.route.length > 1);
    const { days, pairs } = compareDays(
      traces.filter((trace) => trace.route.length > 1),
      hotels,
      moved.find((raw) => raw.sleeps)?.sleeps,
      moved.map((raw) => ruleTrace(raw))
    );
    return { loading: false, traces, missing, days, pairs };
  }, [selection, loaded, key, hotels, stations]);
}

/** O que o mapa desenha: um traçado por dia, com onde acordou, onde dormiu e as paradas de trabalho. */
export function compareLayers(selectionDays: string[], traces: DayTrace[], days: DaySummary[], hidden: ReadonlySet<string>): CompareLayer[] {
  const sorted = [...selectionDays].sort();
  return sorted.flatMap((day, index): CompareLayer[] => {
    const trace = traces.find((item) => item.day === day);
    const summary = days.find((item) => item.day === day);
    if (!trace || hidden.has(day)) return [];
    const points: CompareLayer["points"] = (summary?.workStops ?? []).map((stop) => ({ latitude: stop.latitude, longitude: stop.longitude, kind: "stop", label: "" }));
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
  days: DaySummary[];
  pairs: PairSummary[];
  missing: string[];
  hidden: ReadonlySet<string>;
  onToggleDay: (day: string) => void;
  onClose: () => void;
  onChange: () => void;
  formatDay: (day: string) => string;
}

const PAIR_TITLE: Record<PairSummary["verdict"], string> = {
  returned: "Voltou à base e ao mesmo local",
  same: "Mesmo local, sem volta à base",
  changed: "Mudou de local",
  unknown: "Sem dados"
};
const SLEPT = { base: "na base", hotel: "em hotel", other: "em outro lugar" } as const;

/** Um momento da volta, com o mesmo marcador da Repetição de região: ponto cheio no local, anel na base. */
function Step({ at, base = false, children }: { at: number; base?: boolean; children: ReactNode }) {
  const { date, time } = moment(at);
  return (
    <li className={base ? "is-base" : ""}>
      <span><strong>{date}</strong> {time}</span>
      <span>{children}</span>
    </li>
  );
}

function PairNote({ pair, minKm }: { pair: PairSummary; minKm: number }) {
  const { proof, minutes } = pair;
  if (pair.verdict === "unknown") return <p>Sem trabalho nos dois dias para comparar.</p>;
  if (proof)
    return (
      <>
        <ol className="compare-proof">
          <Step at={proof.leftAt}>saiu do local, ficou {hours(proof.minutes[0])}</Step>
          <Step at={proof.baseAt} base>esteve na Base {proof.base.name}</Step>
          <Step at={proof.backAt}>voltou ao local, ficou {hours(proof.minutes[1])}</Step>
        </ol>
        <p>
          <b>{km(proof.km)}</b> de ida e volta{proof.km < minKm ? `, abaixo dos ${minKm} km escolhidos` : ""}.
          {proof.km >= minKm && pair.hotelNear ? ` Hotel mais perto do local: ${pair.hotelNear.name} (${km(pair.hotelNear.km)}).` : ""}
        </p>
      </>
    );
  if (pair.verdict === "same")
    return (
      <p>
        Ficou {hours(minutes![0])} no primeiro dia e {hours(minutes![1])} no segundo.{" "}
        {pair.consecutive ? `Não há parada na base entre os dois${pair.slept ? `; dormiu ${SLEPT[pair.slept]}` : ""}.` : "Os dias não são seguidos."}
      </p>
    );
  return <p>{(pair.centerKm ?? 0) < 2 ? "Trabalhou perto do dia anterior, mas com pouco tempo no mesmo local para valer como volta." : `O trabalho ficou a ${km(pair.centerKm ?? 0)} do dia anterior.`}</p>;
}

export function ComparePanel({ selection, loading, days, pairs, missing, hidden, onToggleDay, onClose, onChange, formatDay }: PanelProps) {
  const sortedDays = [...selection.days].sort();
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
  const returns = pairs.filter((pair) => pair.proof && pair.proof.km >= minKm);
  const totalKm = returns.reduce((sum, pair) => sum + pair.proof!.km, 0);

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
        </p>
      ) : null}
      {!loading && missing.length > 0 ? <p className="compare-panel__state">Sem percurso em {missing.map(shortDay).join(", ")}.</p> : null}
      <ol className="compare-days-list">
        {sortedDays.map((day, index) => {
          const summary = days.find((item) => item.day === day);
          const pair = pairs.find((item) => item.to === day);
          const off = hidden.has(day);
          const color = COMPARE_COLORS[index % COMPARE_COLORS.length];
          return (
            <li key={day}>
              {pair ? (
                <div className={`compare-pair is-${pair.verdict}`}>
                  <strong>
                    {PAIR_TITLE[pair.verdict]}
                    <small>{shortDay(pair.from)} → {shortDay(pair.to)}</small>
                  </strong>
                  <PairNote pair={pair} minKm={minKm} />
                </div>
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
                <div>
                  <strong>{formatDay(day)}</strong>
                  {summary ? (
                    <small>
                      {km(summary.km)}
                      {summary.workday ? ` · ${clock.format(summary.workday.start)}${summary.workday.end ? `–${clock.format(summary.workday.end)}` : ""} · ${formatWorkdayDuration(summary.workday.minutes)}` : ""}
                      <br />
                      Acordou: {summary.wakeLabel} · Dormiu: {summary.bedLabel}
                    </small>
                  ) : (
                    <small>{loading ? "Carregando…" : "Sem percurso neste dia."}</small>
                  )}
                </div>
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
        <DayInsightsModal plate={selection.plate} prefix={selection.prefix} label={selection.prefix || selection.name} sortedDays={sortedDays} days={days} loading={loading} onClose={closeInfo} />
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
