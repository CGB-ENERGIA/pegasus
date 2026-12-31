import { annotateStopsWithFuel } from "./fuel";
import { annotateStopsWithRefills, fuelingPlace, fuelings, fuelLiters, normalizePlate, type Fueling } from "./fuel-refills";
import { vehicleMoved } from "./movement";
import type { FuelRefill, FuelStation, StopPoint, Vehicle } from "../types";

export type AuditEvent = {
  day: string;
  placeName: string;
  arrivedAt: number;
  departedAt: number;
  durationMinutes: number;
  countedMinutes?: number;
  liters?: number;
  kind?: "stop" | "refill" | "moving-day" | "shift" | "odometer";
};

export type AuditRow = {
  vehicleId: string;
  plate: string;
  name: string;
  placeName: string;
  durationMinutes: number;
  totalMinutes: number;
  stopCount: number;
  timestamp: number;
  liters?: number;
  /** Fora de `liters`: não é combustível. */
  arlaLiters?: number;
  days?: number;
  metricLabel: string;
  sortValue: number;
  events: AuditEvent[];
};

export type FuelAudit = {
  semParada: AuditRow[];
  postoSemCartao: AuditRow[];
  consumo: AuditRow[];
  hodometro: AuditRow[];
  jornada: AuditRow[];
  unmatchedCount: number;
  stationOnlyCount: number;
  fleetKmPerLiter: number;
  /** Em quantos dias do recorte há abastecimento de alguém da frota. Nos outros não se sabe se o cartão foi usado. */
  cardDays: number;
  gpsUntil: number;
};

type DaySlice = {
  day: string;
  vehicles: Vehicle[];
  refills: FuelRefill[];
  stations: FuelStation[];
  /** Por veículo, os horários das paradas que já têm explicação: não são idas ao posto. */
  explained?: ReadonlyMap<string, ReadonlySet<number>>;
};

/**
 * Base, almoço, descanso, apoio, oficina e onde o carro dorme: havendo um posto ao lado, a parada não é uma ida a ele.
 * Rode com as paradas já marcadas pela jornada.
 */
export const explainedStops = (stops: readonly StopPoint[]): Set<number> =>
  new Set(stops.filter((stop) => stop.baseName || stop.meal || stop.rest || stop.support || stop.workshop || stop.bed || stop.isHotelStop).map((stop) => stop.timestamp));

// Criar um formatador custa muito mais que usar, e a conta de um mês passa por aqui dezenas de milhares de vezes.
const CLOCK = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const STAMP = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const DAY_STAMP = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
const CLOCK_PARTS = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const clock = (timestamp: number) => CLOCK.format(timestamp);
const stamp = (timestamp: number) => STAMP.format(timestamp);

function formatKm(value: number) {
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;
}

