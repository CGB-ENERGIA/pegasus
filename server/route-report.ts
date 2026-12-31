import type {
  Coordinate,
  DashboardData,
  StopPoint,
  Vehicle
} from "../src/types";
import { compactLunchTrips, lunchKm, lunchTrips } from "../src/map/lunch";
import { parseDateTime } from "./import-shared";
import { mergeSplitParks } from "./split-stops";
import { historyStopAlerts } from "./stop-alerts";
import { lastKnownBefore, markMorningArrival } from "./morning-arrival";
import { loadHistoryReport } from "./history";
import { segmentKm } from "./segment-km";
import { bedsOf, markBeds, type Bed } from "../src/map/bed-stops";
import { RULE_HOTELS } from "../src/map/rule-trace";
import { mergeHotels, type TeamPlace } from "../src/map/team-places";
import { teamPlaces } from "./team-places";
import { silentSpans } from "../src/map/silence";
import { chooseKm } from "../src/map/travel";
import { ensureMileageDays, makeMileageLookup, plateKey } from "./trackceo";

interface RouteSegment {
  state: "drive" | "park";
  startTime: string;
  endTime: string;
  distanceKm: number;
  durationMinutes: number;
  start: { latitude: number; longitude: number } | null;
  end: { latitude: number; longitude: number } | null;
  /** Caminho real do trecho (API): [latitude, longitude, segundos, km/h]. */
  path?: number[][];
}

interface ParsedVehicle {
  id: string;
  plate: string;
  name: string;
  code: string;
  segments: RouteSegment[];
}

interface ParsedRouteReport {
  reportRange: string | null;
  vehicles: ParsedVehicle[];
  availableDays: string[];
}

const MAX_ROUTE_POINTS = 120;
const MAX_MAP_STOPS = 12;
/** Abaixo disso o relatório só diverge no GPS do mesmo lugar. */
const JUMP_METERS = 3000;
const ANCHOR_METERS = 80;
const STANDING_KMH = 5;

function distanceMeters(
  latitudeA: number,
  longitudeA: number,
  latitudeB: number,
  longitudeB: number
) {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(latitudeB - latitudeA);
  const dLon = toRad(longitudeB - longitudeA);
  const lat1 = toRad(latitudeA);
  const lat2 = toRad(latitudeB);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a)));
}

function formatJumpKm(meters: number) {
  return (meters / 1000).toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1
  });
}

function dayKey(value: string) {
  return value.length >= 10 ? value.slice(0, 10) : null;
}

function segmentTouchesDay(segment: RouteSegment, day: string) {
  return segment.startTime.startsWith(day) || segment.endTime.startsWith(day);
}

function dayBounds(day: string) {
  const start = Date.parse(`${day}T00:00:00-03:00`);
  return { start, end: start + 24 * 60 * 60 * 1000 };
}

function clipMinutesToDay(startTs: number, endTs: number, day: string) {
  const { start, end } = dayBounds(day);
  const from = Math.max(startTs, start);
  const to = Math.min(endTs, end);
  return Math.max(0, Math.round((to - from) / 60_000));
}

function segmentEndTs(segment: RouteSegment) {
  const startTs = parseDateTime(segment.startTime);
  const parsedEnd = parseDateTime(segment.endTime);
  if (Number.isFinite(parsedEnd) && parsedEnd > startTs) return parsedEnd;
  if (Number.isFinite(startTs)) return startTs + Math.max(segment.durationMinutes, 0) * 60_000;
  return NaN;
}

function clippedSegmentMinutes(segment: RouteSegment, day: string | null) {
  if (!day) return Math.round(segment.durationMinutes);
  const startTs = parseDateTime(segment.startTime);
  const endTs = segmentEndTs(segment);
  if (!Number.isFinite(startTs) || !Number.isFinite(endTs)) {
    return Math.round(segment.durationMinutes);
  }
  return clipMinutesToDay(startTs, endTs, day);
}

function formatStopLabel(minutes: number) {
  if (minutes >= 60) {
    const hours = minutes / 60;
    return `${hours >= 10 ? hours.toFixed(0) : hours.toFixed(1).replace(".", ",")} h`;
  }
  return `${Math.max(1, Math.round(minutes))} min`;
}

