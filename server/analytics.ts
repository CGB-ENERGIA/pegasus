import { annotateStopsWithBases } from "../src/map/bases";
import { markWorkday } from "../src/map/workday";
import fuelSeedData from "../data/pois/fuel-seed.json";
import { annotateStopsWithRefills, fuelingPlace, fuelings, fuelLiters, refillInsightsByPlate } from "../src/map/fuel-refills";
import { annotateStopsWithFuel } from "../src/map/fuel";
import { annotateStopsWithBeds } from "../src/map/bed-stops";
import type { FuelStation, FuelRefill, StopPoint, Vehicle } from "../src/types";
import { buildFuelAudit, explainedStops, type FuelAudit } from "../src/map/fuel-audit";
import { firstServiceEvent, firstServiceRows, type FirstServiceEvent } from "../src/map/first-service";
import { fillRestaurantLunch, joinRestaurantLunch } from "../src/map/restaurant-lunch";
import { annotateStopsWithWorkshop } from "../src/map/workshop";
import { totalsByPlate, type VehicleTotals } from "../src/map/insights";
import { vehicleMoved } from "../src/map/movement";
import { fuelRefillsStamp, getFuelRefillsForRange } from "./fuel-refills";
import { fetchFuelStations, peekFuelStations } from "./fuel-stations";
import { placesRevision } from "./poi-cache";
import { mapPool } from "./pool";
import { loadRouteDashboard } from "./route-report";
import { locateRefills } from "./refuel-places";
import { teamPlaces } from "./team-places";
import { attachWorkshop, workshopSource } from "./workshop";

export type AnalyticsEvent = {
  day: string;
  placeName: string;
  arrivedAt: number;
  departedAt: number;
  durationMinutes: number;
  countedMinutes?: number;
  liters?: number;
  latitude?: number;
  longitude?: number;
  kind?: "stop" | "refill" | "moving-day" | "shift" | "odometer" | "first";
  /** Só no primeiro serviço: a distância em linha reta e o tempo de estrada dela. */
  straightKm?: number;
  roadMinutes?: number;
};

export type AnalyticsInsight = {
  vehicleId: string;
  plate: string;
  name: string;
  placeName: string;
  durationMinutes: number;
  totalMinutes: number;
  stopCount: number;
  timestamp: number;
  liters?: number;
  days?: number;
  metricLabel?: string;
  events: AnalyticsEvent[];
};

export type RangeAnalytics = {
  from: string;
  to: string;
  days: string[];
  dayCount: number;
  teamCount: number;
  alertCritical: number;
  alertWarning: number;
  alertInfo: number;
  totals: {
    movingMinutes: number;
    fuelMinutes: number;
    hotelMinutes: number;
    fieldMinutes: number;
    totalMinutes: number;
    distanceKm: number;
    cardKm: number;
    liters: number;
    spend: number;
    refillCount: number;
    fuelTeams: number;
    hotelTeams: number;
  };
  deslocamento: AnalyticsInsight[];
  /** De toda a frota: a tela, que conhece o cadastro, tira quem não é operacional. */
  primeiroServico: AnalyticsInsight[];
  postos: AnalyticsInsight[];
  hoteis: AnalyticsInsight[];
  paradas: AnalyticsInsight[];
  menosProdutivas: AnalyticsInsight[];
  audit: FuelAudit;
  /** O que cada veículo somou: a tela refaz os totais por grupo de equipes. */
  perVehicle: VehicleTotals[];
  placesReady: boolean;
};

function daysBetween(from: string, to: string, available: string[]) {
  const start = from <= to ? from : to;
  const end = from <= to ? to : from;
  return available.filter((day) => day >= start && day <= end);
}

function monthsFromDays(days: string[]) {
  const months = new Map<string, string[]>();
  for (const day of days) {
    const month = day.slice(0, 7);
    const list = months.get(month) ?? [];
    list.push(day);
    months.set(month, list);
  }
  return [...months.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, monthDays]) => ({
      id,
      label: monthLabel(id),
      from: monthDays[0],
      to: monthDays[monthDays.length - 1],
      dayCount: monthDays.length
    }));
}

function monthLabel(monthId: string) {
  const stamp = Date.parse(`${monthId}-15T12:00:00-03:00`);
  if (!Number.isFinite(stamp)) return monthId;
  return new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric"
  }).format(stamp);
}

