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

export interface RepetitionEntry {
  row: RepetitionApiRow;
  /** Trocas de dia que contam: dormiu fora de hotel e andou pelo menos o mínimo. */
  pairs: RepetitionPair[];
  totalKm: number;
  averageKm: number;
  nights: number;
  /** Maior sequência de dias seguidos na mesma região, do primeiro ao último dia. */
  run: string[];
}

const DAY_MS = 86_400_000;

/** Maior cadeia de trocas seguidas (A→B, B→C…): devolve os dias dela. */
export function longestRun(pairs: RepetitionPair[]): string[] {
  const sorted = [...pairs].sort((a, b) => a.from.localeCompare(b.from));
  let best: string[] = [];
  let current: string[] = [];
  for (const pair of sorted) {
    if (current.length && current[current.length - 1] === pair.from) current.push(pair.to);
    else current = [pair.from, pair.to];
    if (current.length > best.length) best = [...current];
  }
  return best;
}

export type SleptFilter = "all" | "base" | "other";
export type RepetitionSort = "nights" | "run" | "km";

export interface RepetitionOptions {
  /** Como ordenar: mais noites fora de hotel (padrão), maior sequência de dias seguidos ou mais km. */
  sort?: RepetitionSort;
  /** Que noites contam: todas fora de hotel, só na base, ou só em lugar que o Pegasus não reconhece. */
  slept?: SleptFilter;
}

/**
 * Equipes que repetiram a região e o que isso custou em deslocamento. Noite em hotel não conta,
 * e só entra quem andou pelo menos `minKm` entre dormir e a área. Por padrão, quem voltou mais vezes primeiro.
 */
export function rankRepetitions(rows: RepetitionApiRow[], minKm: number, options: RepetitionOptions = {}): RepetitionEntry[] {
  const { sort = "nights", slept = "all" } = options;
  const counts = (pair: RepetitionPair) => pair.slept !== "hotel" && (slept === "all" || (pair.slept ?? "other") === slept);
  const entries: RepetitionEntry[] = [];
  for (const row of rows) {
    const pairs = row.pairs.filter((pair) => counts(pair) && pair.shuttleKm >= minKm);
    if (!pairs.length) continue;
    const totalKm = pairs.reduce((sum, pair) => sum + pair.shuttleKm, 0);
    entries.push({ row, pairs, totalKm, averageKm: totalKm / pairs.length, nights: pairs.length, run: longestRun(pairs) });
  }
  const by: Record<RepetitionSort, (entry: RepetitionEntry) => number[]> = {
    nights: (entry) => [entry.nights, entry.totalKm],
    run: (entry) => [entry.run.length, entry.nights, entry.totalKm],
    km: (entry) => [entry.totalKm, entry.nights]
  };
  return entries.sort((a, b) => {
    const [x, y] = [by[sort](a), by[sort](b)];
    for (let index = 0; index < x.length; index += 1) if (x[index] !== y[index]) return y[index] - x[index];
    return a.row.plate.localeCompare(b.row.plate);
  });
}
