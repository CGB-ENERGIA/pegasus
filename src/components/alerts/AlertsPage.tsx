import { formatDayLabel } from "../../format";
import type { AnalysisViewId } from "../../map/analysis-views";
import type { InboxTeam, SeenAlert } from "../../map/alert-inbox";
import type { StopInsights } from "../../map/insights";
import type { Vehicle } from "../../types";
import { Segmented } from "../controls";
import { GateLoader } from "../GateLoader";
import { AlertsAnalysis } from "./AlertsAnalysis";
import { AlertsInbox } from "./AlertsInbox";
import "./alerts.css";

export type AnalysisScope = "day" | "range" | "month";
const SCOPES: Array<{ value: AnalysisScope; label: string }> = [
  { value: "day", label: "Dia" },
  { value: "range", label: "Período" },
  { value: "month", label: "Mês" }
];

/** O recorte de tempo: o dia vale para as duas abas; período e mês, só para a análise. */
export interface AlertsPeriod {
  days: string[];
  months: Array<{ id: string; label: string; dayCount: number }>;
  /** null = hoje, ao vivo. */
  day: string | null;
  liveAvailable: boolean;
  onDay: (day: string | null) => void;
  scope: AnalysisScope;
  onScope: (scope: AnalysisScope) => void;
  from: string | null;
  to: string | null;
  onRange: (from: string | null, to: string | null) => void;
  month: string | null;
  onMonth: (month: string | null) => void;
}

interface Props {
  /** "todos" é a lista de alertas; o resto, a análise. */
  view: "todos" | "resumo" | AnalysisViewId;
  onView: (view: "todos" | "resumo" | AnalysisViewId) => void;
  period: AlertsPeriod;
  inbox: InboxTeam[];
  seen: SeenAlert[];
  onSeen: (seen: SeenAlert[]) => void;
  now: number;
  insights: StopInsights;
  /** O dia pedido ainda não chegou: nada do que está na memória é dele. */
  waiting: boolean;
  /** Falha ao buscar o dia; o que já estava na tela continua valendo. */
  error: string | null;
  onRetry: () => void;
  loading: boolean;
  /** A soma do período falhou. */
  failed: boolean;
  onRetryPeriod: () => void;
  placesReady: boolean;
  vehicles: Vehicle[];
  onMap: (vehicleId: string) => void;
  onTrace: (vehicleId: string, plate: string, day: string) => void;
}

/** Dois trabalhos, duas abas: resolver os alertas do dia e entender para onde foram o tempo e o combustível. */
export default function AlertsPage({ view, onView, period, inbox, seen, onSeen, now, insights, waiting, error, onRetry, loading, failed, onRetryPeriod, placesReady, vehicles, onMap, onTrace }: Props) {
  const analysis = view !== "todos";
  const live = period.day === null;
  const newest = [...period.days].reverse();
  return (
    <section className="alerts-page alerts" aria-label="Alertas da operação">
      <header className="alerts-top">
        <h2>Alertas</h2>
        <Segmented label="Aba" value={analysis ? "analise" : "alertas"} onChange={(value) => onView(value === "alertas" ? "todos" : "resumo")} options={[{ value: "alertas", label: "Alertas do dia" }, { value: "analise", label: "Análise" }]} />
        <div className="alerts-period">
          {analysis ? <Segmented label="Recorte da análise" value={period.scope} onChange={period.onScope} options={SCOPES} /> : null}
          {!analysis || period.scope === "day" ? (
            <label className="alerts-select">
              <span className="sr-only">Dia</span>
              <select value={period.day ?? ""} onChange={(event) => period.onDay(event.target.value || null)}>
                {period.liveAvailable || live ? <option value="">Hoje, ao vivo</option> : null}
                {newest.map((day) => <option key={day} value={day}>{formatDayLabel(day)}</option>)}
              </select>
            </label>
          ) : period.scope === "month" ? (
            <label className="alerts-select">
              <span className="sr-only">Mês</span>
              <select value={period.month ?? ""} onChange={(event) => period.onMonth(event.target.value || null)}>
                {period.months.map((month) => <option key={month.id} value={month.id}>{month.label}, {month.dayCount} dias</option>)}
              </select>
            </label>
          ) : (
            <div className="alerts-range">
              <label className="alerts-select">
                <span>De</span>
                <select value={period.from ?? ""} onChange={(event) => period.onRange(event.target.value, period.to && event.target.value > period.to ? event.target.value : period.to)}>
                  {period.days.map((day) => <option key={day} value={day}>{formatDayLabel(day)}</option>)}
                </select>
              </label>
              <label className="alerts-select">
                <span>até</span>
                <select value={period.to ?? ""} onChange={(event) => period.onRange(period.from && event.target.value < period.from ? event.target.value : period.from, event.target.value)}>
                  {period.days.map((day) => <option key={day} value={day}>{formatDayLabel(day)}</option>)}
                </select>
              </label>
            </div>
          )}
        </div>
      </header>
      {error ? (
        <p className="alerts-error" role="alert">
          {vehicles.length ? "Não foi possível atualizar. Os dados abaixo são da última leitura." : "Não foi possível carregar os alertas."} <button type="button" onClick={onRetry}>Tentar de novo</button>
        </p>
      ) : null}
      {error && !vehicles.length ? null : waiting && (!analysis || period.scope === "day") ? (
        <GateLoader label={period.day ? `Abrindo ${formatDayLabel(period.day)}` : "Buscando a operação ao vivo"} />
      ) : analysis ? (
        <AlertsAnalysis insights={insights} view={view} onView={onView} live={live && period.scope === "day"} lastDay={newest[0] ?? null} onDay={period.onDay} loading={loading} failed={failed} onRetry={onRetryPeriod} placesReady={placesReady} vehicles={vehicles} onMap={onMap} onTrace={onTrace} />
      ) : (
        <AlertsInbox inbox={inbox} seen={seen} onSeen={onSeen} live={live} dayLabel={period.day ? `${period.day.slice(8, 10)}/${period.day.slice(5, 7)}` : ""} now={now} onMap={onMap} />
      )}
    </section>
  );
}