async function loadFuelSeed(): Promise<FuelStation[]> {
  return Array.isArray(fuelSeedData) ? (fuelSeedData as FuelStation[]) : [];
}

function estimateMoving(vehicle: Vehicle) {
  if (typeof vehicle.movingMinutes === "number" && vehicle.movingMinutes > 0) {
    return vehicle.movingMinutes;
  }
  return 0;
}

function stayMinutes(stop: StopPoint) {
  return Math.max(stop.stayMinutes ?? stop.durationMinutes, 0);
}

function eventFromStop(stop: StopPoint, day: string, placeName: string): AnalyticsEvent {
  const arrivedAt = stop.timestamp;
  const stay = stayMinutes(stop);
  return {
    day,
    placeName,
    arrivedAt,
    departedAt: arrivedAt + stay * 60_000,
    durationMinutes: stay,
    countedMinutes: stop.durationMinutes,
    liters: stop.fuelLiters ?? undefined,
    latitude: stop.latitude,
    longitude: stop.longitude,
    kind: "stop"
  };
}

function dedupeEvents(events: AnalyticsEvent[]) {
  const byKey = new Map<string, AnalyticsEvent>();
  for (const event of events) {
    const key = `${event.kind ?? "stop"}:${event.arrivedAt}:${event.placeName}`;
    const current = byKey.get(key);
    if (!current) {
      byKey.set(key, { ...event });
      continue;
    }
    byKey.set(key, {
      ...current,
      day: current.day <= event.day ? current.day : event.day,
      durationMinutes: Math.max(current.durationMinutes, event.durationMinutes),
      countedMinutes: (current.countedMinutes ?? current.durationMinutes) + (event.countedMinutes ?? event.durationMinutes),
      liters: Math.max(current.liters ?? 0, event.liters ?? 0) || undefined
    });
  }
  return [...byKey.values()];
}

function boundsFromDashboards(
  dashboards: Array<{ dashboard: { vehicles: Vehicle[] } | null }>
) {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  const consider = (latitude: number, longitude: number) => {
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
    west = Math.min(west, longitude);
    east = Math.max(east, longitude);
    south = Math.min(south, latitude);
    north = Math.max(north, latitude);
  };
  for (const { dashboard } of dashboards) {
    for (const vehicle of dashboard?.vehicles ?? []) {
      consider(vehicle.latitude, vehicle.longitude);
      for (const stop of vehicle.stops ?? []) {
        consider(stop.latitude, stop.longitude);
      }
    }
  }
  if (![west, south, east, north].every(Number.isFinite)) return null;
  return { west, south, east, north };
}

function mergeInsight(
  map: Map<string, AnalyticsInsight>,
  next: AnalyticsInsight,
  daysSeen: Map<string, Set<string>>,
  day: string
) {
  const seen = daysSeen.get(next.vehicleId) ?? new Set<string>();
  seen.add(day);
  daysSeen.set(next.vehicleId, seen);

  const current = map.get(next.vehicleId);
  if (!current) {
    map.set(next.vehicleId, {
      ...next,
      days: 1,
      events: [...(next.events ?? [])]
    });
    return;
  }
  map.set(next.vehicleId, {
    ...current,
    placeName: current.placeName || next.placeName,
    durationMinutes: Math.max(current.durationMinutes, next.durationMinutes),
    totalMinutes: current.totalMinutes + next.totalMinutes,
    stopCount: current.stopCount + next.stopCount,
    timestamp: Math.max(current.timestamp, next.timestamp),
    liters: (current.liters ?? 0) + (next.liters ?? 0),
    days: seen.size,
    events: dedupeEvents([...(current.events ?? []), ...(next.events ?? [])])
  });
}

const analyticsCache = new Map<string, { builtAt: number; payload: RangeAnalytics }>();
let cachedPlaces: Awaited<ReturnType<typeof teamPlaces>> | null = null;
const ANALYTICS_CACHE_MS = 10 * 60_000;
/** Faltando os postos: quando eles chegam a chave muda; até lá não se refaz a conta inteira a cada pedido. */
const PENDING_CACHE_MS = 30_000;