function pushRoutePoint(
  points: Coordinate[],
  latitude: number,
  longitude: number,
  timestamp: number,
  speed: number,
  allowJump = true
) {
  const previous = points[points.length - 1];
  const jumpMeters = previous
    ? distanceMeters(previous.latitude, previous.longitude, latitude, longitude)
    : 0;
  const gapBefore = Boolean(allowJump && previous && jumpMeters >= JUMP_METERS);
  points.push({
    latitude,
    longitude,
    timestamp,
    speed,
    ...(gapBefore ? { gapBefore: true, jumpMeters: Math.round(jumpMeters) } : {})
  });
}

function limitRoute(points: Coordinate[]) {
  if (points.length <= MAX_ROUTE_POINTS) return points;
  const keep = new Set<number>([0, points.length - 1]);
  points.forEach((point, index) => {
    if (!point.gapBefore) return;
    keep.add(index);
    if (index > 0) keep.add(index - 1);
  });
  for (let index = points.length - 1; index >= 0 && keep.size < MAX_ROUTE_POINTS; index -= 1) {
    keep.add(index);
  }
  return points.filter((_, index) => keep.has(index));
}

/** Percurso do dia com os pontos do relatório. Salto de GPS corta a linha. */
export function buildRoute(segments: RouteSegment[], day: string | null, full = false): Coordinate[] {
  const selected = segments.filter((segment) => !day || segmentTouchesDay(segment, day));
  const points: Coordinate[] = [];

  for (const segment of selected) {
    const startTs = parseDateTime(segment.startTime);
    const endTs = parseDateTime(segment.endTime);
    const startStamp = Number.isFinite(startTs) ? startTs : Date.now();
    const endStamp = Number.isFinite(endTs) ? endTs : startStamp;

    if (segment.state === "park") {
      const place = segment.end ?? segment.start;
      if (!place) continue;
      pushRoutePoint(points, place.latitude, place.longitude, endStamp || startStamp, 0);
      continue;
    }

    if (segment.path?.length) {
      // Caminho simplificado: pontos distantes numa reta são normais; salto só na entrada do trecho.
      segment.path.forEach(([latitude, longitude, seconds, speed], index) => {
        pushRoutePoint(points, latitude, longitude, seconds * 1000, speed, index === 0);
      });
      continue;
    }

    if (!segment.start) continue;
    pushRoutePoint(points, segment.start.latitude, segment.start.longitude, startStamp, 40);
    if (segment.end) {
      // Início e fim do mesmo trecho são o único caminho que o relatório traz.
      pushRoutePoint(points, segment.end.latitude, segment.end.longitude, endStamp, 40, false);
    }
  }

  return full ? points : limitRoute(points);
}

