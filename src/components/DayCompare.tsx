import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Eye, EyeOff, Info, X } from "lucide-react";
import type { Coordinate, FuelStation, Hotel, StopPoint } from "../types";
import { annotateStopsWithBases } from "../map/bases";
import { compareDays, type DaySummary, type DayTrace, type PairSummary } from "../map/day-compare";
import { OVERTIME_TOLERANCE_MIN, totalInsights } from "../map/day-insights";
import { annotateStopsWithFuel } from "../map/fuel";
import { annotateStopsWithHotels } from "../map/hotels";
import { formatWorkdayDuration, markWorkday } from "../map/workday";
import { plateKey } from "../map/checklist";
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
/** Deslocamento entre dormir e trabalhar (volta + ida) a partir do qual vale pensar em hospedar perto da área. */
const SHUTTLE_OPTIONS = [30, 50, 80, 100];
const SHUTTLE_DEFAULT_KM = 50;
const weekdayLabel = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "America/Fortaleza" });
/** "10h37"; "—" quando não há valor. */
const hm = (minutes: number | null) => (minutes === null ? "—" : formatWorkdayDuration(Math.round(minutes)));

// ---------------------------------------------------------------------------------------------
// Dados
// ---------------------------------------------------------------------------------------------

interface RawDay {
  day: string;
  route: Coordinate[];
  stops: StopPoint[];
  distanceKm: number;
}

