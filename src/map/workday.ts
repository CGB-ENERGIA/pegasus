import type { Coordinate, StopPoint } from "../types";
import { distanceMeters } from "./fuel";

/**
 * Jornada da equipe num dia: começa quando o veículo sai de onde dormiu e termina quando chega
 * para dormir de novo. O que fica fora disso é descanso, não parada de trabalho. Turno que vira
 * a noite é contado em cada dia pelo que aconteceu nele, com o descanso longo no meio descontado.
 */
export interface Workday {
  start: number;
  /** null = ainda em andamento (dia de hoje, sem chegada para dormir). */
  end: number | null;
  /** Duração da jornada, sem o descanso no meio dela e sem o almoço. */
  minutes: number;
  /** Almoço descontado da jornada, em minutos; ausente quando nenhuma parada foi reconhecida. */
  lunchMinutes?: number;
  /** O almoço não foi visto: são as 2 horas da regra, dentro de uma parada longa. */
  lunchEstimated?: boolean;
  /** A jornada começa no primeiro sinal do dia, com o veículo chegando a um lugar onde não dormiu. */
  arrived?: boolean;
  /** O veículo já estava rodando na virada do dia: é a continuação do turno de ontem. */
  carried?: boolean;
  /** O veículo segue rodando depois da meia-noite: o turno continua no dia seguinte. */
  continues?: boolean;
}

export interface WorkdayContext {
  /** Dia no calendário de Brasília, AAAA-MM-DD. */
  day: string;
  now: number;
  moved: boolean;
  route: Coordinate[];
}

const MIN = 60_000;
const HOUR = 60 * MIN;
/** Raio para considerar que são o mesmo lugar (GPS parado oscila). */
const SAME_PLACE_M = 400;
/** Parada que pega a madrugada e dura isso é sono. */
const NIGHT_REST_MIN = 180;
/** Parada no fim do dia que dura isso é o pernoite. */
const OVERNIGHT_MIN = 240;
/** Antes disso ninguém "chegou para dormir". */
const EARLIEST_END_HOUR = 15;
/** Depois de chegar, uma saída de até esse tempo (jantar) não reabre a jornada. */
const EVENING_OUTING_MAX = 2 * HOUR;
/** Hoje, ficar parado esse tempo à noite já fecha a jornada. */
const SETTLED_TODAY = 90 * MIN;
/** Almoço: uma parada que começa nessa janela e tem essa duração. Mais longa que isso é serviço. */
const LUNCH_FROM = 10.5 * HOUR;
const LUNCH_UNTIL = 14 * HOUR;
const LUNCH_MIN = 30;
const LUNCH_MAX = 150;
/** Jornada até isso não tem intervalo de almoço obrigatório (CLT, art. 71). */
const LUNCH_ABOVE_MIN = 6 * 60;
/** Ninguém almoça antes de trabalhar isso desde que o turno começou (ou voltou do descanso). */
const LUNCH_AFTER = 2 * HOUR;
/** Rodando na virada: o primeiro sinal é desta janela em volta da meia-noite, sem descanso longo antes. */
const CARRIED_BEFORE = 3 * HOUR;
const CARRIED_AFTER = 30 * MIN;
/** Terminar nesta folga antes da meia-noite, sem estar parado, é turno que continua. */
const CONTINUES_WITHIN = 30 * MIN;
/** Ponto de apoio: parada tão perto assim do lugar onde a equipe descansa, no meio do turno. */
const SUPPORT_M = 250;
const SUPPORT_MIN = 15;

const samePlace = (a: StopPoint, b: StopPoint) => distanceMeters(a.latitude, a.longitude, b.latitude, b.longitude) <= SAME_PLACE_M;
const leftAt = (stop: StopPoint) => stop.timestamp + (stop.stayMinutes ?? stop.durationMinutes) * MIN;
const isStay = (stop: StopPoint) => stop.kind === "stop" && !stop.anchor && stop.durationMinutes > 0;

