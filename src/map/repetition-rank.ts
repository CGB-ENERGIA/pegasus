import { distanceMeters } from "./fuel";

export interface RepetitionPlace {
  latitude: number;
  longitude: number;
  label: string;
}

/** Uma volta provada, como o servidor devolve: trabalhou no local, esteve na base e voltou ao mesmo local no dia seguinte. */
export interface RepetitionPair {
  from: string;
  to: string;
  /** Km do local à base e da base ao local. */
  shuttleKm: number;
  base: RepetitionPlace;
  site: RepetitionPlace;
  /** Saída do local, chegada à base e volta ao local. */
  leftAt: number;
  baseAt: number;
  backAt: number;
  /** Tempo de trabalho no local em cada um dos dois dias. */
  minutes: [number, number];
}

export interface RepetitionApiRow {
  id: string;
  plate: string;
  name: string;
  days: number;
  pairs: RepetitionPair[];
}

/** Um local para onde a equipe voltou depois de ir à base. */
export interface RepetitionRegion {
  /** Base e nome do lugar, pela cidade mais próxima. */
  from: string;
  to: string;
  /** Dias em que esteve no local, em ordem. */
  days: string[];
  km: number;
  base: RepetitionPlace;
  site: RepetitionPlace;
  returns: RepetitionPair[];
}

export interface RepetitionEntry {
  row: RepetitionApiRow;
  /** O local com mais dias primeiro. */
  regions: RepetitionRegion[];
  /** Dias em que esteve num local repetido. */
  days: number;
  /** Voltas que contam: andou pelo menos o mínimo. */
  pairs: RepetitionPair[];
  totalKm: number;
  averageKm: number;
  /** Maior sequência de dias seguidos no mesmo local, do primeiro ao último dia. */
  run: string[];
}

const DAY_MS = 86_400_000;

/** Voltas com o ponto a até essa distância são do mesmo local: a obra anda alguns metros de um dia para o outro. */
const SITE_GROUP_M = 600;
const sitePlace = (label: string) => label.replace(/^a \d+ km de /, "região de ");

function regionsOf(pairs: RepetitionPair[]): RepetitionRegion[] {
  const groups: RepetitionPair[][] = [];
  for (const pair of [...pairs].sort((a, b) => a.from.localeCompare(b.from))) {
    const group = groups.find((other) => other.some(({ site }) => distanceMeters(site.latitude, site.longitude, pair.site.latitude, pair.site.longitude) <= SITE_GROUP_M));
    if (group) group.push(pair);
    else groups.push([pair]);
  }
  return groups
    .map((returns): RepetitionRegion => {
      const { base, site } = returns[0];
      return {
        from: base.label,
        to: sitePlace(site.label),
        days: [...new Set(returns.flatMap((pair) => [pair.from, pair.to]))].sort(),
        km: returns.reduce((sum, pair) => sum + pair.shuttleKm, 0),
        base,
        site,
        returns
      };
    })
    .sort((a, b) => b.days.length - a.days.length || b.km - a.km)
    .map((region, index, all) => {
      const same = all.slice(0, index).filter((other) => other.to === region.to).length;
      return same ? { ...region, to: `${region.to} (${same === 1 ? "outro ponto" : `ponto ${same + 1}`})` } : region;
    });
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

export type RepetitionSort = "days" | "run" | "km";

/** Equipes com ao menos uma volta de `minKm` ou mais. Por padrão, quem esteve mais dias no local primeiro. */
export function rankRepetitions(rows: RepetitionApiRow[], minKm: number, sort: RepetitionSort = "days"): RepetitionEntry[] {
  const entries: RepetitionEntry[] = [];
  for (const row of rows) {
    const pairs = row.pairs.filter((pair) => pair.shuttleKm >= minKm);
    if (!pairs.length) continue;
    const totalKm = pairs.reduce((sum, pair) => sum + pair.shuttleKm, 0);
    const regions = regionsOf(pairs);
    entries.push({
      row,
      regions,
      days: new Set(regions.flatMap((region) => region.days)).size,
      pairs,
      totalKm,
      averageKm: totalKm / pairs.length,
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
