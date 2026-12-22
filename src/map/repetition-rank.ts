import { distanceMeters } from "./fuel";

export interface RepetitionPlace {
  latitude: number;
  longitude: number;
  label: string;
}

/** Um dos dois dias de uma volta: a jornada e a permanência no local. */
export interface PairDay {
  startAt: number;
  start: { label: string; base: boolean };
  arriveAt: number;
  leaveAt: number;
  endAt: number;
  end: { label: string; base: boolean };
  /** Tempo de trabalho no local. */
  minutes: number;
  /** Já vinha rodando na virada do dia. */
  carried?: boolean;
  /** Seguiu rodando depois da meia-noite. */
  continues?: boolean;
}

/** Uma volta provada, como o servidor devolve: trabalhou no local, esteve na base e voltou ao mesmo local no dia seguinte. */
export interface RepetitionPair {
  from: string;
  to: string;
  /** Km do local à base e da base ao local. */
  shuttleKm: number;
  /** As duas metades: do local à base e da base ao local. */
  kmBack: number;
  kmOut: number;
  base: RepetitionPlace;
  site: RepetitionPlace;
  /** Saída do local, chegada à base e volta ao local. */
  leftAt: number;
  baseAt: number;
  backAt: number;
  days: [PairDay, PairDay];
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
}

export interface RepetitionEntry {
  row: RepetitionApiRow;
  /** O local com mais dias primeiro. */
  regions: RepetitionRegion[];
  /** Dias em que esteve num local repetido. */
  days: number;
  /** Voltas que contam (andou pelo menos o mínimo), em ordem. */
  pairs: RepetitionPair[];
  totalKm: number;
  /** Maior sequência de dias seguidos no mesmo local, do primeiro ao último dia. */
  run: string[];
}

const DAY_MS = 86_400_000;

/** Voltas com o ponto a até essa distância são da mesma obra, que anda ao longo da rede de um dia para o outro. */
export const SITE_GROUP_M = 2_000;
/** "a 21 km de Fernando Falcão": a cidade e, à parte, a distância dela. */
export function placeParts(label: string): { town: string; away: string | null } {
  const match = /^a (\d+ km) de (.+)$/.exec(label);
  return match ? { town: match[2], away: `a ${match[1]} da cidade` } : { town: label, away: null };
}

function regionsOf(pairs: RepetitionPair[]): RepetitionRegion[] {
  const groups: RepetitionPair[][] = [];
  for (const pair of pairs) {
    const group = groups.find((other) => other.some(({ site }) => distanceMeters(site.latitude, site.longitude, pair.site.latitude, pair.site.longitude) <= SITE_GROUP_M));
    if (group) group.push(pair);
    else groups.push([pair]);
  }
  return groups
    .map((returns): RepetitionRegion => {
      const { base, site } = returns[0];
      // Um nome só para a mesma obra: a cidade mais próxima pode mudar de um dia para o outro.
      for (const pair of returns) pair.site = site;
      return {
        from: base.label,
        to: placeParts(site.label).town,
        days: [...new Set(returns.flatMap((pair) => [pair.from, pair.to]))].sort(),
        km: returns.reduce((sum, pair) => sum + pair.shuttleKm, 0),
        base,
        site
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

export type RepetitionSort = "returns" | "run" | "km";

/** Equipes com ao menos uma volta de `minKm` ou mais. Por padrão, quem voltou mais vezes primeiro. */
export function rankRepetitions(rows: RepetitionApiRow[], minKm: number, sort: RepetitionSort = "returns"): RepetitionEntry[] {
  const entries: RepetitionEntry[] = [];
  for (const row of rows) {
    const pairs = row.pairs.filter((pair) => pair.shuttleKm >= minKm).sort((a, b) => a.leftAt - b.leftAt)
      .map((pair) => ({ ...pair }));
    if (!pairs.length) continue;
    const totalKm = pairs.reduce((sum, pair) => sum + pair.shuttleKm, 0);
    const regions = regionsOf(pairs);
    entries.push({
      row,
      regions,
      days: new Set(pairs.flatMap((pair) => [pair.from, pair.to])).size,
      pairs,
      totalKm,
      run: regions.map((region) => longestStreak(region.days)).sort((a, b) => b.length - a.length)[0]
    });
  }
  const by: Record<RepetitionSort, (entry: RepetitionEntry) => number[]> = {
    returns: (entry) => [entry.pairs.length, entry.totalKm],
    run: (entry) => [entry.run.length, entry.pairs.length, entry.totalKm],
    km: (entry) => [entry.totalKm, entry.pairs.length]
  };
  return entries.sort((a, b) => {
    const [x, y] = [by[sort](a), by[sort](b)];
    for (let index = 0; index < x.length; index += 1) if (x[index] !== y[index]) return y[index] - x[index];
    return a.row.plate.localeCompare(b.row.plate);
  });
}