export function markWorkday(input: StopPoint[], context: WorkdayContext): { workday: Workday | null; stops: StopPoint[] } {
  const dayStart = Date.parse(`${context.day}T00:00:00-03:00`);
  const dayEnd = dayStart + 24 * HOUR;
  const isToday = context.now >= dayStart && context.now < dayEnd;
  const stays = input.filter(isStay).sort((a, b) => a.timestamp - b.timestamp);
  const startPoint = input.find((point) => point.kind === "start");
  const endPoint = [...input].reverse().find((point) => point.kind === "end");

  if (!context.moved) {
    return { workday: null, stops: input.map((stop) => (isStay(stop) ? { ...stop, rest: true } : stop)) };
  }

  // O primeiro sinal do dia: o início, ou a primeira parada quando o início já veio colado nela.
  const firstSignal = input
    .filter((point) => point.kind === "start" || isStay(point))
    .sort((a, b) => a.timestamp - b.timestamp)[0];
  const arrived = Boolean(firstSignal?.sleptElsewhere);
  const carried =
    !arrived &&
    Boolean(startPoint) &&
    firstSignal === startPoint &&
    startPoint!.timestamp > dayStart - CARRIED_BEFORE &&
    startPoint!.timestamp <= dayStart + CARRIED_AFTER;

  // Início: a saída do lugar onde amanheceu (encadeia manobras no mesmo lugar, até o meio-dia).
  let start: number | null = null;
  const first = stays[0];
  const origin = startPoint ?? first;
  if (arrived && firstSignal) {
    start = firstSignal.timestamp;
  } else if (carried) {
    start = Math.max(startPoint!.timestamp, dayStart);
  } else if (first && origin && samePlace(first, origin) && leftAt(first) > dayStart && first.timestamp < dayStart + 12 * HOUR && first.timestamp - origin.timestamp < 30 * MIN) {
    start = leftAt(first);
    for (const stay of stays.slice(1)) {
      if (samePlace(stay, first) && stay.timestamp - start < 30 * MIN && stay.timestamp < dayStart + 12 * HOUR) start = leftAt(stay);
      else break;
    }
  }
  if (start === null) {
    const moving = context.route.find((point) => (point.speed || 0) >= 5 && point.timestamp >= dayStart);
    // A rota resumida pode ter perdido a manhã: movimento depois da primeira parada não é o início.
    const trusted = moving && (!first || moving.timestamp <= first.timestamp) ? moving.timestamp : null;
    // Sem movimento confiável: o primeiro sinal do dia. Se o "início" é de dias atrás (parado por dias),
    // o dia só começa quando a rota passa a ter pontos.
    const firstRoute = context.route.find((point) => point.timestamp >= dayStart)?.timestamp ?? null;
    const anchor = startPoint && startPoint.timestamp >= dayStart ? startPoint.timestamp : firstRoute;
    start = trusted ?? anchor ?? first?.timestamp ?? null;
  }
  if (start === null) return { workday: null, stops: input };
  const startedAt = Math.max(start, dayStart);

  // Fim: a chegada ao lugar onde vai dormir.
  const after = stays.filter((stay) => stay.timestamp >= startedAt);
  const evening = dayStart + EARLIEST_END_HOUR * HOUR;
  const last = after[after.length - 1];
  // O fim do relatório traz a hora em que a última parada terminou; a chegada é quando ela começou.
  const endAt = endPoint ? { ...endPoint, timestamp: endPoint.timestamp - Math.max(0, endPoint.durationMinutes) * MIN } : null;
  let arrival: StopPoint | null =
    after.find((stay) => stay.timestamp >= evening && (stay.stayMinutes ?? stay.durationMinutes) >= OVERNIGHT_MIN) ??
    // Parada longa que atravessa o fim do dia encerra a jornada onde começou, a qualquer hora.
    after.find((stay) => leftAt(stay) >= dayEnd && (stay.stayMinutes ?? stay.durationMinutes) >= NIGHT_REST_MIN) ??
    null;
  if (!arrival && endAt && endAt.timestamp >= evening && (!last || endAt.timestamp >= leftAt(last)) && (!isToday || context.now - endAt.timestamp >= SETTLED_TODAY)) {
    arrival = endAt;
  }
  if (!arrival && last && last.timestamp >= evening && (!isToday || context.now - last.timestamp >= SETTLED_TODAY)) {
    arrival = last;
  }

  let end: number | null = null;
  if (arrival) {
    const bed = arrival;
    end = bed.timestamp;
    // Jantar: se já tinha chegado a esse lugar e só deu uma saída curta, vale a primeira chegada.
    for (const stay of after) {
      if (stay.timestamp < dayStart + 16 * HOUR || stay.timestamp >= bed.timestamp || !samePlace(stay, bed)) continue;
      if (bed.timestamp - leftAt(stay) <= EVENING_OUTING_MAX) {
        end = stay.timestamp;
        break;
      }
    }
  } else if (!isToday) {
    const lastGps = endAt ? 0 : (context.route[context.route.length - 1]?.timestamp ?? 0);
    end = Math.max(startedAt, last ? Math.min(leftAt(last), dayEnd) : 0, endAt?.timestamp ?? 0, lastGps);
  }
  // Ainda rodando perto da meia-noite: o turno segue no dia seguinte e este dia fecha às 24h.
  const finalStay = arrival && arrival.kind === "stop" ? (arrival.stayMinutes ?? arrival.durationMinutes) : 0;
  const continues = end !== null && end >= dayEnd - CONTINUES_WITHIN && finalStay < NIGHT_REST_MIN;
  if (end !== null) end = continues ? dayEnd : Math.min(end, dayEnd);

  const nightEnd = dayStart + 5 * HOUR;
  const isNightSleep = (stay: StopPoint) =>
    (stay.stayMinutes ?? stay.durationMinutes) >= NIGHT_REST_MIN && stay.timestamp < nightEnd && leftAt(stay) > dayStart;

  let midRest = 0;
  const restEnds: number[] = [];
  const marked = input.map((stop): StopPoint => {
    if (!isStay(stop)) return stop;
    const outside = leftAt(stop) <= startedAt || (end !== null && stop.timestamp >= end);
    if (outside) return { ...stop, rest: true };
    if (isNightSleep(stop)) {
      midRest += Math.min(leftAt(stop), end ?? context.now) - Math.max(stop.timestamp, startedAt);
      restEnds.push(leftAt(stop));
      return { ...stop, rest: true };
    }
    return stop;
  });

  const until = end ?? Math.min(context.now, dayEnd);

  // Um almoço por dia: a parada no hotel, se houver; senão, a mais longa da janela.
  let lunch: StopPoint | null = null;
  if ((until - startedAt - midRest) / MIN > LUNCH_ABOVE_MIN) {
    for (const stop of marked) {
      if (!isStay(stop) || stop.rest || stop.isFuelStop) continue;
      const since = stop.timestamp - dayStart;
      if (since < LUNCH_FROM || since > LUNCH_UNTIL) continue;
      if (stop.durationMinutes < LUNCH_MIN || stop.durationMinutes > LUNCH_MAX) continue;
      // Só vale depois de umas horas de trabalho no turno, contadas desde a volta do último descanso.
      const blockStart = Math.max(startedAt, ...restEnds.filter((end) => end <= stop.timestamp));
      if (stop.timestamp - blockStart < LUNCH_AFTER) continue;
      if (!lunch || (stop.isHotelStop && !lunch.isHotelStop) || (Boolean(stop.isHotelStop) === Boolean(lunch.isHotelStop) && stop.durationMinutes > lunch.durationMinutes)) lunch = stop;
    }
  }
  const lunchMinutes = lunch ? lunch.durationMinutes : 0;
  // Ponto de apoio: parada no meio do turno no lugar onde a equipe descansa não é serviço de campo.
  const restPlaces = marked.filter((stop) => stop.rest && (stop.stayMinutes ?? stop.durationMinutes) >= NIGHT_REST_MIN);
  const stops = marked.map((stop): StopPoint => {
    if (stop === lunch) return { ...stop, meal: true };
    if (!isStay(stop) || stop.rest || stop.isFuelStop || stop.isHotelStop || stop.baseName || stop.durationMinutes < SUPPORT_MIN) return stop;
    const atRestPlace = restPlaces.some((place) => distanceMeters(place.latitude, place.longitude, stop.latitude, stop.longitude) <= SUPPORT_M);
    return atRestPlace ? { ...stop, support: true } : stop;
  });
  return {
    workday: {
      start: startedAt,
      end,
      minutes: Math.max(0, Math.round((until - startedAt - midRest) / MIN) - lunchMinutes),
      ...(lunchMinutes ? { lunchMinutes } : {}),
      ...(arrived ? { arrived } : {}),
      ...(carried ? { carried } : {}),
      ...(continues ? { continues } : {})
    },
    stops
  };
}

/** Horas e minutos da jornada: "10h37". */
export function formatWorkdayDuration(minutes: number) {
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`;
}
