import type { StopPoint } from "../types";
import { distanceMeters } from "./fuel";

/** Bases da CGB. Os pontos foram conferidos com o local onde os carros de cada base param. */
export interface Base {
  code: string;
  name: string;
  latitude: number;
  longitude: number;
}

export const BASES: Base[] = [
  { code: "BCB", name: "Bacabal", latitude: -4.22169, longitude: -44.77613 },
  { code: "STI", name: "Santa Inês", latitude: -3.6818, longitude: -45.39644 },
  { code: "ITM", name: "Itapecuru Mirim", latitude: -3.40284, longitude: -44.358 },
  { code: "BDC", name: "Barra do Corda", latitude: -5.52693, longitude: -45.23293 },
  { code: "PDS", name: "Pedreiras", latitude: -4.57552, longitude: -44.60502 },
  { code: "PDT", name: "Presidente Dutra", latitude: -5.31092, longitude: -44.4867 }
];

/** Até essa distância do ponto, a parada foi na base. */
export const BASE_RADIUS_M = 300;

export function nearestBase(latitude: number, longitude: number): Base | null {
  let best: { base: Base; meters: number } | null = null;
  for (const base of BASES) {
    const meters = distanceMeters(base.latitude, base.longitude, latitude, longitude);
    if (meters <= BASE_RADIUS_M && (!best || meters < best.meters)) best = { base, meters };
  }
  return best?.base ?? null;
}

/**
 * Marca as paradas feitas numa base. `homeBase` é a base do veículo na frota (ex.: "STI"),
 * para sinalizar quando ele para na base de outra cidade. Rode depois de posto e hotel:
 * a base vale mais do que um posto ou hotel vizinho, mas não do que um abastecimento no cartão.
 */
export function annotateStopsWithBases(stops: StopPoint[], homeBase: string | undefined): StopPoint[] {
  const home = BASES.find((base) => base.code === (homeBase ?? "").trim().toUpperCase()) ?? null;
  return stops.map((stop) => {
    if (stop.kind !== "stop" || stop.anchor || stop.durationMinutes <= 0 || stop.fuelRefillId) return stop;
    const base = nearestBase(stop.latitude, stop.longitude);
    if (!base) return stop;
    return {
      ...stop,
      isFuelStop: false,
      fuelStationName: null,
      isHotelStop: false,
      hotelName: null,
      baseName: `Base ${base.name}${home && home.code !== base.code ? " (outra base)" : ""}`
    };
  });
}
