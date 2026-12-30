import type { Hotel, StopPoint } from "../types";
import { distanceMeters } from "./fuel";
import { TEAM_HOTEL_M } from "./hotels";

/**
 * Hotéis e lugares de alimentação que as equipes usam, conferidos um a um. A lista diz onde as equipes dormem: fica
 * no armazenamento privado e só chega a quem está logado. Nunca no código, que é público.
 */
export interface TeamPlace {
  name: string;
  kind: "hotel" | "food";
  latitude: number;
  longitude: number;
}

/** O carro para na porta do restaurante; no hotel, às vezes na rua ao lado. */
const FOOD_M = 80;

function closest(at: { latitude: number; longitude: number }, places: readonly TeamPlace[], reach: (place: TeamPlace) => number): string | undefined {
  let best: { name: string; meters: number } | null = null;
  for (const place of places) {
    const meters = distanceMeters(at.latitude, at.longitude, place.latitude, place.longitude);
    if (meters <= reach(place) && (!best || meters < best.meters)) best = { name: place.name, meters };
  }
  return best?.name;
}

/** O restaurante da lista em que a parada foi feita. */
export const foodAt = (at: { latitude: number; longitude: number }, places: readonly TeamPlace[]) => closest(at, places, ({ kind }) => (kind === "food" ? FOOD_M : -1));

/** Dá nome ao almoço e ao descanso. A parada de serviço ao lado de um restaurante continua sendo serviço. */
export function nameStops(stops: StopPoint[], places: readonly TeamPlace[]): StopPoint[] {
  if (!places.length) return stops;
  return stops.map((stop) => {
    if (stop.kind !== "stop" || stop.baseName || stop.workshop || (!stop.meal && !stop.rest)) return stop;
    const place = closest(stop, places, ({ kind }) => (stop.meal ? FOOD_M : kind === "hotel" ? TEAM_HOTEL_M : -1));
    return place ? { ...stop, place } : stop;
  });
}

/** Os hotéis da equipe na frente dos do mapa; o mesmo hotel não aparece duas vezes. */
export function mergeHotels(hotels: readonly Hotel[], places: readonly TeamPlace[]): Hotel[] {
  const own = places
    .filter(({ kind }) => kind === "hotel")
    .map(({ name, latitude, longitude }): Hotel => ({ id: `equipe-${latitude},${longitude}`, name, brand: "Hotel usado pelas equipes", team: true, latitude, longitude }));
  return [...own, ...hotels.filter((hotel) => !own.some((known) => distanceMeters(known.latitude, known.longitude, hotel.latitude, hotel.longitude) <= TEAM_HOTEL_M))];
}
