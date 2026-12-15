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

/** Casa abastecimentos do cartão com paradas GPS por horário. */
export function annotateStopsWithRefills(
  stops: StopPoint[],
  refills: FuelRefill[],
  options?: { preferOverPoi?: boolean }
): StopPoint[] {
  if (!refills.length) return stops;
  const preferOverPoi = options?.preferOverPoi ?? true;
  const available = [...refills].sort((a, b) => a.timestamp - b.timestamp);
  const used = new Set<string>();

  return stops.map((stop) => {
    if (stop.kind !== "stop" || stop.anchor || stop.durationMinutes <= 0) return stop;

    const windowStart = stop.timestamp - MATCH_PAD_MS;
    const windowEnd =
      stop.timestamp + Math.max(stop.durationMinutes, 1) * 60_000 + MATCH_PAD_MS;

    let best: { refill: FuelRefill; distance: number } | null = null;
    for (const refill of available) {
      if (used.has(refill.id)) continue;
      if (refill.timestamp < windowStart || refill.timestamp > windowEnd) continue;
      const distance = Math.abs(refill.timestamp - stop.timestamp);
      if (!best || distance < best.distance) best = { refill, distance };
    }

    if (!best) return stop;
    if (stop.isFuelStop && !preferOverPoi) return stop;

    used.add(best.refill.id);
    const litersLabel = best.refill.liters > 0 ? ` · ${formatLiters(best.refill.liters)}` : "";
    return {
      ...stop,
      isFuelStop: true,
      fuelStationName: best.refill.stationName,
      fuelLiters: best.refill.liters,
      fuelType: best.refill.fuelType,
      fuelRefillId: best.refill.id,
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

  for (const refill of refills) {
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
