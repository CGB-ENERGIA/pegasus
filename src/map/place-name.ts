import placesSeed from "../../data/pois/places-seed.json";
import { distanceMeters } from "./fuel";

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

/** "OLHO D'AGUA DAS CUNHAS" e "Olho d'Água das Cunhãs" são o mesmo lugar. */
const plain = (name: string) => name.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const CENTERS = new Map(PLACES.map(([name, latitude, longitude]) => [plain(name), { latitude, longitude }]));

/** O centro da cidade, pelo nome escrito com ou sem acento; null quando ela não está na lista. */
export const placeCenter = (name: string | null) => (name ? (CENTERS.get(plain(name)) ?? null) : null);
