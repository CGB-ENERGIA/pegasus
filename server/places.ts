import placesSeed from "../data/pois/places-seed.json";
import { distanceMeters } from "../src/map/fuel";

/** [nome, latitude, longitude] */
const PLACES = placesSeed as unknown as Array<[string, number, number]>;
/** Até aqui do centro é a própria cidade. */
const TOWN_KM = 4;
const FAR_KM = 60;

/** Onde fica, para quem conhece a região: "Peritoró" ou "a 7 km de Peritoró"; null sem cidade por perto. */
export function placeName(place: { latitude: number; longitude: number } | null): string | null {
  if (!place) return null;
  let best: { name: string; km: number } | null = null;
  for (const [name, latitude, longitude] of PLACES) {
    const km = distanceMeters(place.latitude, place.longitude, latitude, longitude) / 1000;
    if (!best || km < best.km) best = { name, km };
  }
  if (!best || best.km > FAR_KM) return null;
  return best.km <= TOWN_KM ? best.name : `a ${Math.round(best.km)} km de ${best.name}`;
}