/** Carrega os dias escolhidos da mesma equipe e faz a análise de repetição entre eles. */
export function useDayCompare(selection: CompareSelection | null, hotels: Hotel[], stations: FuelStation[]) {
  const [loaded, setLoaded] = useState<{ key: string; days: Array<RawDay | null> } | null>(null);
  const key = selection ? `${selection.plate}|${selection.days.join(",")}` : null;

  useEffect(() => {
    if (!selection || !key) {
      setLoaded(null);
      return;
    }
    let cancelled = false;
    setLoaded(null);
    Promise.all(
      selection.days.map(async (day): Promise<RawDay | null> => {
        try {
          const response = await fetch(`/api/vehicle-day?imei=${encodeURIComponent(plateKey(selection.plate))}&day=${day}`);
          if (!response.ok) return null;
          const payload = (await response.json()) as { day?: string; route?: Coordinate[]; stops?: StopPoint[]; distanceKm?: number };
          // O servidor devolve o último dia quando o pedido não existe: só vale o dia pedido.
          if (payload.day && payload.day !== day) return null;
          return { day, route: payload.route ?? [], stops: payload.stops ?? [], distanceKm: payload.distanceKm ?? 0 };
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
    const { days, pairs } = compareDays(traces.filter((trace) => trace.route.length > 1), hotels);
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
            <p>Veja se a equipe voltou ao mesmo lugar em dias seguidos.</p>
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
                  : `${days.length} dias, nem todos seguidos: a análise de repetição vale melhor para dias seguidos.`}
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
// Painel: legenda dos dias e leitura da repetição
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

function PairNote({ pair, threshold }: { pair: PairSummary; threshold: number }) {
  const back = pair.slept === "base" || pair.slept === "other";
  if (pair.verdict === "unknown") return <p className="compare-pair__detail">Sem paradas de trabalho nos dois dias para comparar.</p>;
  if (pair.verdict === "changed")
    return <p className="compare-pair__detail">O trabalho ficou a {km(pair.centerKm ?? 0)} do dia anterior.</p>;
  return (
    <>
      <p className="compare-pair__detail">{Math.round((pair.sharedShare ?? 0) * 100)}% do trabalho a menos de 2 km de onde trabalhou no dia anterior.</p>
      {pair.consecutive && pair.shuttleKm !== null && pair.shuttleKm >= threshold && back ? (
        <p className="compare-pair__flag">
          Andou cerca de {km(pair.shuttleKm)} entre {pair.slept === "base" ? "a base" : "onde dormiu"} e a área.
          {pair.hotelNear ? ` Hotel mais perto da área: ${pair.hotelNear.name} (${km(pair.hotelNear.km)}).` : ""}
        </p>
      ) : pair.consecutive && pair.slept === "hotel" ? (
        <p className="compare-pair__ok">Dormiu em hotel e o deslocamento até a área foi de {km(pair.shuttleKm ?? 0)}.</p>
      ) : null}
      {!pair.consecutive ? <p className="compare-pair__detail">Dias não seguidos.</p> : null}
    </>
  );
}

/** Resumo da operação dos dias escolhidos: tempo andando, postos e hora extra estimada. */
function InsightsCard({ id, sortedDays, days, loading }: { id: string; sortedDays: string[]; days: DaySummary[]; loading: boolean }) {
  const total = useMemo(() => totalInsights(days.map((item) => item.insight)), [days]);
  const share = (minutes: number) => (total.workedMinutes > 0 ? ` (${Math.round((minutes / total.workedMinutes) * 100)}%)` : "");
  const row = (label: string, value: string, key = label) => (
    <div key={key}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
  return (
    <section id={id} className="compare-insights" aria-label="Resumo da operação">
      <h4>Resumo de {sortedDays.length} {sortedDays.length === 1 ? "dia" : "dias"}</h4>
      {loading ? (
        <p className="compare-panel__state">Carregando…</p>
      ) : total.daysWithWorkday === 0 ? (
        <p className="compare-panel__state">Sem jornada reconhecida nos dias escolhidos.</p>
      ) : (
        <>
          <dl>
            {row("Jornada", hm(total.workedMinutes))}
            {row("Deslocando", `${hm(total.movingMinutes)}${share(total.movingMinutes)}`)}
            {row("Em postos", total.fuelStops ? `${total.fuelStops} ${total.fuelStops === 1 ? "parada" : "paradas"} · ${hm(total.fuelMinutes)}` : "nenhuma parada")}
            {row("Em serviço (campo)", `${hm(total.fieldMinutes)}${share(total.fieldMinutes)}`)}
            {total.lunchMinutes > 0 ? row("Almoço", hm(total.lunchMinutes)) : null}
            {total.supportMinutes > 0 ? row("Ponto de apoio", hm(total.supportMinutes)) : null}
            {total.baseMinutes > 0 ? row("Na base", hm(total.baseMinutes)) : null}
            {total.hotelMinutes > 0 ? row("No hotel", hm(total.hotelMinutes)) : null}
            {row("Rodou", km(total.km))}
          </dl>
          <p className={`compare-insights__extra ${total.overtimeMinutes > 0 ? "has-extra" : ""}`}>
            <span>Horas extras (estimativa)</span>
            <strong>{total.overtimeMinutes > 0 ? `${hm(total.overtimeMinutes)} em ${total.overtimeDays} ${total.overtimeDays === 1 ? "dia" : "dias"}` : "nenhuma"}</strong>
          </p>
          <table>
            <thead>
              <tr>
                <th scope="col">Dia</th>
                <th scope="col">Jornada</th>
                <th scope="col">Desloc.</th>
                <th scope="col">Postos</th>
                <th scope="col">Extra</th>
              </tr>
            </thead>
            <tbody>
              {sortedDays.map((day) => {
                const insight = days.find((item) => item.day === day)?.insight;
                const label = weekdayLabel.format(new Date(`${day}T12:00:00-03:00`));
                if (!insight || insight.workedMinutes === null) {
                  return (
                    <tr key={day} className="is-empty">
                      <th scope="row">{label}</th>
                      <td colSpan={4}>sem dados</td>
                    </tr>
                  );
                }
                const extra = insight.inProgress ? "em andamento" : insight.overtimeMinutes ? hm(insight.overtimeMinutes) : "—";
                return (
                  <tr key={day}>
                    <th scope="row">{label}</th>
                    <td>{hm(insight.workedMinutes)}</td>
                    <td>{hm(insight.movingMinutes)}</td>
                    <td>{insight.fuelStops ? `${insight.fuelStops} · ${hm(insight.fuelMinutes)}` : "—"}</td>
                    <td className={insight.overtimeMinutes ? "has-extra" : ""}>{extra}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="compare-insights__note">
            Estimativa pelo GPS do veículo, não pelo ponto das pessoas. Carga: seg a qui 8h30 e sexta 8h; sábado, domingo e feriado tudo é extra; até {OVERTIME_TOLERANCE_MIN} min por dia não conta.
          </p>
        </>
      )}
    </section>
  );
}

export function ComparePanel({ selection, loading, days, pairs, missing, hidden, onToggleDay, onClose, onChange, formatDay }: PanelProps) {
  const sortedDays = [...selection.days].sort();
  const [infoOpen, setInfoOpen] = useState(false);
  const infoId = useId();
  useEffect(() => {
    if (!infoOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setInfoOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [infoOpen]);
  const [threshold, setThreshold] = useState(SHUTTLE_DEFAULT_KM);
  const flagged = pairs.filter((pair) => pair.verdict === "repeated" && pair.consecutive && pair.shuttleKm !== null && pair.shuttleKm >= threshold && (pair.slept === "base" || pair.slept === "other"));
  const shuttleTotal = flagged.reduce((sum, pair) => sum + (pair.shuttleKm ?? 0), 0);

  return (
    <aside className="compare-panel" aria-label="Comparação de dias">
      <header>
        <div>
          <h3>
            {selection.plate}
            <button
              type="button"
              className={`compare-info ${infoOpen ? "is-on" : ""}`}
              onClick={() => setInfoOpen((open) => !open)}
              aria-expanded={infoOpen}
              aria-controls={infoId}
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
      {infoOpen ? <InsightsCard id={infoId} sortedDays={sortedDays} days={days} loading={loading} /> : null}
      {loading ? <p className="compare-panel__state">Carregando {sortedDays.length} dias…</p> : null}
      {!loading && flagged.length > 0 ? (
        <p className="compare-panel__summary">
          Em {flagged.length} de {pairs.length} trocas de dia a equipe repetiu a região e andou cerca de {km(shuttleTotal)} indo e voltando de onde dormiu.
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
                    {pair.verdict === "repeated" ? "Repetiu a região" : pair.verdict === "changed" ? "Mudou de região" : "Sem dados"}
                    <small>{shortDay(pair.from)} → {shortDay(pair.to)}</small>
                  </strong>
                  <PairNote pair={pair} threshold={threshold} />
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
      <div className="compare-threshold" role="group" aria-label="Deslocamento para alertar">
        <span>Alertar a partir de</span>
        {SHUTTLE_OPTIONS.map((value) => (
          <button key={value} type="button" className={value === threshold ? "is-on" : ""} aria-pressed={value === threshold} onClick={() => setThreshold(value)}>
            {value} km
          </button>
        ))}
      </div>
      <footer>
        <button type="button" onClick={onChange}>Trocar equipe ou dias</button>
      </footer>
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
