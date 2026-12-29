import type { PlannedWork, StopPoint } from "../types";
import { distanceMeters } from "./fuel";
import { placeCenter } from "./place-name";
import { workReachMeters } from "./plan-areas";

/**
 * Onde foi a emergência (EME) que o SGPO manda sem local: nos pontos (PG) dela, quando vieram, ou onde o
 * carro mais ficou parado no dia. O segundo caso é uma estimativa, só para ver no mapa e no cartão: não entra na conta de "na programação" nem no
 * desvio, senão a parada confirmaria a si mesma.
 */

/** Paradas a até isto uma da outra são o mesmo lugar, e o tempo delas soma. */
const SAME_PLACE_M = 200;
/** Até aqui do centro ainda é a cidade. */
const SAME_CITY_M = 10_000;

type Place = { latitude: number; longitude: number };
interface Spot extends Place {
  minutes: number;
  longest: number;
}

const meters = (a: Place, b: Place) => distanceMeters(a.latitude, a.longitude, b.latitude, b.longitude);
const isEme = (work: PlannedWork) => work.category?.toLowerCase() === "eme" || /^EME$/i.test(work.pep?.trim() ?? "");
const placeOf = (work: PlannedWork): Place | null => (work.latitude !== null && work.longitude !== null && !work.suspect ? { latitude: work.latitude, longitude: work.longitude } : null);
/** EME que o mapa não mostraria. */
export const isLostEme = (work: PlannedWork) => isEme(work) && (work.latitude === null || work.longitude === null);
/** Nem os pontos dela vieram: só as paradas do carro dizem onde foi. */
export const needsEstimate = (work: PlannedWork) => isLostEme(work) && !work.points.length;

const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const onPoints = (work: PlannedWork): PlannedWork =>
  isLostEme(work) && work.points.length
    ? { ...work, latitude: average(work.points.map((point) => point.latitude)), longitude: average(work.points.map((point) => point.longitude)) }
    : work;

/** Lugares onde o carro ficou, do mais demorado para o menos. */
function spotsOf(stops: StopPoint[]): Spot[] {
  const spots: Spot[] = [];
  for (const stop of stops) {
    const known = spots.find((spot) => meters(spot, stop) <= SAME_PLACE_M);
    if (!known) {
      spots.push({ latitude: stop.latitude, longitude: stop.longitude, minutes: stop.durationMinutes, longest: stop.durationMinutes });
      continue;
    }
    known.minutes += stop.durationMinutes;
    if (stop.durationMinutes > known.longest) Object.assign(known, { latitude: stop.latitude, longitude: stop.longitude, longest: stop.durationMinutes });
  }
  return spots.sort((a, b) => b.minutes - a.minutes);
}

/**
 * Com mais de uma obra no dia, cada lugar é da obra mais próxima (pelo local dela ou, sem ele, pela
 * cidade), e a EME fica com o mais demorado dos seus. Sem nenhum, continua sem local.
 */
export function estimateLocations(given: PlannedWork[], stops: readonly StopPoint[]): PlannedWork[] {
  if (!given.some(isLostEme)) return given;
  const works = given.map(onPoints);
  if (!works.some(needsEstimate)) return works;
  const parked = stops.filter((stop) => stop.kind === "stop" && !stop.anchor && !stop.brief && stop.durationMinutes > 0 && !stop.rest && !stop.meal && !stop.support && !stop.baseName && !stop.workshop);
  const beside = (stop: StopPoint) => Boolean(stop.isFuelStop || stop.isHotelStop);
  const targets = works.map((work) => ({ work, open: needsEstimate(work), at: placeOf(work) ?? placeCenter(work.city), city: placeCenter(work.city) }));
  const chosen = new Map<number, Spot>();
  const waiting = (target: (typeof targets)[number]) => target.open && !chosen.has(target.work.id);

  // Perto de posto ou hotel é a segunda opção: em cidade pequena, quase tudo fica perto de um.
  for (const spots of [spotsOf(parked.filter((stop) => !beside(stop))), spotsOf(parked.filter(beside))]) {
    const free = spots.filter((spot) => !works.some((work) => {
      const place = placeOf(work);
      return place !== null && meters(place, spot) <= workReachMeters(work, place.latitude, place.longitude);
    }));
    const left = free.filter((spot) => {
      const nearest = targets
        .filter((target) => target.at !== null)
        .map((target) => ({ target, distance: meters(target.at!, spot) }))
        .sort((a, b) => a.distance - b.distance || Number(waiting(b.target)) - Number(waiting(a.target)))[0]?.target;
      if (!nearest || !waiting(nearest)) return true;
      chosen.set(nearest.work.id, spot);
      return false;
    });
    // Sem saber onde fica a cidade dela, a EME leva a maior parada que não é da cidade de outra obra.
    const loose = left.filter((spot) => !targets.some((target) => target.at !== null && meters(target.at, spot) <= SAME_CITY_M));
    for (const target of targets) if (waiting(target) && target.at === null && loose.length) chosen.set(target.work.id, loose.shift()!);
  }
  if (!chosen.size) return works;

  return targets.map(({ work, city }) => {
    const spot = chosen.get(work.id);
    if (!spot) return work;
    return { ...work, latitude: spot.latitude, longitude: spot.longitude, estimated: { minutes: spot.minutes, cityKm: city ? meters(city, spot) / 1000 : null } };
  });
}
