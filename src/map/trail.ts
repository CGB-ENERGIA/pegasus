import type { TrailPoint, Vehicle } from "../types";
import type { Theme } from "../theme/theme";
import { distanceMeters } from "./fuel";
import { plausibleMeters } from "./travel";

/** O rastro de luz dos veículos em movimento: por onde passaram de fato nos últimos minutos. */

export const TRAIL_MINUTES = 30;
const TRAIL_MS = TRAIL_MINUTES * 60_000;
/** Sem sinal por mais que isto, não se sabe por onde ele foi: o rastro recomeça. */
const MAX_GAP_MS = 5 * 60_000;
/** Menos que isto é o GPS oscilando. */
const MIN_STEP_M = 25;

type Position = Pick<Vehicle, "latitude" | "longitude" | "lastUpdate">;

export function extendTrail(trail: readonly TrailPoint[], vehicle: Position, now: number): TrailPoint[] {
  const recent = trail.filter(([, , at]) => now - at <= TRAIL_MS);
  const next: TrailPoint = [vehicle.longitude, vehicle.latitude, vehicle.lastUpdate];
  const last = trail[trail.length - 1];
  if (!last) return [next];
  if (vehicle.lastUpdate <= last[2]) return recent.length ? recent : [last];
  const from = { longitude: last[0], latitude: last[1], timestamp: last[2] };
  const to = { ...vehicle, timestamp: vehicle.lastUpdate };
  if (distanceMeters(from.latitude, from.longitude, to.latitude, to.longitude) < MIN_STEP_M)
    // Continua no mesmo lugar: só a hora anda, para uma parada curta não contar como buraco.
    return [...recent.filter((point) => point !== last), [last[0], last[1], vehicle.lastUpdate]];
  if (to.timestamp - from.timestamp > MAX_GAP_MS || plausibleMeters(from, to) === 0) return [next];
  return [...recent, next];
}

/** Os veículos do painel novo com o rastro que já tinham no anterior. */
export function withTrails(previous: readonly Vehicle[] | null, vehicles: readonly Vehicle[], now: number): Vehicle[] {
  const before = new Map(previous?.map((vehicle) => [vehicle.id, vehicle.trail ?? []]));
  return vehicles.map((vehicle) => ({ ...vehicle, trail: extendTrail(before.get(vehicle.id) ?? [], vehicle, now) }));
}

export function trailFeatures(vehicles: ReadonlyArray<Pick<Vehicle, "status" | "latitude" | "longitude" | "trail">>) {
  return vehicles.flatMap(({ status, latitude, longitude, trail }) => {
    if (status !== "moving" || !trail || trail.length < 2) return [];
    const path = trail.map(([x, y]): [number, number] => [x, y]);
    const [x, y] = path[path.length - 1];
    if (x !== longitude || y !== latitude) path.push([longitude, latitude]);
    return [{ type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: path } }];
  });
}

/** Ciano é "em movimento" em todo o painel; a ponta clareia perto do veículo. */
const LIGHT: Record<Theme, { tail: string; head: string; spark: string }> = {
  dark: { tail: "97, 195, 208", head: "190, 240, 247", spark: "255, 255, 255" },
  light: { tail: "21, 147, 168", head: "10, 112, 132", spark: "97, 214, 232" }
};
const SPARK = 0.09;

/** Cor ao longo do rastro. `phase` é onde está o pulso de luz (0 no começo, 1 no veículo); fora disso, sem pulso. */
export function trailGradient(tone: Theme, phase = -1): unknown[] {
  const { tail, head, spark } = LIGHT[tone];
  const base = (at: number) => `rgba(${at > 0.8 ? head : tail}, ${at === 0 ? 0 : Number((0.08 + 0.87 * at ** 1.6).toFixed(3))})`;
  const stops = new Map<number, string>([0, 0.25, 0.5, 0.8, 1].map((at) => [at, base(at)]));
  if (phase > SPARK && phase < 1) {
    for (const at of [...stops.keys()]) if (at > 0 && at < 1 && Math.abs(at - phase) <= SPARK) stops.delete(at);
    const before = Number((phase - SPARK).toFixed(3));
    const after = Number((phase + SPARK).toFixed(3));
    if (before > 0) stops.set(before, base(before));
    stops.set(Number(phase.toFixed(3)), `rgba(${spark}, 1)`);
    if (after < 1) stops.set(after, base(after));
  }
  return ["interpolate", ["linear"], ["line-progress"], ...[...stops].sort(([a], [b]) => a - b).flat()];
}

/** O pulso percorre o rastro em `runMs` e descansa até o próximo. */
export const TRAIL_PULSE = { stepMs: 60, runMs: 1300, everyMs: 3900 } as const;