/** Pontos ordenados do dia: 1 = início, depois cada parada relevante, fim se necessário. */
export function buildStops(segments: RouteSegment[], day: string | null, limit = MAX_MAP_STOPS): StopPoint[] {
  const daySegments = mergeSplitParks(
    day ? segments.filter((segment) => segmentTouchesDay(segment, day)) : segments
  );
  if (!daySegments.length) return [];

  const points: StopPoint[] = [];
  const first = daySegments.find((segment) => segment.start);
  if (!first?.start) return [];

  const startTs = parseDateTime(first.startTime);
  points.push({
    index: 1,
    kind: "start",
    latitude: first.start.latitude,
    longitude: first.start.longitude,
    timestamp: Number.isFinite(startTs) ? startTs : Date.now(),
    durationMinutes: 0,
    label: "1",
    title: "Início"
  });

  for (const segment of daySegments) {
    if (
      segment.state !== "park" ||
      !segment.start ||
      segment.durationMinutes < 15 ||
      segment.durationMinutes >= 36 * 60
    ) {
      continue;
    }

    const sameAsLast =
      points.length > 0 &&
      Math.abs(points[points.length - 1].latitude - segment.start.latitude) < 0.0004 &&
      Math.abs(points[points.length - 1].longitude - segment.start.longitude) < 0.0004;

    const stayMinutes = Math.round(segment.durationMinutes);
    const countedMinutes = clippedSegmentMinutes(segment, day);
    if (countedMinutes <= 0) continue;

    if (sameAsLast && points[points.length - 1].kind === "start") {
      // Parada logo no ponto de partida: vira parada #1 com duração.
      points[0] = {
        ...points[0],
        kind: "stop",
        durationMinutes: countedMinutes,
        stayMinutes,
        label: "1",
        title: `Parada · ${formatStopLabel(stayMinutes)}`
      };
      continue;
    }

    if (sameAsLast) continue;

    const index = points.length + 1;
    const stamp = parseDateTime(segment.startTime);
    points.push({
      index,
      kind: "stop",
      latitude: segment.start.latitude,
      longitude: segment.start.longitude,
      timestamp: Number.isFinite(stamp) ? stamp : Date.now(),
      durationMinutes: countedMinutes,
      stayMinutes,
      label: String(index),
      title: `Parada · ${formatStopLabel(stayMinutes)}`
    });
  }

  const last = daySegments[daySegments.length - 1];
  const end = positionFrom(last);
  if (end) {
    const lastPoint = points[points.length - 1];
    const farFromLast =
      !lastPoint ||
      Math.abs(lastPoint.latitude - end.latitude) >= 0.0008 ||
      Math.abs(lastPoint.longitude - end.longitude) >= 0.0008;
    if (farFromLast) {
      const endTs = parseDateTime(last.endTime || last.startTime);
      const index = points.length + 1;
      points.push({
        index,
        kind: "end",
        latitude: end.latitude,
        longitude: end.longitude,
        timestamp: Number.isFinite(endTs) ? endTs : Date.now(),
        durationMinutes: last.state === "park" ? Math.round(last.durationMinutes) : 0,
        label: String(index),
        title: "Fim"
      });
    } else if (lastPoint?.kind === "stop") {
      // mantém última parada como encerramento visual
    }
  }

  const route = buildRoute(daySegments, day, true);
  for (const point of route) {
    if (!point.gapBefore || !point.jumpMeters) continue;
    const near = points.some(
      (stop) =>
        stop.kind === "jump" &&
        distanceMeters(stop.latitude, stop.longitude, point.latitude, point.longitude) < ANCHOR_METERS
    );
    if (near) continue;
    points.push({
      index: points.length + 1,
      kind: "jump",
      latitude: point.latitude,
      longitude: point.longitude,
      timestamp: point.timestamp,
      durationMinutes: 0,
      label: String(points.length + 1),
      title: `Salto de GPS · ${formatJumpKm(point.jumpMeters)} km`,
      anchor: true,
      jumpMeters: point.jumpMeters
    });
  }

  for (const segment of daySegments) {
    if (segment.state !== "drive" || !segment.start || !segment.end) continue;
    // Com caminho real (API) o trajeto já aparece inteiro; âncoras só servem ao relatório esparso.
    if (segment.path?.length) continue;
    const chord = distanceMeters(
      segment.start.latitude,
      segment.start.longitude,
      segment.end.latitude,
      segment.end.longitude
    );
    if (chord < JUMP_METERS) continue;
    const anchors: Array<{
      place: { latitude: number; longitude: number };
      timestamp: number;
      title: string;
    }> = [];
    const startTs = parseDateTime(segment.startTime);
    const endTs = parseDateTime(segment.endTime);
    if (segment.start) {
      anchors.push({
        place: segment.start,
        timestamp: Number.isFinite(startTs) ? startTs : Date.now(),
        title: "Início do deslocamento"
      });
    }
    if (segment.end) {
      anchors.push({
        place: segment.end,
        timestamp: Number.isFinite(endTs) ? endTs : Date.now(),
        title: "Fim do deslocamento"
      });
    }
    for (const anchor of anchors) {
      const covered = points.some(
        (stop) =>
          distanceMeters(
            stop.latitude,
            stop.longitude,
            anchor.place.latitude,
            anchor.place.longitude
          ) < ANCHOR_METERS
      );
      if (covered) continue;
      points.push({
        index: points.length + 1,
        kind: "stop",
        latitude: anchor.place.latitude,
        longitude: anchor.place.longitude,
        timestamp: anchor.timestamp,
        durationMinutes: 0,
        label: String(points.length + 1),
        title: anchor.title,
        anchor: true
      });
    }
  }

  points.sort((a, b) => a.timestamp - b.timestamp || a.index - b.index);
  const limited =
    points.length <= limit
      ? points
      : (() => {
          const anchors = points.filter(
            (stop) =>
              stop.kind === "start" ||
              stop.kind === "end" ||
              stop.kind === "jump" ||
              stop.anchor
          );
          const parks = points
            .filter((stop) => !anchors.includes(stop))
            .sort((a, b) => b.durationMinutes - a.durationMinutes);
          const kept = new Set([
            ...anchors,
            ...parks.slice(0, Math.max(0, limit - anchors.length))
          ]);
          return points.filter((stop) => kept.has(stop));
        })();

  return limited.map((stop, index) => ({
    ...stop,
    index: index + 1,
    label: String(index + 1)
  }));
}

