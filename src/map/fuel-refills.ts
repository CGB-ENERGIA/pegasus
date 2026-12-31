import type { FuelRefill, StopPoint } from "../types";

/** Janela para casar cartão de combustível com parada GPS. */
const MATCH_PAD_MS = 45 * 60_000;

function formatLiters(liters: number) {
  return `${liters.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L`;
}

function formatDuration(minutes: number) {
  return minutes >= 60 ? `${(minutes / 60).toFixed(1)} h` : `${minutes} min`;
}

export function normalizePlate(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Arla 32 é aditivo do escapamento, não combustível: conta no gasto, mas não nos litros do rendimento. */
const isArla = (refill: FuelRefill) => /\barla\b/i.test(refill.fuelType ?? "");
export const fuelLiters = (refill: FuelRefill) => (isArla(refill) ? 0 : refill.liters || 0);

/** Um abastecimento como a equipe o fez: o cartão pode ter passado mais de uma vez no mesmo posto. */
export interface Fueling {
  ids: string[];
  plate: string;
  /** A primeira passada do cartão. */
  timestamp: number;
  stationName: string;
  fuelType: string;
  /** Só combustível. */
  liters: number;
  arlaLiters: number;
  /** O carro estava no posto em alguma das passadas do cartão. */
  atStation?: boolean;
}

/** Diesel e Arla, ou dois tanques, passam no cartão com poucos minutos de diferença. */
const SAME_FUELING_MS = 30 * 60_000;

export function fuelings(refills: readonly FuelRefill[]): Fueling[] {
  const found: Array<Fueling & { last: number; station: string }> = [];
  for (const refill of [...refills].sort((a, b) => a.timestamp - b.timestamp)) {
    const station = refill.stationCode ?? refill.stationName;
    let own = found.find((item) => item.plate === refill.plate && item.station === station && refill.timestamp - item.last <= SAME_FUELING_MS);
    if (!own) found.push((own = { ids: [], plate: refill.plate, timestamp: refill.timestamp, stationName: refill.stationName, fuelType: refill.fuelType, liters: 0, arlaLiters: 0, last: 0, station }));
    if (!isArla(refill) && own.liters === 0) own.fuelType = refill.fuelType;
    own.ids.push(refill.id);
    own.liters += fuelLiters(refill);
    if (isArla(refill)) own.arlaLiters += refill.liters || 0;
    own.last = refill.timestamp;
    if (refill.atStation) own.atStation = true;
  }
  return found.map(({ last: _last, station: _station, ...fueling }) => fueling);
}

/** O posto, dizendo quando não entrou combustível nenhum. */
export const fuelingPlace = ({ stationName, liters }: Fueling) => `${stationName || "Abastecimento (cartão)"}${liters > 0 ? "" : " (só Arla)"}`;

/** "Abasteceu 130,8 L e 6,7 L de Arla"; null quando não houve cartão na parada. */
export function refillText({ fuelLiters: fuel, arlaLiters: arla }: Pick<StopPoint, "fuelLiters" | "arlaLiters">): string | null {
  if (fuel && fuel > 0) return `Abasteceu ${formatLiters(fuel)}${arla ? ` e ${formatLiters(arla)} de Arla` : ""}`;
  return arla ? `${formatLiters(arla)} de Arla` : null;
}

/** Casa abastecimentos do cartão com paradas GPS por horário. */
export function annotateStopsWithRefills(
  stops: StopPoint[],
  refills: FuelRefill[],
  options?: { preferOverPoi?: boolean }
): StopPoint[] {
  if (!refills.length) return stops;
  const preferOverPoi = options?.preferOverPoi ?? true;
  const available = fuelings(refills);
  const used = new Set<string>();

  return stops.map((stop) => {
    if (stop.kind !== "stop" || stop.anchor || stop.durationMinutes <= 0) return stop;

    const windowStart = stop.timestamp - MATCH_PAD_MS;
    const windowEnd =
      stop.timestamp + Math.max(stop.durationMinutes, 1) * 60_000 + MATCH_PAD_MS;

    let best: { refill: Fueling; distance: number } | null = null;
    for (const refill of available) {
      if (used.has(refill.ids[0])) continue;
      if (refill.timestamp < windowStart || refill.timestamp > windowEnd) continue;
      const distance = Math.abs(refill.timestamp - stop.timestamp);
      if (!best || distance < best.distance) best = { refill, distance };
    }

    if (!best) return stop;
    if (stop.isFuelStop && !preferOverPoi) return stop;

    used.add(best.refill.ids[0]);
    const { liters, arlaLiters, ids } = best.refill;
    const litersLabel = liters > 0 ? ` · ${formatLiters(liters)}` : arlaLiters > 0 ? ` · ${formatLiters(arlaLiters)} de Arla` : "";
    return {
      ...stop,
      isFuelStop: true,
      fuelStationName: best.refill.stationName,
      fuelLiters: liters,
      ...(arlaLiters > 0 ? { arlaLiters } : {}),
      fuelType: best.refill.fuelType,
      fuelRefillId: ids[0],
      fuelRefillIds: ids,
      isHotelStop: false,
      hotelName: null,
      title: `Abastecimento · ${formatDuration(stop.durationMinutes)}${litersLabel}`
    };
  });
}

/** Gera insights de posto a partir do cartão, mesmo sem parada GPS casada. */
export function refillInsightsByPlate(
  refills: FuelRefill[],
  vehicles: Array<{ id: string; plate: string; name: string }>
) {
  const vehicleByPlate = new Map(
    vehicles.map((vehicle) => [normalizePlate(vehicle.plate), vehicle] as const)
  );

  const grouped = new Map<
    string,
    {
      vehicleId: string;
      plate: string;
      name: string;
      placeName: string;
      durationMinutes: number;
      totalMinutes: number;
      stopCount: number;
      timestamp: number;
      liters: number;
    }
  >();

  for (const refill of fuelings(refills)) {
    const vehicle = vehicleByPlate.get(refill.plate);
    if (!vehicle) continue;
    const current = grouped.get(vehicle.id);
    if (!current) {
      grouped.set(vehicle.id, {
        vehicleId: vehicle.id,
        plate: vehicle.plate,
        name: vehicle.name,
        placeName: refill.stationName,
        durationMinutes: 0,
        totalMinutes: 0,
        stopCount: 1,
        timestamp: refill.timestamp,
        liters: refill.liters
      });
      continue;
    }
    current.stopCount += 1;
    current.liters += refill.liters;
    if (refill.timestamp > current.timestamp) {
      current.timestamp = refill.timestamp;
      current.placeName = refill.stationName;
    }
  }

  return [...grouped.values()].sort((a, b) => b.timestamp - a.timestamp);
}
