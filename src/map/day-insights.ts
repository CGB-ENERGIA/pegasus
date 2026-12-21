import type { StopPoint } from "../types";
import type { Workday } from "./workday";

/**
 * Resumo da operação de um dia da equipe: tempo andando, paradas por tipo e hora extra estimada.
 * É uma estimativa feita pelo veículo (GPS), não pelo ponto das pessoas.
 */

// ---------------------------------------------------------------------------------------------
// Horário de trabalho. Mude só aqui.
// ---------------------------------------------------------------------------------------------

/** Seg a qui: 07:00–12:00 e 14:00–17:30. */
const WEEKDAY_MINUTES = 8 * 60 + 30;
/** Sexta: 07:00–12:00 e 14:00–17:00. */
const FRIDAY_MINUTES = 8 * 60;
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

// ---------------------------------------------------------------------------------------------
// Um dia
// ---------------------------------------------------------------------------------------------

export interface InsightInput {
  day: string;
  stops: StopPoint[];
  workday: Workday | null;
  distanceKm: number;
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
  /** Parado em serviço: o que não é posto, hotel, base nem apoio. */
  fieldMinutes: number;
  lunchMinutes: number;
  scheduledMinutes: number;
  /** null quando não dá para afirmar (sem jornada ou dia ainda em andamento). */
  overtimeMinutes: number | null;
  inProgress: boolean;
}

const sum = (stops: StopPoint[]) => stops.reduce((total, stop) => total + Math.max(0, stop.durationMinutes), 0);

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
  const field = rest3.filter((stop) => !support.includes(stop));
  const parkedMinutes = sum(parked);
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
    fieldMinutes: sum(field),
    lunchMinutes: workday?.lunchMinutes ?? 0,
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
  fieldMinutes: number;
  lunchMinutes: number;
  /** Soma só dos dias fechados. */
  overtimeMinutes: number;
  overtimeDays: number;
}

export function totalInsights(days: DayInsight[]): PeriodInsight {
  const total: PeriodInsight = {
    days: days.length, daysWithWorkday: 0, inProgressDays: 0, km: 0, workedMinutes: 0, movingMinutes: 0, movingShare: null,
    fuelStops: 0, fuelMinutes: 0, hotelMinutes: 0, baseMinutes: 0, supportMinutes: 0, fieldMinutes: 0, lunchMinutes: 0,
    overtimeMinutes: 0, overtimeDays: 0
  };
  for (const day of days) {
    total.km += day.km;
    total.fuelStops += day.fuelStops;
    total.fuelMinutes += day.fuelMinutes;
    total.hotelMinutes += day.hotelMinutes;
    total.baseMinutes += day.baseMinutes;
    total.supportMinutes += day.supportMinutes;
    total.fieldMinutes += day.fieldMinutes;
    total.lunchMinutes += day.lunchMinutes;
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
