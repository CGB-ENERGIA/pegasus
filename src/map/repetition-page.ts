import type { RepetitionEntry, RepetitionPair, RepetitionSort, SleptFilter } from "./repetition-rank";

/** O que a página de Repetição de região calcula a partir do ranking: custo, bases, noites e escolhas guardadas. */

export const PERIODS = [3, 5, 7, 14] as const;
export const MIN_KM_OPTIONS = [30, 50, 80, 100] as const;
const SORTS: readonly RepetitionSort[] = ["nights", "run", "km"];
const SLEPT: readonly SleptFilter[] = ["all", "base", "other"];

export interface HotelVerdict {
  /** Custo de todos os km entre dormir e trabalhar. */
  kmCost: number;
  /** A partir de quantos km numa noite a diária sai mais barata. */
  breakEvenKm: number;
  /** Noites em que a diária sairia mais barata, e quanto a menos nelas. */
  nights: number;
  saving: number;
}

/** Compara cada noite com uma diária. Precisa dos dois custos; sem eles não há o que dizer. */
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
  nights: number;
  km: number;
}

export function baseTotals(entries: readonly RepetitionEntry[], baseOf: (entry: RepetitionEntry) => string | null | undefined): BaseTotal[] {
  const totals = new Map<string, BaseTotal>();
  for (const entry of entries) {
    const base = baseOf(entry);
    if (!base) continue;
    const total = totals.get(base) ?? { base, teams: 0, nights: 0, km: 0 };
    total.teams += 1;
    total.nights += entry.nights;
    total.km += entry.totalKm;
    totals.set(base, total);
  }
  return [...totals.values()].sort((a, b) => b.km - a.km);
}

export const nightKey = (pair: Pick<RepetitionPair, "from" | "to">) => `${pair.from}>${pair.to}`;

/** Uma noite por troca de dia do período: `slept` só existe quando a equipe repetiu a região. */
export function nightStrip(days: readonly string[], pairs: readonly RepetitionPair[], counted: ReadonlySet<string>) {
  const byKey = new Map(pairs.map((pair) => [nightKey(pair), pair]));
  return days.slice(1).map((to, index) => {
    const from = days[index];
    const pair = byKey.get(nightKey({ from, to }));
    return { from, to, slept: pair ? (pair.slept ?? ("other" as const)) : null, km: pair?.shuttleKm ?? 0, counted: counted.has(nightKey({ from, to })) };
  });
}

/** Dormiu e trabalhou em torno da mesma cidade: o centro do trabalho cai nela, mas as paradas ficam em volta. */
const aroundOr = (from: string, to: string) => (from === to ? `arredores de ${to.replace(/^a \d+ km de /, "")}` : to);

/** O trajeto em que a equipe mais rodou, e quantos trajetos diferentes houve além dele. */
export function routeOf({ pairs }: Pick<RepetitionEntry, "pairs">): { from: string; to: string; others: number } | null {
  const routes = new Map<string, { from: string; to: string; km: number }>();
  for (const { bed, area, shuttleKm } of pairs) {
    if (!bed || !area) continue;
    const key = `${bed.label}>${area.label}`;
    const route = routes.get(key) ?? { from: bed.label, to: area.label, km: 0 };
    route.km += shuttleKm;
    routes.set(key, route);
  }
  const [main] = [...routes.values()].sort((a, b) => b.km - a.km);
  return main ? { from: main.from, to: aroundOr(main.from, main.to), others: routes.size - 1 } : null;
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
  slept: SleptFilter;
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
    sort: oneOf(SORTS, saved.sort, "nights"),
    slept: oneOf(SLEPT, saved.slept, "all"),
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
  slept: "base" | "other";
  nights: number;
  km: number;
  /** Arco de onde dormiu até a área: o caminho de volta não fica em cima do de ida de outra equipe. */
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

/** Os trajetos de cada equipe entre dormir e trabalhar, para o mapa. */
export function flowsOf(entries: readonly RepetitionEntry[]): Flow[] {
  return entries.flatMap(({ row, pairs }) => {
    const flows = new Map<string, Flow>();
    for (const { bed, area, slept, shuttleKm } of pairs) {
      if (!bed || !area) continue;
      const kind = slept === "base" ? "base" : "other";
      const key = `${kind}:${bed.label}>${area.label}`;
      const flow = flows.get(key) ?? {
        id: row.id,
        from: bed.label,
        to: aroundOr(bed.label, area.label),
        slept: kind,
        nights: 0,
        km: 0,
        line: arc([bed.longitude, bed.latitude], [area.longitude, area.latitude])
      };
      flow.nights += 1;
      flow.km += shuttleKm;
      flows.set(key, flow);
    }
    return [...flows.values()];
  });
}
