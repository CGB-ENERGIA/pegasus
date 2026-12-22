import hotelSeed from "../../data/pois/hotels-seed.json";
import type { Coordinate, Hotel, StopPoint } from "../types";
import { annotateStopsWithBases } from "./bases";
import type { DayTrace } from "./day-trace";
import { annotateStopsWithHotels } from "./hotels";
import { markWorkday } from "./workday";

/** Hotéis que a regra conhece: uma lista fixa, porque a do mapa muda com a região que está na tela. */
export const RULE_HOTELS = (Array.isArray(hotelSeed) ? hotelSeed : []) as Hotel[];

export interface RawDay {
  day: string;
  route: Coordinate[];
  stops: StopPoint[];
  distanceKm: number;
}

/**
 * O dia como a prova de retorno o lê. O ranking (servidor) e "Comparar dias" (tela) passam por aqui: marcar as
 * paradas de outro jeito em um dos dois faria uma volta aparecer em uma tela e sumir na outra.
 */
export function ruleTrace({ day, route, stops, distanceKm }: RawDay, hotels: Hotel[] = RULE_HOTELS): DayTrace {
  const annotated = annotateStopsWithBases(annotateStopsWithHotels(stops, hotels), undefined);
  const { workday, stops: marked } = markWorkday(annotated, { day, now: Date.now(), moved: true, route });
  return { day, route, stops: marked, workday, distanceKm };
}
