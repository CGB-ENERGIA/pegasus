import { useMemo, useState } from "react";
import { formatDayLabel } from "../../format";
import type { AnalysisViewId } from "../../map/analysis-views";
import { fieldOnly, teamsFor, type InboxTeam, type SeenAlert } from "../../map/alert-inbox";
import type { StopInsights } from "../../map/insights";
import { ALL_TEAMS, TEAM_SCOPE_KEY, baseLabel, buildTeamNodes, inScope, readTeamScope, scopeInsights, scopeVehicles, toggleTeam, type TeamScope } from "../../map/team-scope";
import { describeSelection } from "../../map/group-selection";
import { plateKey } from "../../map/checklist";
import type { Vehicle } from "../../types";
import { Segmented } from "../controls";
import { GateLoader } from "../GateLoader";
import { AlertsAnalysis } from "./AlertsAnalysis";
import { AlertsInbox } from "./AlertsInbox";
import { TeamFilter } from "./TeamFilter";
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
  /** De toda a frota; o recorte é feito aqui. */
  inbox: InboxTeam[];
  /** false = só as equipes operacionais. */
  wholeFleet: boolean;
  onWholeFleet: (whole: boolean) => void;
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
export default function AlertsPage({ view, onView, period, inbox, wholeFleet, onWholeFleet, seen, onSeen, now, insights, waiting, error, onRetry, loading, failed, onRetryPeriod, placesReady, vehicles, onMap, onTrace }: Props) {
  const analysis = view !== "todos";
  const live = period.day === null;
  const newest = [...period.days].reverse();

  // O mesmo recorte de equipes vale para as duas abas, e fica lembrado.
  const [scope, setScope] = useState<TeamScope>(() => readTeamScope(window.localStorage));
  const choose = (next: TeamScope) => {
    setScope(next);
    try {
      localStorage.setItem(TEAM_SCOPE_KEY, JSON.stringify(next));
    } catch {
      // Sem armazenamento: a escolha só não fica lembrada.
    }
  };
  const fleet = useMemo(() => scopeVehicles(vehicles, [...insights.menosProdutivas, ...insights.perVehicle].map((row) => row.plate)), [insights, vehicles]);
  const nodes = useMemo(() => buildTeamNodes(scope.base ? fleet.filter((vehicle) => inScope(vehicle, { groups: [], base: scope.base })) : fleet), [fleet, scope.base]);
  const bases = useMemo(() => [...new Set(fleet.map((vehicle) => (vehicle.team?.base ?? "").trim().toUpperCase()))].filter(Boolean).sort((a, b) => baseLabel(a).localeCompare(baseLabel(b), "pt-BR")), [fleet]);
  const filtered = scope.groups.length > 0 || scope.base !== null;
  const chosen = useMemo(() => fleet.filter((vehicle) => inScope(vehicle, scope)), [fleet, scope]);
  const kept = useMemo(() => new Set(chosen.map((vehicle) => plateKey(vehicle.plate))), [chosen]);
  // Quem marca um grupo quer ver aquele grupo inteiro, mesmo que seja da administração.
  const byGroup = scope.groups.length > 0;
  const everyone = useMemo(() => (filtered ? inbox.filter((team) => kept.has(plateKey(team.vehicle.plate))) : inbox), [filtered, inbox, kept]);
  const scopedInbox = useMemo(() => (byGroup || wholeFleet ? everyone : fieldOnly(everyone)), [byGroup, everyone, wholeFleet]);
  const leftOut = teamsFor(everyone, null).length - teamsFor(scopedInbox, null).length;
  const scopedInsights = useMemo(() => (filtered ? scopeInsights(insights, (plate) => kept.has(plate)) : insights), [filtered, insights, kept]);
  const scopeText = [scope.groups.length ? describeSelection(scope.groups) : "", scope.base ? `base ${baseLabel(scope.base)}` : ""].filter(Boolean).join(", ");
  return (
    <section className="alerts-page alerts" aria-label="Alertas da operação">
      <header className="alerts-top">
        <h2>Alertas</h2>
        <Segmented label="Aba" value={analysis ? "analise" : "alertas"} onChange={(value) => onView(value === "alertas" ? "todos" : "resumo")} options={[{ value: "alertas", label: "Alertas do dia" }, { value: "analise", label: "Análise" }]} />
        <div className="alerts-period">
          <TeamFilter nodes={nodes} groups={scope.groups} shown={chosen.length} total={fleet.length} onToggle={(key) => choose({ ...scope, groups: toggleTeam(scope.groups, key, fleet) })} onClear={() => choose({ ...scope, groups: [] })} />
          <label className={`alerts-select${scope.base ? " is-filtered" : ""}`}>
            <span className="sr-only">Base</span>
            <select value={scope.base ?? ""} onChange={(event) => choose({ ...scope, base: event.target.value || null })}>
              <option value="">Todas as bases</option>
              {bases.map((code) => <option key={code} value={code}>{baseLabel(code)}</option>)}
              {scope.base && !bases.includes(scope.base) ? <option value={scope.base}>{baseLabel(scope.base)}</option> : null}
            </select>
          </label>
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
        <AlertsAnalysis insights={scopedInsights} scopeText={scopeText} onClearScope={() => choose(ALL_TEAMS)} view={view} onView={onView} live={live && period.scope === "day"} lastDay={newest[0] ?? null} onDay={period.onDay} loading={loading} failed={failed} onRetry={onRetryPeriod} placesReady={placesReady} vehicles={vehicles} onMap={onMap} onTrace={onTrace} />
      ) : (
        <AlertsInbox inbox={scopedInbox} leftOut={leftOut} wholeFleet={byGroup ? null : wholeFleet} onWholeFleet={onWholeFleet} scopeText={scopeText} onClearScope={() => choose(ALL_TEAMS)} seen={seen} onSeen={onSeen} live={live} dayLabel={period.day ? `${period.day.slice(8, 10)}/${period.day.slice(5, 7)}` : ""} now={now} onMap={onMap} />
      )}
    </section>
  );
}
