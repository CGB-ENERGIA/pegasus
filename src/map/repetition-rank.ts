export interface RepetitionPlace {
  latitude: number;
  longitude: number;
  label: string;
}

/** Uma troca de dia em que a equipe repetiu a região, como o servidor devolve. */
export interface RepetitionPair {
  from: string;
  to: string;
  shuttleKm: number;
  slept: "base" | "hotel" | "other" | null;
  sharedShare: number;
  bed: RepetitionPlace | null;
  /** Centro do trabalho do segundo dia. */
  area: RepetitionPlace | null;
}

export interface RepetitionApiRow {
  id: string;
  plate: string;
  name: string;
  days: number;
  pairs: RepetitionPair[];
}

/** Uma região para onde a equipe foi em dias seguidos. */
export interface RepetitionRegion {
  /** De onde saiu e para onde foi, pelo nome da cidade; null quando não há o que dizer. */
  from: string | null;
  to: string | null;
  /** Dias em que foi para lá, em ordem. */
  days: string[];
  /** Km das idas e voltas que contam no filtro. */
  km: number;
  bed: RepetitionPlace | null;
  area: RepetitionPlace | null;
}

export interface RepetitionEntry {
  row: RepetitionApiRow;
  /** A que teve mais dias primeiro. */
  regions: RepetitionRegion[];
  /** Dias em que foi para uma região repetida. */
  days: number;
  /** Trocas de dia que contam: dormiu fora de hotel e andou pelo menos o mínimo. */
  pairs: RepetitionPair[];
  totalKm: number;
  averageKm: number;
  nights: number;
  /** Maior sequência de dias seguidos na mesma região, do primeiro ao último dia. */
  run: string[];
}

const DAY_MS = 86_400_000;

const town = (label: string) => label.replace(/^a \d+ km de /, "");

/**
 * Junta as trocas em regiões: A→B e B→C são três dias na mesma. Voltar à mesma cidade depois de uma pausa
 * continua sendo a mesma região. Os dias são fato, valham ou não no filtro; os km são só dos que valem.
 */
function regionsOf(pairs: RepetitionPair[], counted: ReadonlySet<RepetitionPair>): RepetitionRegion[] {
  const chains: RepetitionPair[][] = [];
  for (const pair of [...pairs].sort((a, b) => a.from.localeCompare(b.from))) {
    const last = chains.at(-1);
    if (last?.at(-1)?.to === pair.from) last.push(pair);
    else chains.push([pair]);
  }
  const heaviest = (chain: RepetitionPair[]) => chain.filter((pair) => counted.has(pair)).sort((a, b) => b.shuttleKm - a.shuttleKm)[0];
  const byPlace = new Map<string, RepetitionPair[]>();
  chains.forEach((chain, index) => {
    const main = heaviest(chain);
    if (!main) return;
    const key = main.area ? town(main.area.label) : `sem lugar ${index}`;
    byPlace.set(key, [...(byPlace.get(key) ?? []), ...chain]);
  });
  return [...byPlace.values()]
    .map((group): RepetitionRegion => {
      const { bed, area } = heaviest(group);
      const [from, to] = [bed && town(bed.label), area && town(area.label)];
      return {
        from: from === to ? null : from,
        to: to && from === to ? `arredores de ${to}` : to,
        days: [...new Set(group.flatMap((pair) => [pair.from, pair.to]))].sort(),
        km: group.reduce((sum, pair) => sum + (counted.has(pair) ? pair.shuttleKm : 0), 0),
        bed,
        area
      };
    })
    .sort((a, b) => b.days.length - a.days.length || b.km - a.km);
}

/** Dias seguidos dentro de uma lista de dias. */
export function longestStreak(days: readonly string[]): string[] {
  let best: string[] = [];
  let current: string[] = [];
  for (const day of days) {
    const previous = current.at(-1);
    current = previous && Date.parse(day) - Date.parse(previous) === DAY_MS ? [...current, day] : [day];
    if (current.length > best.length) best = current;
  }
  return best;
}

export type SleptFilter = "all" | "base" | "other";
export type RepetitionSort = "days" | "run" | "km";

export interface RepetitionOptions {
  /** Como ordenar: mais dias na mesma região (padrão), maior sequência de dias seguidos ou mais km. */
  sort?: RepetitionSort;
  /** Que noites contam: todas fora de hotel, só na base, ou só em lugar que o Pegasus não reconhece. */
  slept?: SleptFilter;
}

/**
 * Equipes que repetiram a região e o que isso custou em deslocamento. Noite em hotel não conta,
 * e só entra quem andou pelo menos `minKm` entre dormir e a área. Por padrão, quem voltou mais vezes primeiro.
 */
export function rankRepetitions(rows: RepetitionApiRow[], minKm: number, options: RepetitionOptions = {}): RepetitionEntry[] {
  const { sort = "days", slept = "all" } = options;
  const counts = (pair: RepetitionPair) => pair.slept !== "hotel" && (slept === "all" || (pair.slept ?? "other") === slept);
  const entries: RepetitionEntry[] = [];
  for (const row of rows) {
    const pairs = row.pairs.filter((pair) => counts(pair) && pair.shuttleKm >= minKm);
    if (!pairs.length) continue;
    const totalKm = pairs.reduce((sum, pair) => sum + pair.shuttleKm, 0);
    const regions = regionsOf(row.pairs, new Set(pairs));
    entries.push({
      row,
      regions,
      days: new Set(regions.flatMap((region) => region.days)).size,
      pairs,
      totalKm,
      averageKm: totalKm / pairs.length,
      nights: pairs.length,
      run: regions.map((region) => longestStreak(region.days)).sort((a, b) => b.length - a.length)[0]
    });
  }
  const by: Record<RepetitionSort, (entry: RepetitionEntry) => number[]> = {
    days: (entry) => [entry.days, entry.totalKm],
    run: (entry) => [entry.run.length, entry.days, entry.totalKm],
    km: (entry) => [entry.totalKm, entry.days]
  };
  return entries.sort((a, b) => {
    const [x, y] = [by[sort](a), by[sort](b)];
    for (let index = 0; index < x.length; index += 1) if (x[index] !== y[index]) return y[index] - x[index];
    return a.row.plate.localeCompare(b.row.plate);
  });
}
