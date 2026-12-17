import type { DashboardData, OperationAlert, PlannedWork, Vehicle } from "../src/types";
import { annotateStopsWithBases } from "../src/map/bases";
import { vehicleMoved } from "../src/map/movement";
import { annotateStopsWithPlan } from "../src/map/plan-stops";
import { markWorkday } from "../src/map/workday";

type WorksOf = (vehicleId: string) => PlannedWork[] | null;

const MIN = 60_000;
const HOUR = 60 * MIN;
const ALERT_FROM_MIN = 30;
const CRITICAL_FROM_MIN = 180;
const MAX_STOP_ALERTS = 80;
const MAX_ALERTS = 120;

/** Paradas prolongadas de um dia do histórico: só dentro da jornada, sem o almoço e fora da obra programada. */
export function historyStopAlerts(vehicles: Vehicle[], day: string, now: number, worksOf: WorksOf = () => null): OperationAlert[] {
  return vehicles
    .filter((vehicle) => vehicleMoved(vehicle))
    .flatMap((vehicle) =>
      annotateStopsWithPlan(
        markWorkday(annotateStopsWithBases(vehicle.stops ?? [], vehicle.team?.base), { day, now, moved: true, route: vehicle.route }).stops,
        worksOf(vehicle.id)
      )
        .filter((stop) => stop.kind === "stop" && !stop.anchor && !stop.rest && !stop.meal && !stop.support && !stop.plan?.inside && stop.durationMinutes >= ALERT_FROM_MIN)
        .map((stop): OperationAlert => {
          const minutes = stop.durationMinutes;
          return {
            id: `stop-${vehicle.id}-${stop.timestamp}`,
            vehicleId: vehicle.id,
            severity: minutes >= CRITICAL_FROM_MIN ? "critical" : "warning",
            title: stop.plan ? "Parada fora da programação" : "Parada prolongada",
            detail: `${minutes >= 60 ? `${(minutes / 60).toFixed(1)} h` : `${Math.round(minutes)} min`} parado · ${vehicle.plate}`,
            occurredAt: stop.timestamp + minutes * MIN,
            action: "Ver no mapa"
          };
        })
    )
    .sort((a, b) => b.occurredAt - a.occurredAt);
}

/**
 * Ao vivo não há as paradas do dia, só há quanto tempo o carro está parado. Alerta no expediente
 * (07h às 18h, Brasília), para parada que começou hoje de manhã em diante e não parece almoço.
 */
export function liveStopAlertable(now: number, stoppedMinutes: number): boolean {
  if (stoppedMinutes < ALERT_FROM_MIN) return false;
  const day = new Date(now - 3 * HOUR).toISOString().slice(0, 10);
  const dayStart = Date.parse(`${day}T00:00:00-03:00`);
  const sinceMidnight = now - dayStart;
  if (sinceMidnight < 7 * HOUR || sinceMidnight >= 18 * HOUR) return false;
  const startedAt = sinceMidnight - stoppedMinutes * MIN;
  if (startedAt < 6 * HOUR) return false;
  const looksLikeLunch = startedAt >= 10.5 * HOUR && startedAt <= 14 * HOUR && stoppedMinutes <= 150;
  return !looksLikeLunch;
}

/** Alertas do painel refeitos com a programação do dia: fora da obra primeiro na disputa pelas vagas. */
export function alertsWithPlan(dashboard: DashboardData, day: string, now: number, worksOf: WorksOf): OperationAlert[] {
  if (dashboard.source === "trackceo") {
    const vehicles = new Map(dashboard.vehicles.map((vehicle) => [vehicle.id, vehicle]));
    return dashboard.alerts.flatMap((alert) => {
      const vehicle = vehicles.get(alert.vehicleId);
      if (!vehicle || alert.title !== "Parada acima do limite") return [alert];
      const [probe] = annotateStopsWithPlan(
        [{ index: 0, kind: "stop", latitude: vehicle.latitude, longitude: vehicle.longitude, timestamp: now, durationMinutes: vehicle.stoppedMinutes, label: "", title: "" }],
        worksOf(vehicle.id)
      );
      if (!probe.plan) return [alert];
      return probe.plan.inside ? [] : [{ ...alert, title: "Parada fora da programação" }];
    });
  }

  const stops = historyStopAlerts(dashboard.vehicles, day, now, worksOf);
  const outside = stops.filter((alert) => alert.title === "Parada fora da programação");
  const others = stops.filter((alert) => alert.title !== "Parada fora da programação");
  const kept = [...outside, ...others].slice(0, MAX_STOP_ALERTS);
  const rest = dashboard.alerts.filter((alert) => !alert.id.startsWith("stop-"));
  return [...rest, ...kept].sort((a, b) => b.occurredAt - a.occurredAt).slice(0, MAX_ALERTS);
}