function countRepeatedSegments(segments: RouteSegment[]) {
  const keys = new Map<string, number>();
  for (const segment of segments) {
    if (segment.state !== "drive" || !segment.start || !segment.end) continue;
    const key = [
      segment.start.latitude.toFixed(3),
      segment.start.longitude.toFixed(3),
      segment.end.latitude.toFixed(3),
      segment.end.longitude.toFixed(3)
    ].join(":");
    keys.set(key, (keys.get(key) ?? 0) + 1);
  }
  return [...keys.values()].filter((count) => count > 1).reduce((sum, count) => sum + count, 0);
}

function positionFrom(segment: RouteSegment) {
  return segment.end ?? segment.start;
}

function longestStopMinutes(stops: StopPoint[]) {
  return stops.reduce((max, stop) => Math.max(max, stop.durationMinutes), 0);
}

/** As noites do carro no histórico inteiro: o lugar vale para qualquer dia aberto. */
const bedsByVehicle = new WeakMap<ParsedVehicle, { places: readonly TeamPlace[]; beds: Bed[] }>();
function vehicleBeds(item: ParsedVehicle, places: readonly TeamPlace[]): Bed[] {
  const known = bedsByVehicle.get(item);
  if (known?.places === places) return known.beds;
  const beds = bedsOf(
    item.segments.flatMap((segment) => {
      const [from, to] = [parseDateTime(segment.startTime), parseDateTime(segment.endTime)];
      return segment.state === "park" && segment.start && Number.isFinite(from) && Number.isFinite(to) ? [{ ...segment.start, from, to }] : [];
    }),
    mergeHotels(RULE_HOTELS, places)
  );
  bedsByVehicle.set(item, { places, beds });
  return beds;
}

const NO_PLACES: readonly TeamPlace[] = [];

export function routeReportToDashboard(
  parsed: ParsedRouteReport,
  selectedDay: string | null = null,
  places: readonly TeamPlace[] = NO_PLACES
): DashboardData {
  const day =
    selectedDay && parsed.availableDays.includes(selectedDay)
      ? selectedDay
      : parsed.availableDays[parsed.availableDays.length - 1] ?? null;

  const vehicles: Vehicle[] = [];
  for (const item of parsed.vehicles) {
    const daySegments = day
      ? item.segments.filter((segment) => segmentTouchesDay(segment, day))
      : item.segments;
    if (!daySegments.length) continue;

    const last = daySegments[daySegments.length - 1];
    const position = positionFrom(last);
    const lastTs = parseDateTime(last.endTime || last.startTime);
    const distanceTodayKm = daySegments.reduce((sum, segment) => sum + segmentKm(segment), 0);
    const movingMinutes = Math.round(
      daySegments
        .filter((segment) => segment.state === "drive")
        .reduce((sum, segment) => sum + clippedSegmentMinutes(segment, day), 0)
    );
    const status = last.state === "drive" ? ("moving" as const) : ("stopped" as const);
    const builtStops = buildStops(daySegments, day, 40);
    // Onde o carro estava na noite anterior decide se a parada da manhã é descanso ou trabalho.
    const stops = markBeds(day ? markMorningArrival(builtStops, day, lastKnownBefore(item.segments, day)) : builtStops, vehicleBeds(item, places));
    const fullRoute = day ? buildRoute(daySegments, day, true) : [];
    const lunch = day ? lunchTrips(fullRoute, day) : [];
    const silences = silentSpans(fullRoute, stops);

    vehicles.push({
      id: item.id,
      imei: item.code,
      name: `${item.plate} · ${item.name}`,
      plate: item.plate,
      driver: "Não informado",
      status,
      speed: status === "moving" ? 35 : 0,
      latitude: position?.latitude ?? 0,
      longitude: position?.longitude ?? 0,
      heading: 0,
      lastUpdate: Number.isFinite(lastTs) ? lastTs : Date.now(),
      stoppedMinutes: longestStopMinutes(stops),
      movingMinutes,
      distanceTodayKm: Number(distanceTodayKm.toFixed(1)),
      route: buildRoute(daySegments, day, false),
      stops,
      ...(silences.length ? { silences } : {}),
      repeatedSegments: countRepeatedSegments(daySegments),
      ...(lunch.length ? { lunch: { km: lunchKm(lunch), trips: compactLunchTrips(lunch) } } : {})
    });
  }

  const stopAlerts = day ? historyStopAlerts(vehicles, day, Date.now()) : [];

  return {
    source: "import",
    importKind: "route",
    availableDays: parsed.availableDays,
    selectedDay: day,
    generatedAt: Date.now(),
    vehicles,
    alerts: stopAlerts
  };
}

