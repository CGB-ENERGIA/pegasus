import type { Coordinate, StopPoint, WorkshopOrder } from "../types";
import { workedMinutes } from "./estimated-lunch";
import type { Workday } from "./workday";
import { workshopMinutes } from "./workshop";

/**
 * Resumo da operação de um dia da equipe: tempo andando, paradas por tipo e hora extra estimada.
 * É uma estimativa feita pelo veículo (GPS), não pelo ponto das pessoas.
 */

// ---------------------------------------------------------------------------------------------
// Horário de trabalho. Mude só aqui.
// ---------------------------------------------------------------------------------------------

type Window = readonly [from: string, to: string];
/** Seg a qui. */
const WEEKDAY_WINDOWS: readonly Window[] = [["07:00", "12:00"], ["14:00", "17:30"]];
/** Sexta. */
const FRIDAY_WINDOWS: readonly Window[] = [["07:00", "12:00"], ["14:00", "17:00"]];
const toMinutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
/** Carga do dia: a soma das janelas (8h30 de seg a qui, 8h na sexta). */
const loadOf = (windows: readonly Window[]) => windows.reduce((total, [from, to]) => total + toMinutes(to) - toMinutes(from), 0);
const WEEKDAY_MINUTES = loadOf(WEEKDAY_WINDOWS);
const FRIDAY_MINUTES = loadOf(FRIDAY_WINDOWS);
/** Menor parada que o sistema registra (espelha `STOP_MIN_MINUTES` em `server/trackceo.ts`): abastecimento mais curto não aparece. */
export const MIN_STOP_MINUTES = 15;
/** Até isso por dia não conta como extra; passando, conta tudo (art. 58 da CLT). */
export const OVERTIME_TOLERANCE_MIN = 10;

/** Feriados em que toda a jornada é extra: nacionais e o do Maranhão (28/07). AAAA-MM-DD. */
export const HOLIDAYS: ReadonlySet<string> = new Set([
  "2026-01-01", "2026-04-03", "2026-04-21", "2026-05-01", "2026-07-28", "2026-09-07",
  "2026-10-12", "2026-11-02", "2026-11-15", "2026-11-20", "2026-12-25",
  "2027-01-01", "2027-03-26", "2027-04-21", "2027-05-01", "2027-07-28", "2027-09-07",
  "2027-10-12", "2027-11-02", "2027-11-15", "2027-11-20", "2027-12-25"
]);

/** Minutos que a equipe deve trabalhar no dia (AAAA-MM-DD, calendário de Brasília). */
export function scheduledMinutes(day: string): number {
  if (HOLIDAYS.has(day)) return 0;
  const weekday = new Date(`${day}T12:00:00-03:00`).getUTCDay();
  if (weekday === 0 || weekday === 6) return 0;
  return weekday === 5 ? FRIDAY_MINUTES : WEEKDAY_MINUTES;
}

/** Jornada acima da carga do dia. Até a tolerância, zero. */
export function overtimeMinutes(day: string, workedMinutes: number): number {
  const extra = workedMinutes - scheduledMinutes(day);
  return extra > OVERTIME_TOLERANCE_MIN ? extra : 0;
}

/** O horário em linhas, para a tela explicar exatamente o que a conta usa. */
export function scheduleRows(): Array<{ label: string; windows: string[]; minutes: number }> {
  const show = (windows: readonly Window[]) => windows.map(([from, to]) => `${from}–${to}`);
  return [
    { label: "Segunda a quinta", windows: show(WEEKDAY_WINDOWS), minutes: WEEKDAY_MINUTES },
    { label: "Sexta", windows: show(FRIDAY_WINDOWS), minutes: FRIDAY_MINUTES },
    { label: "Sábado, domingo e feriado", windows: [], minutes: 0 }
  ];
}

// ---------------------------------------------------------------------------------------------
// Um dia
// ---------------------------------------------------------------------------------------------

export interface InsightInput {
  day: string;
  stops: StopPoint[];
  workday: Workday | null;
  distanceKm: number;
  /** Com as OS e o percurso, o silêncio do rastreador na oficina deixa de contar como deslocamento. */
  route?: Coordinate[];
  workshop?: WorkshopOrder[];
}

export interface DayInsight {
  day: string;
  km: number;
  /** Jornada do dia (sem almoço nem descanso); null quando o sistema não achou a jornada. */
  workedMinutes: number | null;
  /** Jornada menos o tempo parado. */
  movingMinutes: number | null;
  fuelStops: number;
  fuelMinutes: number;
  hotelMinutes: number;
  baseMinutes: number;
  supportMinutes: number;
  /** Na oficina, com OS aberta. */
  workshopMinutes: number;
  /** Parado em serviço: o que não é posto, hotel, base nem apoio. */
  fieldMinutes: number;
  lunchMinutes: number;
  /** O almoço é o da regra das 2 horas, dentro de uma parada longa. */
  lunchEstimated: boolean;
  scheduledMinutes: number;
  /** null quando não dá para afirmar (sem jornada ou dia ainda em andamento). */
  overtimeMinutes: number | null;
  inProgress: boolean;
}

