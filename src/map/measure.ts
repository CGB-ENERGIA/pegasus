import { distanceMeters } from "./fuel";

/** Régua do mapa: distâncias em linha reta entre os alfinetes colocados. */
export type DistanceUnit = "m" | "km";

type Point = { latitude: number; longitude: number };

export function letterOf(index: number): string {
  const letter = String.fromCharCode(65 + (index % 26));
  return index < 26 ? letter : letterOf(Math.floor(index / 26) - 1) + letter;
}

export function measure(points: Point[]) {
  const segments = points.slice(1).map((point, index) => ({
    from: letterOf(index),
    to: letterOf(index + 1),
    meters: distanceMeters(points[index].latitude, points[index].longitude, point.latitude, point.longitude)
  }));
  return { segments, totalMeters: segments.reduce((sum, segment) => sum + segment.meters, 0) };
}

export function formatDistance(meters: number, unit: DistanceUnit): string {
  if (unit === "m") return `${Math.round(meters).toLocaleString("pt-BR")} m`;
  const km = meters / 1000;
  const digits = km < 10 ? 2 : 1;
  return `${km.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits })} km`;
}
