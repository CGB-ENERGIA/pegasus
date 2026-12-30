import type { StopPoint } from "../types";
import { distanceMeters } from "./fuel";
import { LUNCH_REQUIRED_AFTER_MIN } from "./lunch-rule";
import { foodAt, type TeamPlace } from "./team-places";
import type { Workday } from "./workday";

/**
 * O almoço visto pelos restaurantes da lista das equipes. O dia típico tem duas partes: meia hora no restaurante e, a
 * poucos minutos dali, mais de uma hora parado para descansar. Do começo ao fim são as 2 horas da operação, mas só a
 * parada longa era reconhecida, e o restaurante contava como serviço.
 */
interface MarkedDay {
  workday: Workday | null;
  stops: StopPoint[];
}

const MIN = 60_000;
const HOUR = 60 * MIN;
/** Do restaurante ao descanso, ou o contrário. */
const NEAR_MS = 45 * MIN;
const NEAR_M = 3_000;
/** As duas partes juntas passam pouco de 2 horas; muito mais que isso não é um almoço só. */
const WHOLE_MS = 3 * HOUR;
/** Mais afastadas que isto, uma das paradas não é da hora do almoço. */
const AWAY_MS = 2 * HOUR;
/** Mais curto que isto não vira parada; mais longo, já não é almoço. */
const SHORTEST = 15;
const LONGEST = 150;
/** No restaurante, isto já é um almoço inteiro. */
const WHOLE_LUNCH_MIN = 30;
const FROM = 10.5 * HOUR;
const UNTIL = 14 * HOUR;
/** Ninguém almoça antes de trabalhar isso desde que o turno começou ou voltou do descanso. */
const AFTER = 2 * HOUR;

const endOf = (stop: StopPoint) => stop.timestamp + stop.durationMinutes * MIN;

/** Parada em restaurante que pode ser almoço. Com o cartão, foi abastecer; na obra, na base e na oficina, é outra coisa. */
function eatenAt(stop: StopPoint, places: readonly TeamPlace[]): string | null {
  if (stop.kind !== "stop" || stop.anchor || stop.rest || stop.meal || stop.baseName || stop.workshop || stop.fuelRefillId || stop.plan?.inside) return null;
  if (stop.durationMinutes < SHORTEST || stop.durationMinutes > LONGEST) return null;
  return foodAt(stop, places) ?? null;
}

function addLunch<T extends MarkedDay>(marked: T, workday: Workday, stop: StopPoint, place: string): T {
  const { plan: _plan, ...rest } = stop;
  const meal: StopPoint = { ...rest, meal: true, place, support: false, isFuelStop: false, fuelStationName: null, isHotelStop: false, hotelName: null };
  return {
    ...marked,
    workday: { ...workday, minutes: Math.max(0, workday.minutes - stop.durationMinutes), lunchMinutes: (workday.lunchMinutes ?? 0) + stop.durationMinutes },
    stops: marked.stops.map((item) => (item === stop ? meal : item))
  };
}

/**
 * Junta ao almoço reconhecido a parada no restaurante logo antes ou logo depois, ali perto. Longe dali, se a equipe
 * ficou mais tempo no restaurante do que na outra parada, o almoço foi no restaurante e a outra é serviço.
 */
export function joinRestaurantLunch<T extends MarkedDay>(marked: T, places: readonly TeamPlace[]): T {
  const { workday, stops } = marked;
  const lunch = stops.find((stop) => stop.meal);
  if (!workday || !lunch || foodAt(lunch, places)) return marked;
  let best: { stop: StopPoint; place: string; gap: number } | null = null;
  let instead: { stop: StopPoint; place: string } | null = null;
  for (const stop of stops) {
    const gap = Math.max(stop.timestamp, lunch.timestamp) - Math.min(endOf(stop), endOf(lunch));
    const whole = Math.max(endOf(stop), endOf(lunch)) - Math.min(stop.timestamp, lunch.timestamp);
    const place = eatenAt(stop, places);
    if (!place) continue;
    if (distanceMeters(stop.latitude, stop.longitude, lunch.latitude, lunch.longitude) <= NEAR_M) {
      if (gap <= NEAR_MS && whole <= WHOLE_MS && (!best || gap < best.gap)) best = { stop, place, gap };
    } else if (gap <= AWAY_MS && stop.durationMinutes >= Math.max(WHOLE_LUNCH_MIN, lunch.durationMinutes, instead?.stop.durationMinutes ?? 0)) instead = { stop, place };
  }
  if (best) return addLunch(marked, workday, best.stop, best.place);
  if (!instead) return marked;
  const { lunchMinutes: _lunch, ...open } = workday;
  const withoutIt = { ...marked, stops: stops.map((stop) => (stop === lunch ? { ...stop, meal: false } : stop)) };
  return addLunch(withoutIt, { ...open, minutes: workday.minutes + lunch.durationMinutes }, instead.stop, instead.place);
}

/** No dia que ficou sem almoço nenhum, a parada mais longa num restaurante na hora do almoço. Rode depois da estimativa. */
export function fillRestaurantLunch<T extends MarkedDay>(marked: T, places: readonly TeamPlace[], { day }: { day: string }): T {
  const { workday, stops } = marked;
  if (!workday || workday.lunchMinutes || workday.minutes <= LUNCH_REQUIRED_AFTER_MIN) return marked;
  const midnight = Date.parse(`${day}T00:00:00-03:00`);
  const restEnds = stops.filter((stop) => stop.rest).map((stop) => stop.timestamp + (stop.stayMinutes ?? stop.durationMinutes) * MIN);
  let best: { stop: StopPoint; place: string } | null = null;
  for (const stop of stops) {
    const since = stop.timestamp - midnight;
    if (since < FROM || since > UNTIL || (best && stop.durationMinutes <= best.stop.durationMinutes)) continue;
    const shift = Math.max(workday.start, ...restEnds.filter((end) => end <= stop.timestamp));
    if (stop.timestamp - shift < AFTER) continue;
    const place = eatenAt(stop, places);
    if (place) best = { stop, place };
  }
  return best ? addLunch(marked, workday, best.stop, best.place) : marked;
}