const sum = (stops: StopPoint[]) => stops.reduce((total, stop) => total + workedMinutes(stop), 0);

export function insightOfDay(trace: InsightInput): DayInsight {
  const { workday } = trace;
  // As mesmas paradas da rosca "Tempo do dia": fora descanso e almoço.
  const parked = trace.stops.filter((stop) => stop.kind === "stop" && !stop.rest && !stop.meal);
  const fuel = parked.filter((stop) => stop.isFuelStop && stop.durationMinutes > 0);
  const rest1 = parked.filter((stop) => !fuel.includes(stop));
  const hotel = rest1.filter((stop) => stop.isHotelStop);
  const rest2 = rest1.filter((stop) => !hotel.includes(stop));
  const base = rest2.filter((stop) => stop.baseName);
  const rest3 = rest2.filter((stop) => !base.includes(stop));
  const support = rest3.filter((stop) => stop.support);
  const field = rest3.filter((stop) => !support.includes(stop) && !stop.workshop);
  const workshop = workshopMinutes(trace.workshop, workday, trace.stops, trace.route ?? [], Date.now());
  // O que foi oficina sem virar parada no GPS também não foi deslocamento.
  const parkedMinutes = sum(parked.filter((stop) => !stop.workshop)) + workshop;
  const inProgress = Boolean(workday) && workday!.end === null;

  return {
    day: trace.day,
    km: trace.distanceKm,
    workedMinutes: workday ? workday.minutes : null,
    movingMinutes: workday ? Math.max(0, workday.minutes - parkedMinutes) : null,
    fuelStops: fuel.length,
    fuelMinutes: sum(fuel),
    hotelMinutes: sum(hotel),
    baseMinutes: sum(base),
    supportMinutes: sum(support),
    workshopMinutes: workshop,
    fieldMinutes: sum(field),
    lunchMinutes: workday?.lunchMinutes ?? 0,
    lunchEstimated: workday?.lunchEstimated ?? false,
    scheduledMinutes: scheduledMinutes(trace.day),
    overtimeMinutes: workday && !inProgress ? overtimeMinutes(trace.day, workday.minutes) : null,
    inProgress
  };
}

// ---------------------------------------------------------------------------------------------
// O período
// ---------------------------------------------------------------------------------------------

export interface PeriodInsight {
  days: number;
  daysWithWorkday: number;
  inProgressDays: number;
  km: number;
  workedMinutes: number;
  movingMinutes: number;
  /** Parte da jornada gasta andando; null sem nenhuma jornada. */
  movingShare: number | null;
  fuelStops: number;
  fuelMinutes: number;
  hotelMinutes: number;
  baseMinutes: number;
  supportMinutes: number;
  workshopMinutes: number;
  fieldMinutes: number;
  lunchMinutes: number;
  /** Parte do almoço que foi estimada. */
  estimatedLunchMinutes: number;
  /** Soma só dos dias fechados. */
  overtimeMinutes: number;
  overtimeDays: number;
}

export function totalInsights(days: DayInsight[]): PeriodInsight {
  const total: PeriodInsight = {
    days: days.length, daysWithWorkday: 0, inProgressDays: 0, km: 0, workedMinutes: 0, movingMinutes: 0, movingShare: null,
    fuelStops: 0, fuelMinutes: 0, hotelMinutes: 0, baseMinutes: 0, supportMinutes: 0, workshopMinutes: 0, fieldMinutes: 0, lunchMinutes: 0, estimatedLunchMinutes: 0,
    overtimeMinutes: 0, overtimeDays: 0
  };
  for (const day of days) {
    total.km += day.km;
    total.fuelStops += day.fuelStops;
    total.fuelMinutes += day.fuelMinutes;
    total.hotelMinutes += day.hotelMinutes;
    total.baseMinutes += day.baseMinutes;
    total.supportMinutes += day.supportMinutes;
    total.workshopMinutes += day.workshopMinutes;
    total.fieldMinutes += day.fieldMinutes;
    total.lunchMinutes += day.lunchMinutes;
    if (day.lunchEstimated) total.estimatedLunchMinutes += day.lunchMinutes;
    if (day.workedMinutes !== null) {
      total.daysWithWorkday += 1;
      total.workedMinutes += day.workedMinutes;
      total.movingMinutes += day.movingMinutes ?? 0;
    }
    if (day.inProgress) total.inProgressDays += 1;
    if (day.overtimeMinutes !== null) {
      total.overtimeMinutes += day.overtimeMinutes;
      if (day.overtimeMinutes > 0) total.overtimeDays += 1;
    }
  }
  total.movingShare = total.workedMinutes > 0 ? total.movingMinutes / total.workedMinutes : null;
  return total;
}
