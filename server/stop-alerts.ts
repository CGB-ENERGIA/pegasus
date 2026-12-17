import type { OperationAlert, Vehicle } from "../src/types";
import { vehicleMoved } from "../src/map/movement";
import { markWorkday } from "../src/map/workday";

const MIN = 60_000;
const HOUR = 60 * MIN;
const ALERT_FROM_MIN = 30;
const CRITICAL_FROM_MIN = 180;

/** Paradas prolongadas de um dia do histórico: só dentro da jornada, sem o almoço. */
export function historyStopAlerts(vehicles: Vehicle[], day: string, now: number): OperationAlert[] {
  return vehicles
    .filter((vehicle) => vehicleMoved(vehicle))
    .flatMap((vehicle) =>
      markWorkday(vehicle.stops ?? [], { day, now, moved: true, route: vehicle.route }).stops
        .filter((stop) => stop.kind === "stop" && !stop.anchor && !stop.rest && !stop.meal && stop.durationMinutes >= ALERT_FROM_MIN)
        .map((stop): OperationAlert => {
          const minutes = stop.durationMinutes;
          return {
            id: `stop-${vehicle.id}-${stop.timestamp}`,
            vehicleId: vehicle.id,
            severity: minutes >= CRITICAL_FROM_MIN ? "critical" : "warning",
            title: "Parada prolongada",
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
