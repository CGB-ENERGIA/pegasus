import type { RepetitionEntry, RepetitionRegion, RepetitionSort } from "./repetition-rank";

/** O que a página de Repetição de região calcula a partir do ranking: custo, bases, dias e escolhas guardadas. */

export const PERIODS = [3, 5, 7, 14] as const;
export const MIN_KM_OPTIONS = [30, 50, 80, 100] as const;
const SORTS: readonly RepetitionSort[] = ["days", "run", "km"];

export interface HotelVerdict {
  /** Custo de todos os km entre a base e o local. */
  kmCost: number;
  /** A partir de quantos km de ida e volta a diária sai mais barata. */
  breakEvenKm: number;
  /** Voltas em que a diária sairia mais barata, e quanto a menos nelas. */
  nights: number;
  saving: number;
}

/** Compara cada volta com uma diária. Precisa dos dois custos; sem eles não há o que dizer. */
export function hotelVerdict(entries: readonly RepetitionEntry[], perKm: number, nightly: number): HotelVerdict | null {
  if (!(perKm > 0) || !(nightly > 0)) return null;
  let [kmCost, nights, saving] = [0, 0, 0];
  for (const { pairs } of entries)
    for (const { shuttleKm } of pairs) {
      const cost = shuttleKm * perKm;
      kmCost += cost;
      if (cost <= nightly) continue;
      nights += 1;
      saving += cost - nightly;
    }
  return { kmCost, breakEvenKm: Math.round(nightly / perKm), nights, saving };
}

export interface BaseTotal {
  base: string;
  teams: number;
  km: number;
}

export function baseTotals(entries: readonly RepetitionEntry[], baseOf: (entry: RepetitionEntry) => string | null | undefined): BaseTotal[] {
  const totals = new Map<string, BaseTotal>();
  for (const entry of entries) {
    const base = baseOf(entry);
    if (!base) continue;
    const total = totals.get(base) ?? { base, teams: 0, km: 0 };
    total.teams += 1;
    total.km += entry.totalKm;
    totals.set(base, total);
  }
  return [...totals.values()].sort((a, b) => b.km - a.km);
}

const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
export const weekday = (day: string) => WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()];

const weekdayRepeats = (period: readonly string[]) => new Set(period.map(weekday)).size < period.length;
const CLOCK = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" });
const DAY_OF = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" });

/** "qui 17:43"; em período com duas quintas, "qui 17 às 17:43". */
export function moment(timestamp: number, period: readonly string[]): string {
  const day = DAY_OF.format(timestamp);
  const name = weekday(day).slice(0, 3);
  return weekdayRepeats(period) ? `${name} ${Number(day.slice(8, 10))} às ${CLOCK.format(timestamp)}` : `${name} ${CLOCK.format(timestamp)}`;
}

export const hours = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`);

/** Os dias como a gente fala: "segunda, terça e quarta"; quatro ou mais seguidos viram "segunda a quinta". */
export function dayList(days: readonly string[], period: readonly string[]): string {
  // Período com duas segundas: só o nome não diz qual foi.
  const repeats = weekdayRepeats(period);
  const name = (day: string) => (repeats ? `${weekday(day).slice(0, 3)} ${Number(day.slice(8, 10))}` : weekday(day));
  const streaks: string[][] = [];
  for (const day of days) {
    const last = streaks.at(-1);
    if (last && Date.parse(day) - Date.parse(last[last.length - 1]) === 86_400_000) last.push(day);
    else streaks.push([day]);
  }
  const parts = streaks.flatMap((streak) => (streak.length > 3 ? [`${name(streak[0])} a ${name(streak[streak.length - 1])}`] : streak.map(name)));
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} e ${parts[parts.length - 1]}` : (parts[0] ?? "");
}

/** Para cada dia do período, o local repetido em que a equipe esteve; `rank` 0 é a principal. */
export function dayMarks(period: readonly string[], regions: readonly RepetitionRegion[]) {
  return period.map((day) => {
    const rank = regions.findIndex((region) => region.days.includes(day));
    return { day, rank, region: regions[rank] ?? null };
  });
}

/** "1.200,50", "1,20" ou "1.2"; vazio, texto ou negativo dá zero. */
export function parseMoney(text: string): number {
  const clean = text.trim();
  const value = Number(clean.includes(",") ? clean.replace(/\./g, "").replace(",", ".") : clean);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export interface RepetitionChoices {
  period: (typeof PERIODS)[number];
  sort: RepetitionSort;
  minKm: (typeof MIN_KM_OPTIONS)[number];
  base: string | null;
  showMap: boolean;
}
export const CHOICES_KEY = "pegasus.repetition";

export function readChoices(storage: Pick<Storage, "getItem"> | undefined): RepetitionChoices {
  let saved: Record<string, unknown> = {};
  try {
    saved = (JSON.parse(storage?.getItem(CHOICES_KEY) ?? "{}") ?? {}) as Record<string, unknown>;
  } catch {
    // Sem armazenamento ou valor estragado: vale o padrão.
  }
  const oneOf = <T,>(options: readonly T[], value: unknown, other: T) => (options.includes(value as T) ? (value as T) : other);
  return {
    period: oneOf(PERIODS, saved.period, 7),
    sort: oneOf(SORTS, saved.sort, "days"),
    minKm: oneOf(MIN_KM_OPTIONS, saved.minKm, 50),
    base: typeof saved.base === "string" && saved.base ? saved.base : null,
    showMap: saved.showMap !== false
  };
}

export interface Flow {
  /** Veículo do ranking. */
  id: string;
  from: string;
  to: string;
  days: number;
  km: number;
  /** Arco da base até o local: o caminho de volta não fica em cima do de ida de outra equipe. */
  line: Array<[number, number]>;
}

const ARC_STEPS = 16;
const ARC_BEND = 0.14;

function arc(from: [number, number], to: [number, number]): Array<[number, number]> {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const middle: [number, number] = [(from[0] + to[0]) / 2 - dy * ARC_BEND, (from[1] + to[1]) / 2 + dx * ARC_BEND];
  return Array.from({ length: ARC_STEPS + 1 }, (_, step): [number, number] => {
    if (step === 0) return from;
    if (step === ARC_STEPS) return to;
    const t = step / ARC_STEPS;
    const mix = (axis: 0 | 1) => (1 - t) ** 2 * from[axis] + 2 * (1 - t) * t * middle[axis] + t ** 2 * to[axis];
    return [mix(0), mix(1)];
  });
}

/** Os locais de cada equipe, para o mapa: os mesmos da lista. */
export function flowsOf(entries: readonly RepetitionEntry[]): Flow[] {
  return entries.flatMap(({ row, regions }) =>
    regions.map(({ from, to, days, km, base, site }) => ({ id: row.id, from, to, days: days.length, km, line: arc([base.longitude, base.latitude], [site.longitude, site.latitude]) }))
  );
}