let cached:
  | {
      signature: string;
      parsed: ParsedRouteReport;
      byDay: Map<string, DashboardData>;
      places?: readonly TeamPlace[];
    }
  | null = null;

/** Relatório de percurso consolidado do histórico montado pela API TrackCEO. */
async function getParsed() {
  const report = await loadHistoryReport();
  if (!report) return null;
  if (cached && cached.signature === report.signature) return cached.parsed;

  const parsed: ParsedRouteReport = {
    reportRange: `${report.availableDays[0]} a ${report.availableDays[report.availableDays.length - 1]}`,
    vehicles: report.vehicles,
    availableDays: report.availableDays
  };
  cached = { signature: report.signature, parsed, byDay: new Map() };
  return parsed;
}

async function applyApiMileage(dashboard: DashboardData, day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return true;
  const covered = await ensureMileageDays([day]);
  const lookup = makeMileageLookup(day);
  for (const vehicle of dashboard.vehicles) {
    // O painel chega aqui com o km do GPS; o hodômetro entra no lugar dele, a não ser que tenha falhado.
    const odometer = lookup(vehicle.plate);
    if (typeof odometer !== "number") continue;
    const { km, byGps } = chooseKm(odometer, vehicle.distanceTodayKm);
    vehicle.distanceTodayKm = Number(km.toFixed(1));
    if (byGps) vehicle.distanceByGps = true;
  }
  return covered;
}

export async function loadRouteDashboard(selectedDay: string | null = null) {
  const parsed = await getParsed();
  if (!parsed) return null;

  const day =
    selectedDay && parsed.availableDays.includes(selectedDay)
      ? selectedDay
      : parsed.availableDays[parsed.availableDays.length - 1] ?? "all";

  // Lista de lugares nova: os dias já montados ficaram com os nomes velhos.
  const places = await teamPlaces();
  if (cached && cached.places !== places) {
    cached.byDay.clear();
    cached.places = places;
  }
  const hit = cached?.byDay.get(day);
  if (hit) return hit;

  const dashboard = routeReportToDashboard(parsed, selectedDay, places);
  // Distância pelo hodômetro da Open API, conferido com o GPS; sem hodômetro, fica o GPS.
  const covered = await applyApiMileage(dashboard, day);
  // Resultado parcial (API fora do ar) não vai para o cache: a próxima chamada tenta de novo.
  if (covered) cached?.byDay.set(day, dashboard);
  return dashboard;
}

/** Horário como o histórico escreve: comparar texto evita converter cada trecho da frota. */
const stampOf = (time: number) => new Date(time - 3 * 3_600_000).toISOString().slice(0, 19).replace("T", " ");
type Around = (plate: string, at: number, windowMs: number) => Array<{ latitude: number; longitude: number; still: boolean }>;
const aroundOf = new WeakMap<ParsedRouteReport, Around>();

/** Por onde um carro passou em volta de um horário. A mesma função enquanto o histórico for o mesmo; null sem histórico. */
export async function carsAround(): Promise<Around | null> {
  const parsed = await getParsed();
  if (!parsed) return null;
  const known = aroundOf.get(parsed);
  if (known) return known;
  const byPlate = new Map(parsed.vehicles.map((item) => [plateKey(item.plate), item]));
  const around: Around = (plate, at, windowMs) => {
    const [from, to] = [stampOf(at - windowMs), stampOf(at + windowMs)];
    const found: ReturnType<Around> = [];
    for (const segment of byPlate.get(plate)?.segments ?? []) {
      if (segment.startTime > to || segment.endTime < from) continue;
      const place = segment.end ?? segment.start;
      if (segment.state === "park") {
        if (place) found.push({ latitude: place.latitude, longitude: place.longitude, still: true });
        continue;
      }
      for (const [latitude, longitude, seconds, speed] of segment.path ?? []) {
        if (Math.abs(seconds * 1000 - at) <= windowMs) found.push({ latitude, longitude, still: speed < STANDING_KMH });
      }
    }
    return found;
  };
  aroundOf.set(parsed, around);
  return around;
}

/** Km medido pelo GPS em cada dia pedido, por placa. */
export async function gpsKmByPlate(days: string[]) {
  const parsed = await getParsed();
  const result = new Map<string, Map<string, number>>();
  for (const item of parsed?.vehicles ?? []) {
    const byDay = new Map<string, number>();
    for (const day of days) {
      const km = item.segments
        .filter((segment) => segmentTouchesDay(segment, day))
        .reduce((sum, segment) => sum + segmentKm(segment), 0);
      if (km > 0) byDay.set(day, km);
    }
    result.set(plateKey(item.plate), byDay);
  }
  return result;
}