function formatLiters(value: number) {
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L`;
}

function emptyRow(vehicle: { id: string; plate: string; name: string }): AuditRow {
  return {
    vehicleId: vehicle.id,
    plate: vehicle.plate,
    name: vehicle.name,
    placeName: "",
    durationMinutes: 0,
    totalMinutes: 0,
    stopCount: 0,
    timestamp: 0,
    metricLabel: "",
    sortValue: 0,
    events: []
  };
}

const MATCH_PAD_MS = 45 * 60_000;

function addFueling(row: AuditRow, fueling: Fueling, day: string, reason: string) {
  const placeName = `${fuelingPlace(fueling)} · ${reason}`;
  row.stopCount += 1;
  row.liters = (row.liters ?? 0) + fueling.liters;
  row.arlaLiters = (row.arlaLiters ?? 0) + fueling.arlaLiters;
  row.timestamp = Math.max(row.timestamp, fueling.timestamp);
  row.placeName = placeName;
  row.events.push({
    day,
    placeName,
    arrivedAt: fueling.timestamp,
    departedAt: fueling.timestamp,
    durationMinutes: 0,
    liters: fueling.liters || fueling.arlaLiters,
    kind: "refill"
  });
}

function shiftOf(vehicle: Vehicle, day: string): AuditEvent | null {
  const route = [...(vehicle.route ?? [])]
    .filter((point) => Number.isFinite(point.timestamp))
    .sort((a, b) => a.timestamp - b.timestamp);
  const stops = (vehicle.stops ?? []).filter(
    (stop) => (stop.kind === "stop" && stop.durationMinutes > 0) || stop.kind === "end"
  );
  if (!vehicleMoved(vehicle)) return null;
  if (!route.length && !stops.length) return null;

  const firstMove = route.find((point) => point.speed >= 5) ?? route[0];
  const lastStop = [...stops].sort((a, b) => b.timestamp - a.timestamp)[0];
  const arrivedAt = firstMove?.timestamp ?? stops[0]?.timestamp ?? 0;
  const departedAt = lastStop?.timestamp ?? route[route.length - 1]?.timestamp ?? arrivedAt;
  const durationMinutes = Math.max(0, Math.round((departedAt - arrivedAt) / 60_000));

  return {
    day,
    placeName: `Saída ${clock(arrivedAt)} · chegada ${clock(departedAt)}`,
    arrivedAt,
    departedAt,
    durationMinutes,
    kind: "shift"
  };
}

export function buildFuelAudit(slices: DaySlice[]): FuelAudit {
  const vehicles = new Map<string, { id: string; plate: string; name: string }>();
  const unmatched = new Map<string, AuditRow>();
  const stationOnly = new Map<string, AuditRow>();
  const shifts = new Map<string, AuditRow>();
  const litersByVehicle = new Map<string, number>();
  const distanceByVehicle = new Map<string, number>();
  const spendByVehicle = new Map<string, number>();
  const odometers = new Map<string, Array<{ day: string; timestamp: number; odometer: number; station: string }>>();
  const gpsByVehicleDay = new Map<string, Map<string, number>>();
  let gpsUntil = 0;
  let cardDays = 0;

  for (const slice of slices) {
    // Nenhum abastecimento da frota inteira é falta de dado: esse dia não acusa posto sem cartão nem entra no consumo.
    const covered = slice.refills.length > 0;
    if (covered) cardDays += 1;
    const refillsByPlate = new Map<string, FuelRefill[]>();
    for (const refill of slice.refills) {
      const list = refillsByPlate.get(refill.plate) ?? [];
      list.push(refill);
      refillsByPlate.set(refill.plate, list);
    }

    const seenPlates = new Set<string>();
    for (const vehicle of slice.vehicles) {
      vehicles.set(vehicle.id, { id: vehicle.id, plate: vehicle.plate, name: vehicle.name });
      const plate = normalizePlate(vehicle.plate);
      seenPlates.add(plate);
      const plateRefills = refillsByPlate.get(plate) ?? [];
      const withCard = annotateStopsWithRefills(vehicle.stops ?? [], plateRefills);
      const withFuel = annotateStopsWithFuel(withCard, slice.stations);
      const matchedIds = new Set(
        withFuel.flatMap((stop) => stop.fuelRefillIds ?? [])
      );
      const route = [...(vehicle.route ?? [])].sort((a, b) => a.timestamp - b.timestamp);
      const hasRoute = route.length > 0;
      const moved = vehicleMoved(vehicle);
      const routeStart = route[0]?.timestamp ?? 0;
      const routeEnd = route[route.length - 1]?.timestamp ?? 0;
      if (routeEnd > gpsUntil) gpsUntil = routeEnd;

      if (covered) distanceByVehicle.set(vehicle.id, (distanceByVehicle.get(vehicle.id) ?? 0) + (vehicle.distanceTodayKm || 0));
      const dayDistances = gpsByVehicleDay.get(vehicle.id) ?? new Map<string, number>();
      dayDistances.set(slice.day, vehicle.distanceTodayKm || 0);
      gpsByVehicleDay.set(vehicle.id, dayDistances);

      for (const refill of plateRefills) {
        litersByVehicle.set(vehicle.id, (litersByVehicle.get(vehicle.id) ?? 0) + fuelLiters(refill));
        spendByVehicle.set(vehicle.id, (spendByVehicle.get(vehicle.id) ?? 0) + (refill.totalValue || 0));
        if (refill.odometer && refill.odometer > 0) {
          const readings = odometers.get(vehicle.id) ?? [];
          readings.push({
            day: slice.day,
            timestamp: refill.timestamp,
            odometer: refill.odometer,
            station: refill.stationName
          });
          odometers.set(vehicle.id, readings);
        }
      }

      for (const refill of fuelings(plateRefills)) {
        if (matchedIds.has(refill.ids[0])) continue;
        // Abasteceu rápido demais para virar parada, mas estava lá.
        if (refill.atStation) continue;

        const reason = !moved
          ? "equipe não trabalhou · sem movimentação no dia"
          : !hasRoute
          ? "sem percurso GPS no dia"
          : refill.timestamp > routeEnd + MATCH_PAD_MS
            ? `GPS encerrou às ${clock(routeEnd)}`
            : refill.timestamp < routeStart - MATCH_PAD_MS
              ? `GPS começou às ${clock(routeStart)}`
              : "sem parada no horário";
        const row = unmatched.get(vehicle.id) ?? emptyRow(vehicle);
        addFueling(row, refill, slice.day, reason);
        unmatched.set(vehicle.id, row);
      }

      for (const stop of withFuel) {
        if (!moved || !covered) continue;
        if (!stop.isFuelStop || stop.fuelRefillId || stop.durationMinutes <= 0 || slice.explained?.get(vehicle.id)?.has(stop.timestamp)) continue;
        const row = stationOnly.get(vehicle.id) ?? emptyRow(vehicle);
        row.stopCount += 1;
        row.totalMinutes += stop.durationMinutes;
        row.durationMinutes = Math.max(row.durationMinutes, stop.durationMinutes);
        row.timestamp = Math.max(row.timestamp, stop.timestamp);
        row.placeName = stop.fuelStationName || "Posto";
        const stay = Math.max(stop.stayMinutes ?? stop.durationMinutes, stop.durationMinutes);
        row.events.push({
          day: slice.day,
          placeName: stop.fuelStationName || "Posto",
          arrivedAt: stop.timestamp,
          departedAt: stop.timestamp + stay * 60_000,
          durationMinutes: stay,
          countedMinutes: stop.durationMinutes,
          kind: "stop"
        });
        stationOnly.set(vehicle.id, row);
      }

      const shift = shiftOf(vehicle, slice.day);
      if (
        shift &&
        (dayStamp(shift.arrivedAt) === slice.day || dayStamp(shift.departedAt) === slice.day)
      ) {
        const row = shifts.get(vehicle.id) ?? emptyRow(vehicle);
        row.events.push(shift);
        row.stopCount += 1;
        row.timestamp = Math.max(row.timestamp, shift.arrivedAt);
        shifts.set(vehicle.id, row);
      }
    }

    for (const refill of fuelings(slice.refills)) {
      if (seenPlates.has(refill.plate)) continue;
      const vehicle = { id: refill.plate, plate: refill.plate, name: refill.plate };
      vehicles.set(vehicle.id, vehicle);
      litersByVehicle.set(vehicle.id, (litersByVehicle.get(vehicle.id) ?? 0) + (refill.liters || 0));
      const row = unmatched.get(vehicle.id) ?? emptyRow(vehicle);
      addFueling(row, refill, slice.day, "sem veículo no percurso do dia");
      unmatched.set(vehicle.id, row);
    }
  }

  const semParada = [...unmatched.values()]
    .map((row) => ({
      ...row,
      metricLabel: row.liters ? formatLiters(row.liters) : `${formatLiters(row.arlaLiters ?? 0)} de Arla`,
      sortValue: row.liters ?? 0,
      days: new Set(row.events.map((event) => event.day)).size
    }))
    .sort((a, b) => b.sortValue - a.sortValue || b.stopCount - a.stopCount);

  const postoSemCartao = [...stationOnly.values()]
    .map((row) => ({
      ...row,
      metricLabel: row.totalMinutes >= 60 ? `${(row.totalMinutes / 60).toFixed(1).replace(".", ",")} h` : `${Math.round(row.totalMinutes)} min`,
      sortValue: row.totalMinutes,
      days: new Set(row.events.map((event) => event.day)).size
    }))
    .sort((a, b) => b.sortValue - a.sortValue);

  const consumo: AuditRow[] = [];
  for (const vehicle of vehicles.values()) {
    const liters = litersByVehicle.get(vehicle.id) ?? 0;
    if (liters <= 0) continue;
    const distance = distanceByVehicle.get(vehicle.id) ?? 0;
    const kmPerLiter = distance > 0 ? distance / liters : 0;
    const row = emptyRow(vehicle);
    row.liters = liters;
    row.placeName =
      kmPerLiter > 0
        ? `${formatKm(distance)} · ${formatLiters(liters)}`
        : `Sem distância GPS · ${formatLiters(liters)}`;
    row.metricLabel = kmPerLiter > 0 ? `${kmPerLiter.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km/L` : "Sem km/L";
    row.sortValue = kmPerLiter > 0 ? kmPerLiter : Number.POSITIVE_INFINITY;
    row.stopCount = 1;
    row.events = [
      {
        day: slices[0]?.day ?? "",
        placeName: row.placeName,
        arrivedAt: 0,
        departedAt: 0,
        durationMinutes: 0,
        liters,
        kind: "moving-day"
      }
    ];
    consumo.push(row);
  }
  consumo.sort((a, b) => a.sortValue - b.sortValue || (b.liters ?? 0) - (a.liters ?? 0));

  const hodometro: AuditRow[] = [];
  for (const vehicle of vehicles.values()) {
    const readings = (odometers.get(vehicle.id) ?? []).sort((a, b) => a.timestamp - b.timestamp);
    if (readings.length < 2) continue;
    const first = readings[0];
    const last = readings[readings.length - 1];
    if (last.odometer < first.odometer) continue;
    const odometerKm = last.odometer - first.odometer;
    const dayDistances = gpsByVehicleDay.get(vehicle.id) ?? new Map<string, number>();
    let gpsKm = 0;
    for (const [day, distance] of dayDistances) {
      if (day >= first.day && day <= last.day) gpsKm += distance;
    }
    const gap = gpsKm - odometerKm;
    const row = emptyRow(vehicle);
    row.placeName = `Hodômetro ${formatKm(odometerKm)} · GPS ${formatKm(gpsKm)}`;
    row.metricLabel = `${gap >= 0 ? "GPS +" : "Hodômetro +"}${Math.abs(gap).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;
    row.sortValue = Math.abs(gap);
    row.stopCount = readings.length;
    row.timestamp = last.timestamp;
    row.events = readings.map((reading) => ({
      day: reading.day,
      placeName: `${reading.station} · hodômetro ${reading.odometer.toLocaleString("pt-BR")}`,
      arrivedAt: reading.timestamp,
      departedAt: reading.timestamp,
      durationMinutes: 0,
      kind: "odometer"
    }));
    hodometro.push(row);
  }
  hodometro.sort((a, b) => b.sortValue - a.sortValue);

  const jornada = [...shifts.values()]
    .map((row) => {
      const events = [...row.events].sort((a, b) => a.arrivedAt - b.arrivedAt);
      let latestStart = 0;
      let latestStartAt = events[0]?.arrivedAt ?? 0;
      for (const event of events) {
        const minutes = clockMinutes(event.arrivedAt);
        if (minutes >= latestStart) {
          latestStart = minutes;
          latestStartAt = event.arrivedAt;
        }
      }
      const firstOut = events.reduce(
        (best, event) => (!best || event.arrivedAt < best ? event.arrivedAt : best),
        0
      );
      const lastIn = events.reduce(
        (best, event) => (event.departedAt > best ? event.departedAt : best),
        0
      );
      const multiDay = events.length > 1;
      return {
        ...row,
        events,
        placeName: multiDay
          ? `${events.length} dias · primeira saída ${firstOut ? stamp(firstOut) : "—"} · última chegada ${lastIn ? stamp(lastIn) : "—"}`
          : `Saída ${firstOut ? clock(firstOut) : "—"} · chegada ${lastIn ? clock(lastIn) : "—"}`,
        metricLabel:
          firstOut && lastIn
            ? multiDay
              ? `${stamp(firstOut)} · ${stamp(lastIn)}`
              : `${clock(firstOut)} · ${clock(lastIn)}`
            : "—",
        sortValue: firstOut ? clockMinutes(firstOut) : Number.POSITIVE_INFINITY,
        durationMinutes: Math.max(...events.map((event) => event.durationMinutes), 0),
        totalMinutes: events.reduce((sum, event) => sum + event.durationMinutes, 0),
        days: events.length
      };
    })
    .sort((a, b) => a.sortValue - b.sortValue || a.plate.localeCompare(b.plate));

  const totalLiters = [...litersByVehicle.values()].reduce((sum, value) => sum + value, 0);
  const totalDistance = [...distanceByVehicle.values()].reduce((sum, value) => sum + value, 0);

  return {
    semParada,
    postoSemCartao,
    consumo,
    hodometro,
    jornada,
    unmatchedCount: semParada.reduce((sum, row) => sum + row.stopCount, 0),
    stationOnlyCount: postoSemCartao.reduce((sum, row) => sum + row.stopCount, 0),
    fleetKmPerLiter: totalLiters > 0 ? totalDistance / totalLiters : 0,
    cardDays,
    gpsUntil
  };
}

const dayStamp = (timestamp: number) => DAY_STAMP.format(timestamp);

function clockMinutes(timestamp: number) {
  const parts = CLOCK_PARTS.formatToParts(timestamp);
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? 0);
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? 0);
  return hour * 60 + minute;
}
