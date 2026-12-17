import type { Coordinate, StopPoint } from "../types";
import type { Workday } from "./workday";

export interface TimelineItem {
  point: StopPoint;
  role: "start" | "stop" | "end" | "jump" | "rest" | "other";
  /** Número da parada no dia, a partir de 1; null para início, fim e marcações do relatório. */
  number: number | null;
}

function synthetic(kind: "start" | "end", latitude: number, longitude: number, timestamp: number): StopPoint {
  return { index: 0, kind, latitude, longitude, timestamp, durationMinutes: 0, label: "", title: kind === "start" ? "Início" : "Fim" };
}

/**
 * Eventos do percurso na ordem do dia: Início, Ponto 1…N, Fim. O servidor funde o início com a
 * primeira parada quando o carro amanhece parado, e omite o fim quando ele coincide com a última
 * parada; aqui os dois são repostos, pelo GPS do trajeto ou pelas próprias paradas.
 */
export function historyTimeline(points: StopPoint[], route: Coordinate[], workday: Workday | null = null): TimelineItem[] {
  if (workday) return workdayTimeline(points, route, workday);
  const events = points
    .filter((point) => point.kind === "start" || point.kind === "end" || point.kind === "jump" || point.anchor || point.durationMinutes > 0)
    .sort((a, b) => a.timestamp - b.timestamp);
  if (!events.length) return [];

  const start = events.find((point) => point.kind === "start");
  const end = [...events].reverse().find((point) => point.kind === "end");
  const middle = events.filter((point) => point !== start && point !== end);

  const first = events[0];
  const last = events[events.length - 1];
  const gpsFirst = route[0];
  const gpsLast = route[route.length - 1];
  const startPoint =
    start ??
    (gpsFirst && gpsFirst.timestamp <= first.timestamp
      ? synthetic("start", gpsFirst.latitude, gpsFirst.longitude, gpsFirst.timestamp)
      : synthetic("start", first.latitude, first.longitude, first.timestamp));
  const endPoint =
    end ??
    (gpsLast && gpsLast.timestamp >= last.timestamp
      ? synthetic("end", gpsLast.latitude, gpsLast.longitude, gpsLast.timestamp)
      : synthetic("end", last.latitude, last.longitude, last.timestamp + last.durationMinutes * 60_000));

  let number = 0;
  const items = middle.map((point): TimelineItem => {
    if (point.kind === "jump") return { point, role: "jump", number: null };
    if (point.kind === "stop" && !point.anchor) return { point, role: "stop", number: ++number };
    return { point, role: "other", number: null };
  });
  return [{ point: startPoint, role: "start", number: null }, ...items, { point: endPoint, role: "end", number: null }];
}

/**
 * Dá a cada parada de trabalho o número com que ela aparece no histórico ("Ponto 3"), para o mapa
 * usar o mesmo. Descanso, início, fim e saltos de GPS ficam sem número.
 */
export function numberStops(points: StopPoint[]): StopPoint[] {
  const order = points
    .filter((point) => point.kind === "stop" && !point.anchor && !point.rest && point.durationMinutes > 0)
    .sort((a, b) => a.timestamp - b.timestamp);
  const numbers = new Map(order.map((point, index) => [point, String(index + 1)]));
  return points.map((point) => {
    const label = numbers.get(point);
    return label ? { ...point, pointLabel: label } : point;
  });
}

/** Com a jornada calculada, o início e o fim são os dela; o descanso aparece em volta, sem número. */
function workdayTimeline(points: StopPoint[], route: Coordinate[], workday: Workday): TimelineItem[] {
  const events = points
    .filter((point) => point.kind === "jump" || (point.kind === "stop" && (point.anchor || point.durationMinutes > 0)))
    .sort((a, b) => a.timestamp - b.timestamp);
  const near = (timestamp: number) => {
    const candidates = [
      ...points.map((point) => ({ point, at: point.kind === "stop" ? point.timestamp + (point.stayMinutes ?? point.durationMinutes) * 60_000 : point.timestamp })),
      ...points.map((point) => ({ point, at: point.timestamp }))
    ];
    const best = candidates.sort((a, b) => Math.abs(a.at - timestamp) - Math.abs(b.at - timestamp))[0]?.point;
    if (best) return { latitude: best.latitude, longitude: best.longitude };
    const gps = route[0];
    return { latitude: gps?.latitude ?? 0, longitude: gps?.longitude ?? 0 };
  };
  let number = 0;
  const items = events.map((point): TimelineItem => {
    if (point.rest) return { point, role: "rest", number: null };
    if (point.kind === "jump") return { point, role: "jump", number: null };
    if (point.kind === "stop" && !point.anchor) return { point, role: "stop", number: ++number };
    return { point, role: "other", number: null };
  });
  const startAt = near(workday.start);
  items.push({ point: synthetic("start", startAt.latitude, startAt.longitude, workday.start), role: "start", number: null });
  if (workday.end !== null) {
    const endAt = near(workday.end);
    items.push({ point: synthetic("end", endAt.latitude, endAt.longitude, workday.end), role: "end", number: null });
  }
  const order = (item: TimelineItem) => (item.role === "start" ? -0.5 : item.role === "end" ? -0.25 : 0);
  return items.sort((a, b) => a.point.timestamp - b.point.timestamp || order(a) - order(b));
}

/**
 * Chegada e saída de uma parada: "16/12 · 07:22 às 07:53". A data da saída só aparece quando a parada
 * vira o dia. null para o que não é parada com permanência.
 */
export function stopPeriod(point: StopPoint, timeZone?: string): string | null {
  const minutes = point.stayMinutes ?? point.durationMinutes;
  if (point.kind !== "stop" || point.anchor || !(minutes > 0)) return null;
  if (!Number.isFinite(point.timestamp) || point.timestamp <= 0) return null;
  const date = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone });
  const time = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone });
  const left = point.timestamp + minutes * 60_000;
  const arrivedDay = date.format(point.timestamp);
  const leftDay = date.format(left);
  const departure = leftDay === arrivedDay ? time.format(left) : `${leftDay} · ${time.format(left)}`;
  return `${arrivedDay} · ${time.format(point.timestamp)} às ${departure}`;
}