/** Dias disponíveis no relatório importado, sem montar o painel inteiro. */
export async function getRouteAvailableDays() {
  const parsed = await getParsed();
  return parsed?.availableDays ?? [];
}

export async function getVehicleDayTrace(imei: string, selectedDay: string | null = null) {
  const parsed = await getParsed();
  if (!parsed) return null;

  const day =
    selectedDay && parsed.availableDays.includes(selectedDay)
      ? selectedDay
      : parsed.availableDays[parsed.availableDays.length - 1] ?? null;

  const item = parsed.vehicles.find(
    (vehicle) => vehicle.code === imei || vehicle.id === imei || vehicle.plate === imei
  );
  if (!item) return null;

  const daySegments = day
    ? item.segments.filter((segment) => segmentTouchesDay(segment, day))
    : item.segments;

  const movingMinutes = Math.round(
    daySegments
      .filter((segment) => segment.state === "drive")
      .reduce((sum, segment) => sum + clippedSegmentMinutes(segment, day), 0)
  );

  const reportKm = Number(
    daySegments.reduce((sum, segment) => sum + segmentKm(segment), 0).toFixed(1)
  );
  let distanceKm = reportKm;
  if (day) {
    await ensureMileageDays([day]);
    const apiKm = makeMileageLookup(day)(item.plate);
    if (typeof apiKm === "number") distanceKm = Number(chooseKm(apiKm, reportKm).km.toFixed(1));
  }

  return {
    day,
    plate: item.plate,
    name: item.name,
    route: buildRoute(daySegments, day, true),
    stops: day ? markMorningArrival(buildStops(daySegments, day, 40), day, lastKnownBefore(item.segments, day)) : buildStops(daySegments, day, 40),
    driveCount: daySegments.filter((segment) => segment.state === "drive").length,
    parkCount: daySegments.filter((segment) => segment.state === "park").length,
    movingMinutes,
    distanceKm
  };
}

/**
 * Percurso completo e paradas de cada veículo nos últimos `count` dias do histórico, para comparar
 * dias de toda a frota. Devolve null se não há relatório importado.
 */
/** `only`: o imei (ou a placa) de um veículo, ou os ids dos que interessam. */
export async function loadVehicleDays(count: number, only?: string | ReadonlySet<string>) {
  const parsed = await getParsed();
  if (!parsed) return null;
  const days = parsed.availableDays.slice(-Math.max(1, count));
  const wanted =
    typeof only === "string"
      ? parsed.vehicles.filter((item) => item.code === only || item.id === only || item.plate === only).slice(0, 1)
      : only
        ? parsed.vehicles.filter((item) => only.has(item.id))
        : parsed.vehicles;
  const vehicles = wanted.map((item) => ({
    id: item.id,
    plate: item.plate,
    name: `${item.plate} · ${item.name}`,
    days: days.flatMap((day) => {
      const daySegments = item.segments.filter((segment) => segmentTouchesDay(segment, day));
      if (!daySegments.length) return [];
      return [{
        day,
        route: buildRoute(daySegments, day, true),
        stops: markMorningArrival(buildStops(daySegments, day, 40), day, lastKnownBefore(item.segments, day)),
        distanceKm: Number(daySegments.reduce((sum, segment) => sum + segmentKm(segment), 0).toFixed(1))
      }];
    })
  }));
  return { days, vehicles };
}

export async function getRoutePlayback(imei: string, selectedDay: string | null = null) {
  const trace = await getVehicleDayTrace(imei, selectedDay);
  return trace?.route ?? [];
}

/**
 * Trajeto completo de cada veículo do dia (sem o corte do painel), chaveado pelo id do veículo.
 * Usado para medir desvio da programação. Devolve null se não há relatório importado.
 */
export async function loadFullRoutes(day: string): Promise<Map<string, Coordinate[]> | null> {
  const parsed = await getParsed();
  if (!parsed) return null;
  const routes = new Map<string, Coordinate[]>();
  for (const item of parsed.vehicles) {
    const daySegments = item.segments.filter((segment) => segmentTouchesDay(segment, day));
    if (!daySegments.length) continue;
    routes.set(item.id, buildRoute(daySegments, day, true));
  }
  return routes;
}
