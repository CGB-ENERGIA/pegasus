import type { Coordinate, StopPoint } from "../types";
import { distanceMeters } from "./fuel";

const MOVE_METERS = 40;

export interface PlaybackPose {
  latitude: number;
  longitude: number;
  timestamp: number;
  speed: number;
  moving: boolean;
}

interface PlaybackLeg {
  from: Coordinate;
  to: Coordinate;
  weight: number;
  kind: "drive" | "dwell" | "jump";
}

function validCoordinate(latitude: number, longitude: number) {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180 &&
    !(latitude === 0 && longitude === 0)
  );
}

/** Mantém o corredor do GPS e tira pontos colados ou idas-e-voltas curtas. */
export function readableRoute(route: Coordinate[]): Coordinate[] {
  const valid = route.filter((point) => validCoordinate(point.latitude, point.longitude));
  if (valid.length < 2) return valid;

  const spaced: Coordinate[] = [valid[0]];
  for (let index = 1; index < valid.length; index += 1) {
    const point = valid[index];
    const previous = spaced[spaced.length - 1];
    const gap = distanceMeters(
      previous.latitude,
      previous.longitude,
      point.latitude,
      point.longitude
    );
    if (gap < 40 && index < valid.length - 1 && !point.gapBefore) continue;
    spaced.push(point.gapBefore ? { ...point } : point);
  }

  const cleaned: Coordinate[] = [];
  for (let index = 0; index < spaced.length; index += 1) {
    const point = spaced[index];
    const previous = cleaned[cleaned.length - 1];
    const next = spaced[index + 1];
    if (previous && next) {
      const spur = distanceMeters(
        previous.latitude,
        previous.longitude,
        point.latitude,
        point.longitude
      );
      const back = distanceMeters(
        previous.latitude,
        previous.longitude,
        next.latitude,
        next.longitude
      );
      if (spur >= 90 && back <= 55 && !point.gapBefore && !next.gapBefore) continue;
    }
    cleaned.push(point);
  }

  return cleaned.length >= 2 ? cleaned : valid;
}

function legsOf(route: Coordinate[]): PlaybackLeg[] {
  const legs: PlaybackLeg[] = [];
  for (let index = 1; index < route.length; index += 1) {
    const from = route[index - 1];
    const to = route[index];
    const meters = distanceMeters(from.latitude, from.longitude, to.latitude, to.longitude);
    const kind = to.gapBefore ? "jump" : meters >= MOVE_METERS ? "drive" : "dwell";
    const weight =
      kind === "drive" ? Math.max(1, meters / 1000) : kind === "jump" ? 0.35 : 0.28;
    legs.push({ from, to, weight, kind });
  }
  return legs;
}

function totalWeight(legs: PlaybackLeg[]) {
  return legs.reduce((sum, leg) => sum + leg.weight, 0);
}

function poseAt(leg: PlaybackLeg, local: number): PlaybackPose {
  const clamped = Math.min(1, Math.max(0, local));
  const timestamp = leg.from.timestamp + (leg.to.timestamp - leg.from.timestamp) * clamped;
  if (leg.kind === "jump") {
    const arrived = clamped >= 1;
    const point = arrived ? leg.to : leg.from;
    return {
      latitude: point.latitude,
      longitude: point.longitude,
      timestamp: arrived ? leg.to.timestamp : leg.from.timestamp,
      speed: point.speed,
      moving: false
    };
  }
  if (leg.kind === "dwell") {
    return {
      latitude: leg.to.latitude,
      longitude: leg.to.longitude,
      timestamp,
      speed: 0,
      moving: false
    };
  }
  return {
    latitude: leg.from.latitude + (leg.to.latitude - leg.from.latitude) * clamped,
    longitude: leg.from.longitude + (leg.to.longitude - leg.from.longitude) * clamped,
    timestamp,
    speed: leg.to.speed,
    // Parado num ponto escolhido, a conta pode ficar um fio antes do fim do trecho.
    moving: clamped < 1 - 1e-6
  };
}

function locate(route: Coordinate[], progress: number) {
  const legs = legsOf(route);
  const total = totalWeight(legs);
  if (!route.length) return null;
  if (route.length === 1 || progress <= 0 || total <= 0) {
    return { pose: poseAt({ from: route[0], to: route[0], weight: 1, kind: "dwell" }, 0), legIndex: 0, local: 0, legs };
  }
  if (progress >= 1) {
    const last = route[route.length - 1];
    return {
      pose: {
        latitude: last.latitude,
        longitude: last.longitude,
        timestamp: last.timestamp,
        speed: last.speed,
        moving: false
      },
      legIndex: Math.max(0, legs.length - 1),
      local: 1,
      legs
    };
  }

  let remaining = progress * total;
  for (let index = 0; index < legs.length; index += 1) {
    const leg = legs[index];
    if (remaining <= leg.weight || index === legs.length - 1) {
      const local = leg.weight <= 0 ? 1 : remaining / leg.weight;
      return { pose: poseAt(leg, local), legIndex: index, local, legs };
    }
    remaining -= leg.weight;
  }
  const last = route[route.length - 1];
  return {
    pose: {
      latitude: last.latitude,
      longitude: last.longitude,
      timestamp: last.timestamp,
      speed: last.speed,
      moving: false
    },
    legIndex: legs.length - 1,
    local: 1,
    legs
  };
}

