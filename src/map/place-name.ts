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
const NAMES = new Map(PLACES.map(([name]) => [plain(name), name]));
/** "SAO MATEUS DO MARANHAO", como o SGPO escreve, vira "São Mateus do Maranhão"; o que não está na lista só perde as maiúsculas. */
export const cityLabel = (name: string) =>
  NAMES.get(plain(name)) ??
  NAMES.get(`${plain(name)}DOMARANHAO`) ??
  name
    .trim()
    .toLocaleLowerCase("pt-BR")
    .replace(/(^|\s)(?!(?:d[aeo]s?|e)\s)(\S)/g, (_, space: string, letter: string) => space + letter.toLocaleUpperCase("pt-BR"));

const CENTERS = new Map(PLACES.map(([name, latitude, longitude]) => [plain(name), { latitude, longitude }]));

/** O centro da cidade, pelo nome escrito com ou sem acento; null quando ela não está na lista. */
export const placeCenter = (name: string | null) => (name ? (CENTERS.get(plain(name)) ?? CENTERS.get(`${plain(name)}DOMARANHAO`) ?? null) : null);