function emptyPayload(from: string, to: string): RangeAnalytics {
  return {
    from,
    to,
    days: [],
    dayCount: 0,
    teamCount: 0,
    alertCritical: 0,
    alertWarning: 0,
    alertInfo: 0,
    totals: {
      movingMinutes: 0,
      fuelMinutes: 0,
      hotelMinutes: 0,
      fieldMinutes: 0,
      totalMinutes: 0,
      distanceKm: 0,
      cardKm: 0,
      liters: 0,
      spend: 0,
      refillCount: 0,
      fuelTeams: 0,
      hotelTeams: 0
    },
    deslocamento: [],
    primeiroServico: [],
    postos: [],
    hoteis: [],
    paradas: [],
    menosProdutivas: [],
    audit: emptyAudit(),
    perVehicle: [],
    placesReady: true
  };
}

function emptyAudit(): FuelAudit {
  return {
    semParada: [],
    postoSemCartao: [],
    consumo: [],
    hodometro: [],
    jornada: [],
    unmatchedCount: 0,
    stationOnlyCount: 0,
    fleetKmPerLiter: 0,
    cardDays: 0,
    gpsUntil: 0
  };
}

export async function buildRangeAnalytics(
  from: string,
  to: string
): Promise<RangeAnalytics | null> {
  const probe = await loadRouteDashboard(null);
  if (!probe?.availableDays?.length) return null;

  const days = daysBetween(from, to, probe.availableDays);
  const fuelStamp = days.length ? await fuelRefillsStamp(days[0], days[days.length - 1]) : "";
  // Lista de restaurantes nova: o almoço de cada dia pode ser outro.
  const places = await teamPlaces();
  if (cachedPlaces !== places) analyticsCache.clear();
  cachedPlaces = places;
  const cacheKey = `v17:${days[0] ?? from}:${days[days.length - 1] ?? to}:${days.length}:${fuelStamp}:${placesRevision()}`;
  const cached = analyticsCache.get(cacheKey);
  if (cached && Date.now() - cached.builtAt < (cached.payload.placesReady ? ANALYTICS_CACHE_MS : PENDING_CACHE_MS)) {
    return cached.payload;
  }

  if (!days.length) {
    return emptyPayload(from, to);
  }

  const orders = await workshopSource.orders();
  const dashboards = await mapPool(days, 4, async (day) => {
    const dashboard = await loadRouteDashboard(day);
    return { day, dashboard: dashboard && attachWorkshop(dashboard, orders) };
  });

  const bounds = boundsFromDashboards(dashboards);
  let fuelStations = await loadFuelSeed();
  let placesReady = true;
  if (bounds) {
    const cachedStations = await peekFuelStations(bounds);
    if (cachedStations?.length) fuelStations = cachedStations;
    if (!cachedStations) {
      placesReady = false;
      void fetchFuelStations(bounds).catch(() => {
        // A próxima leitura usa o seed até o cache existir.
      });
    }
  }

  const rangeRefills = await locateRefills(await getFuelRefillsForRange(days[0], days[days.length - 1]));
  const refillsByDay = new Map<string, FuelRefill[]>();
  for (const refill of rangeRefills) {
    const list = refillsByDay.get(refill.day) ?? [];
    list.push(refill);
    refillsByDay.set(refill.day, list);
  }

  let movingMinutes = 0;
  let fuelMinutes = 0;
  let hotelMinutes = 0;
  let fieldMinutes = 0;
  let distanceKm = 0;
  let cardKm = 0;
  let alertCritical = 0;
  let alertWarning = 0;
  let alertInfo = 0;
  const teamIds = new Set<string>();
  const perVehicle = totalsByPlate();
  const firstService = new Map<string, { vehicle: Vehicle; events: FirstServiceEvent[] }>();

  const movingRows = new Map<string, AnalyticsInsight>();
  const fuelRows = new Map<string, AnalyticsInsight>();
  const hotelRows = new Map<string, AnalyticsInsight>();
  const fieldRows = new Map<string, AnalyticsInsight>();
  const movingDays = new Map<string, Set<string>>();
  const fuelDays = new Map<string, Set<string>>();
  const hotelDays = new Map<string, Set<string>>();
  const fieldDays = new Map<string, Set<string>>();
  const fieldMinutesByVehicle = new Map<string, number>();
  const workedDaysByVehicle = new Map<string, number>();
  const vehiclesForRefill = new Map<string, { id: string; plate: string; name: string }>();
  const auditSlices: Array<{
    day: string;
    vehicles: Vehicle[];
    refills: FuelRefill[];
    stations: FuelStation[];
    explained: Map<string, Set<number>>;
  }> = [];

  for (const { day, dashboard } of dashboards) {
    if (!dashboard) continue;

    for (const alert of dashboard.alerts) {
      if (alert.severity === "critical") alertCritical += 1;
      else if (alert.severity === "warning") alertWarning += 1;
      else alertInfo += 1;
    }

    const dayRefills = refillsByDay.get(day) ?? [];
    const explained = new Map<string, Set<number>>();
    auditSlices.push({ day, vehicles: dashboard.vehicles, refills: dayRefills, stations: fuelStations, explained });
    const refillsByPlate = new Map<string, FuelRefill[]>();
    for (const refill of dayRefills) {
      const list = refillsByPlate.get(refill.plate) ?? [];
      list.push(refill);
      refillsByPlate.set(refill.plate, list);
    }

    for (const vehicle of dashboard.vehicles) {
      teamIds.add(vehicle.id);
      vehiclesForRefill.set(vehicle.id, {
        id: vehicle.id,
        plate: vehicle.plate,
        name: vehicle.name
      });

      if (!vehicleMoved(vehicle)) continue;
      workedDaysByVehicle.set(vehicle.id, (workedDaysByVehicle.get(vehicle.id) ?? 0) + 1);

      const plate = vehicle.plate.toUpperCase().replace(/[^A-Z0-9]/g, "");
      const plateRefills = refillsByPlate.get(plate) ?? [];
      const withCard = annotateStopsWithRefills(vehicle.stops ?? [], plateRefills);
      const withFuel = annotateStopsWithFuel(withCard, fuelStations);
      const withPlaces = annotateStopsWithBeds(withFuel);

      // Pernoite e o que vem antes da saída não entram nas horas do dia.
      const withBases = annotateStopsWithBases(withPlaces, vehicle.team?.base);
      // Tempo na base não é campo.
      const { workday, stops: dayStops } = markWorkday(withBases, { day, now: Date.now(), moved: true, route: vehicle.route });
      const lunched = fillRestaurantLunch(joinRestaurantLunch({ workday, stops: annotateStopsWithWorkshop(dayStops, vehicle.workshop, Date.now()) }, places), places, { day });
      explained.set(vehicle.id, explainedStops(lunched.stops));
      const meals = new Set(lunched.stops.filter((stop) => stop.meal).map((stop) => stop.timestamp));
      const workStops = dayStops.filter((stop) => !stop.rest && !meals.has(stop.timestamp) && !stop.support && !stop.baseName);
      const firstEvent = firstServiceEvent(day, lunched.workday, lunched.stops, vehicle.silences);
      if (firstEvent) firstService.set(vehicle.id, { vehicle, events: [...(firstService.get(vehicle.id)?.events ?? []), firstEvent] });
      const fuelStops = workStops.filter((stop) => stop.isFuelStop && stop.durationMinutes > 0);
      const hotelStops = workStops.filter((stop) => stop.isHotelStop && stop.durationMinutes > 0);
      const allStops = workStops.filter(
        (stop) => stop.kind === "stop" && stop.durationMinutes > 0
      );
      const fieldStops = allStops.filter((stop) => !stop.isFuelStop && !stop.isHotelStop);
      const parkedMinutes = allStops.reduce((sum, stop) => sum + stop.durationMinutes, 0);
      const vehicleFuelMinutes = fuelStops.reduce((sum, stop) => sum + stop.durationMinutes, 0);
      const vehicleHotelMinutes = hotelStops.reduce((sum, stop) => sum + stop.durationMinutes, 0);
      const vehicleFieldMinutes = Math.max(
        0,
        parkedMinutes - vehicleFuelMinutes - vehicleHotelMinutes
      );
      const vehicleMoving = estimateMoving(vehicle);

      movingMinutes += vehicleMoving;
      fuelMinutes += vehicleFuelMinutes;
      hotelMinutes += vehicleHotelMinutes;
      fieldMinutes += vehicleFieldMinutes;
      fieldMinutesByVehicle.set(
        vehicle.id,
        (fieldMinutesByVehicle.get(vehicle.id) ?? 0) + vehicleFieldMinutes
      );
      distanceKm += vehicle.distanceTodayKm || 0;
      const vehicleCardKm = dayRefills.length ? vehicle.distanceTodayKm || 0 : 0;
      cardKm += vehicleCardKm;
      perVehicle.add(vehicle.plate, { movingMinutes: vehicleMoving, fuelMinutes: vehicleFuelMinutes, hotelMinutes: vehicleHotelMinutes, fieldMinutes: vehicleFieldMinutes, distanceKm: vehicle.distanceTodayKm, cardKm: vehicleCardKm });

      if (vehicleMoving > 0) {
        const dayStamp = Date.parse(`${day}T12:00:00-03:00`);
        mergeInsight(
          movingRows,
          {
            vehicleId: vehicle.id,
            plate: vehicle.plate,
            name: vehicle.name,
            placeName: "Deslocamento",
            durationMinutes: vehicleMoving,
            totalMinutes: vehicleMoving,
            stopCount: 1,
            timestamp: Number.isFinite(dayStamp) ? dayStamp : Date.now(),
            events: [
              {
                day,
                placeName: "Deslocamento no dia",
                arrivedAt: Number.isFinite(dayStamp) ? dayStamp : 0,
                departedAt: Number.isFinite(dayStamp) ? dayStamp : 0,
                durationMinutes: vehicleMoving,
                kind: "moving-day"
              }
            ]
          },
          movingDays,
          day
        );
      }

      if (fuelStops.length) {
        const longest = [...fuelStops].sort((a, b) => b.durationMinutes - a.durationMinutes)[0];
        mergeInsight(
          fuelRows,
          {
            vehicleId: vehicle.id,
            plate: vehicle.plate,
            name: vehicle.name,
            placeName: longest.fuelStationName ?? "Posto",
            durationMinutes: stayMinutes(longest),
            totalMinutes: vehicleFuelMinutes,
            stopCount: fuelStops.length,
            timestamp: longest.timestamp,
            liters: fuelStops.reduce((sum, stop) => sum + (stop.fuelLiters ?? 0), 0),
            events: fuelStops.map((stop) =>
              eventFromStop(stop, day, stop.fuelStationName ?? "Posto")
            )
          },
          fuelDays,
          day
        );
      }

      if (hotelStops.length) {
        const longest = [...hotelStops].sort((a, b) => b.durationMinutes - a.durationMinutes)[0];
        mergeInsight(
          hotelRows,
          {
            vehicleId: vehicle.id,
            plate: vehicle.plate,
            name: vehicle.name,
            placeName: longest.hotelName ?? "Onde o carro dorme",
            durationMinutes: stayMinutes(longest),
            totalMinutes: vehicleHotelMinutes,
            stopCount: hotelStops.length,
            timestamp: longest.timestamp,
            events: hotelStops.map((stop) =>
              eventFromStop(stop, day, stop.hotelName ?? "Onde o carro dorme")
            )
          },
          hotelDays,
          day
        );
      }

      if (fieldStops.length) {
        const longest = [...fieldStops].sort((a, b) => b.durationMinutes - a.durationMinutes)[0];
        mergeInsight(
          fieldRows,
          {
            vehicleId: vehicle.id,
            plate: vehicle.plate,
            name: vehicle.name,
            placeName: longest.title || "Parada em campo",
            durationMinutes: stayMinutes(longest),
            totalMinutes: vehicleFieldMinutes,
            stopCount: fieldStops.length,
            timestamp: longest.timestamp,
            events: fieldStops.map((stop) =>
              eventFromStop(stop, day, stop.title || "Parada em campo")
            )
          },
          fieldDays,
          day
        );
      }
    }

    for (const insight of refillInsightsByPlate(dayRefills, [...vehiclesForRefill.values()])) {
      const current = fuelRows.get(insight.vehicleId);
      const plateKey = insight.plate.toUpperCase().replace(/[^A-Z0-9]/g, "");
      const refillEvents: AnalyticsEvent[] = fuelings(dayRefills.filter((refill) => refill.plate === plateKey))
        .map((refill) => ({
          day,
          placeName: fuelingPlace(refill),
          arrivedAt: refill.timestamp,
          departedAt: refill.timestamp,
          durationMinutes: 0,
          liters: refill.liters || refill.arlaLiters,
          kind: "refill" as const
        }));

      if (!current) {
        mergeInsight(
          fuelRows,
          {
            ...insight,
            events: refillEvents
          },
          fuelDays,
          day
        );
        continue;
      }
      fuelRows.set(insight.vehicleId, {
        ...current,
        placeName: current.placeName || insight.placeName,
        stopCount: Math.max(current.stopCount, insight.stopCount),
        liters: Math.max(current.liters ?? 0, insight.liters),
        timestamp: Math.max(current.timestamp, insight.timestamp)
      });
    }
  }

  const liters = rangeRefills.reduce((sum, refill) => sum + fuelLiters(refill), 0);
  for (const refill of rangeRefills) perVehicle.add(refill.plate, { liters: fuelLiters(refill), spend: refill.totalValue ?? 0, refills: 1 });
  const spend = rangeRefills.reduce((sum, refill) => sum + (refill.totalValue || 0), 0);
  const totalMinutes = movingMinutes + fuelMinutes + hotelMinutes + fieldMinutes;
  const byTotal = (a: AnalyticsInsight, b: AnalyticsInsight) =>
    b.totalMinutes - a.totalMinutes || b.durationMinutes - a.durationMinutes;

  const sortEvents = (insight: AnalyticsInsight): AnalyticsInsight => ({
    ...insight,
    events: dedupeEvents(insight.events ?? []).sort((a, b) => b.arrivedAt - a.arrivedAt)
  });

  const payload: RangeAnalytics = {
    from: days[0],
    to: days[days.length - 1],
    days,
    dayCount: days.length,
    teamCount: teamIds.size,
    alertCritical,
    alertWarning,
    alertInfo,
    totals: {
      movingMinutes,
      fuelMinutes,
      hotelMinutes,
      fieldMinutes,
      totalMinutes,
      distanceKm,
      cardKm,
      liters,
      spend,
      refillCount: rangeRefills.length,
      fuelTeams: fuelRows.size,
      hotelTeams: hotelRows.size
    },
    deslocamento: [...movingRows.values()].map(sortEvents).sort(byTotal),
    primeiroServico: firstServiceRows([...firstService.values()], days.length),
    postos: [...fuelRows.values()].map(sortEvents).sort(byTotal),
    hoteis: [...hotelRows.values()].map(sortEvents).sort(byTotal),
    paradas: [...fieldRows.values()].map(sortEvents).sort(byTotal),
    menosProdutivas: [...vehiclesForRefill.values()]
      .map((vehicle) => {
        const workedDays = workedDaysByVehicle.get(vehicle.id) ?? 0;
        const idleDays = Math.max(0, days.length - workedDays);
        const field = fieldRows.get(vehicle.id);
        const minutes = fieldMinutesByVehicle.get(vehicle.id) ?? 0;
        const idleLabel =
          idleDays === 1 ? "não trabalhou em 1 dia" : `não trabalhou em ${idleDays} dias`;
        if (workedDays === 0) {
          return {
            vehicleId: vehicle.id,
            plate: vehicle.plate,
            name: vehicle.name,
            placeName: "Não trabalhou · sem movimentação no período",
            durationMinutes: 0,
            totalMinutes: 0,
            stopCount: 0,
            timestamp: 0,
            days: 0,
            metricLabel: "Não trabalhou",
            events: []
          };
        }
        const fieldLabel = minutes >= 60 ? `${(minutes / 60).toFixed(1).replace(".", ",")} h` : `${Math.round(minutes)} min`;
        const workedLabel = `${workedDays} de ${days.length} dias`;
        if (field) {
          return {
            ...sortEvents(field),
            placeName: idleDays > 0 ? `${field.placeName} · ${idleLabel}` : field.placeName,
            days: workedDays,
            metricLabel: `${fieldLabel} · ${workedLabel}`
          };
        }
        return {
          vehicleId: vehicle.id,
          plate: vehicle.plate,
          name: vehicle.name,
          placeName: idleDays > 0 ? `Sem atividade em campo · ${idleLabel}` : "Sem atividade em campo",
          durationMinutes: 0,
          totalMinutes: 0,
          stopCount: 0,
          timestamp: 0,
          days: workedDays,
          metricLabel: `0 min · ${workedLabel}`,
          events: []
        };
      })
      .sort((a, b) => {
        const idleA = a.metricLabel === "Não trabalhou" ? 0 : 1;
        const idleB = b.metricLabel === "Não trabalhou" ? 0 : 1;
        return idleA - idleB || a.totalMinutes - b.totalMinutes || a.plate.localeCompare(b.plate);
      }),
    audit: buildFuelAudit(auditSlices),
    perVehicle: perVehicle.list(),
    placesReady
  };

  if (analyticsCache.size > 20) analyticsCache.clear();
  analyticsCache.set(cacheKey, { builtAt: Date.now(), payload });
  return payload;
}

export function listAvailableMonths(availableDays: string[]) {
  return monthsFromDays(availableDays);
}
