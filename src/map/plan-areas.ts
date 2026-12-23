import type { PlannedWork, TeamPlan } from "../types";
import { distanceMeters } from "./fuel";
import { iconScale } from "./tornado";

/** Raio mínimo da região de uma obra programada. */
const MIN_RADIUS_M = 3000;
/** Folga além do ponto mais distante da obra, quando o SGPO manda os pontos dela. */
const POINT_MARGIN_M = 500;
const EARTH_RADIUS_M = 6_371_000;
const STEPS = 64;

/** Raio da região de uma obra: o mínimo, ou o bastante para cobrir os pontos dela. */
export function workReachMeters(work: Pick<PlannedWork, "points">, latitude: number, longitude: number): number {
  return work.points.reduce(
    (max, point) => Math.max(max, distanceMeters(latitude, longitude, point.latitude, point.longitude) + POINT_MARGIN_M),
    MIN_RADIUS_M
  );
}

type Properties = Record<string, string | number>;
export interface PlanAreaFeature {
  type: "Feature";
  properties: Properties;
  geometry: { type: "Polygon"; coordinates: Array<Array<[number, number]>> };
}
export interface PlanPointFeature {
  type: "Feature";
  properties: Properties;
  geometry: { type: "Point"; coordinates: [number, number] };
}

export function circle(latitude: number, longitude: number, radiusM: number): Array<[number, number]> {
  const dLat = (radiusM / EARTH_RADIUS_M) * (180 / Math.PI);
  const dLon = dLat / Math.cos((latitude * Math.PI) / 180);
  const ring = Array.from({ length: STEPS }, (_, step): [number, number] => {
    const angle = (step / STEPS) * 2 * Math.PI;
    return [longitude + dLon * Math.cos(angle), latitude + dLat * Math.sin(angle)];
  });
  ring.push(ring[0]);
  return ring;
}

/**
 * O que a camada Programação desenha. Sem veículo escolhido: o raio de cada obra das equipes cujos
 * veículos estão no mapa. Com veículo escolhido: só o raio das obras dele, com o número da ordem do dia.
 */
export function planFeatures(teams: TeamPlan[], vehicleIds: ReadonlySet<string>, selectedId: string | null) {
  const areas: PlanAreaFeature[] = [];
  const points: PlanPointFeature[] = [];
  for (const team of teams) {
    if (team.vehicleId === null) continue;
    if (selectedId ? team.vehicleId !== selectedId : !vehicleIds.has(team.vehicleId)) continue;
    for (const work of team.works) {
      const { latitude, longitude } = work;
      if (work.suspect || latitude === null || longitude === null || !Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
      if (latitude === 0 && longitude === 0) continue;
      const reach = workReachMeters(work, latitude, longitude);
      const properties: Properties = {
        order: work.order,
        time: work.time ?? "",
        status: work.status,
        city: work.city ?? "",
        pep: work.pep ?? "",
        note: work.note ?? "",
        team: team.prefix,
        selected: selectedId ? 1 : 0,
        estimated: work.estimated ? 1 : 0,
        latitude,
        longitude,
        reach
      };
      areas.push({ type: "Feature", properties, geometry: { type: "Polygon", coordinates: [circle(latitude, longitude, reach)] } });
      if (selectedId) points.push({ type: "Feature", properties, geometry: { type: "Point", coordinates: [longitude, latitude] } });
    }
  }
  return { areas, points };
}

/** Onde desenhar o redemoinho: um por lugar, com o maior raio, mesmo que várias equipes estejam na mesma obra. */
export function planSwirls(areas: PlanAreaFeature[]) {
  const places = new Map<string, { latitude: number; longitude: number; reach: number }>();
  for (const { properties } of areas) {
    const place = { latitude: Number(properties.latitude), longitude: Number(properties.longitude), reach: Number(properties.reach) };
    const key = `${place.latitude.toFixed(3)},${place.longitude.toFixed(3)}`;
    const known = places.get(key);
    if (!known || known.reach < place.reach) places.set(key, place);
  }
  return [...places.values()].map(({ latitude, longitude, reach }) => ({
    type: "Feature" as const,
    properties: { scale: iconScale(reach, latitude) },
    geometry: { type: "Point" as const, coordinates: [longitude, latitude] as [number, number] }
  }));
}