/** Posição do carro na reprodução. O tempo de tela segue o deslocamento, não a duração da parada. */
export function pointAtPlayback(route: Coordinate[], progress: number): PlaybackPose | null {
  return locate(route, progress)?.pose ?? null;
}

export function routeUntilPlayback(route: Coordinate[], progress: number): Coordinate[] {
  if (route.length < 2 || progress <= 0) return [];
  if (progress >= 1) return route;
  const located = locate(route, progress);
  if (!located) return [];

  const kept: Coordinate[] = [route[0]];
  for (let index = 0; index < located.legIndex; index += 1) {
    kept.push(route[index + 1]);
  }
  const leg = located.legs[located.legIndex];
  if (leg && leg.kind !== "jump") {
    kept.push({
      latitude: located.pose.latitude,
      longitude: located.pose.longitude,
      timestamp: located.pose.timestamp,
      speed: located.pose.speed
    });
  } else if (leg?.kind === "jump" && located.local >= 1) {
    kept.push(leg.to);
  }
  return kept;
}

/** O percurso só entre dois momentos da reprodução. */
export function routeBetween(route: Coordinate[], from: number, to: number): Coordinate[] {
  const until = routeUntilPlayback(route, to);
  if (from <= 0) return until;
  const start = to > from ? locate(route, from) : null;
  if (!start) return [];
  const { latitude, longitude, timestamp, speed } = start.pose;
  // Quem começa no fim exato de um trecho já está no ponto seguinte: ele não entra duas vezes.
  const rest = until.slice(start.legIndex + (start.local > 1 - 1e-6 ? 2 : 1));
  return [{ latitude, longitude, timestamp, speed }, ...rest];
}

/** Converte um horário do relatório no progresso visual da reprodução. */
export function progressAtTimestamp(route: Coordinate[], timestamp: number) {
  if (route.length < 2) return 1;
  if (timestamp <= route[0].timestamp) return 0;
  if (timestamp >= route[route.length - 1].timestamp) return 1;

  const legs = legsOf(route);
  const total = totalWeight(legs);
  if (total <= 0) return 1;

  let passed = 0;
  for (const leg of legs) {
    if (timestamp < leg.to.timestamp) {
      const span = leg.to.timestamp - leg.from.timestamp;
      const local = span <= 0 ? 0 : (timestamp - leg.from.timestamp) / span;
      return Math.min(1, Math.max(0, (passed + leg.weight * Math.min(1, Math.max(0, local))) / total));
    }
    passed += leg.weight;
    if (timestamp === leg.to.timestamp) {
      return Math.min(1, passed / total);
    }
  }
  return 1;
}

/** Até aqui o carro está "no ponto". */
const AT_STOP_M = 300;

/**
 * O progresso em que o carro está num ponto do percurso. Vale o horário da chegada; quando ele deixa
 * o carro longe (registros com o mesmo horário, como nos saltos de GPS), vale o registro mais perto
 * do ponto naquele intervalo.
 */
export function progressAtStop(route: Coordinate[], stop: Pick<StopPoint, "latitude" | "longitude" | "timestamp" | "durationMinutes">) {
  const byTime = progressAtTimestamp(route, stop.timestamp);
  const away = (point: { latitude: number; longitude: number } | null) => (point ? distanceMeters(point.latitude, point.longitude, stop.latitude, stop.longitude) : Infinity);
  if (route.length < 2 || away(pointAtPlayback(route, byTime)) <= AT_STOP_M) return byTime;

  const until = stop.timestamp + Math.max(1, stop.durationMinutes) * 60_000;
  let best = -1;
  route.forEach((point, index) => {
    if (point.timestamp < stop.timestamp - 60_000 || point.timestamp > until) return;
    if (best < 0 || away(point) < away(route[best])) best = index;
  });
  if (best < 0 || away(route[best]) > AT_STOP_M) return byTime;
  if (best === route.length - 1) return 1;
  const legs = legsOf(route);
  // Um fio além da chegada: no fim exato de um salto o carro ainda contaria como antes dele.
  return Math.min(1, totalWeight(legs.slice(0, best)) / totalWeight(legs) + 1e-9);
}
