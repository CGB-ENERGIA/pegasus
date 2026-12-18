/** Uma troca de dia em que a equipe repetiu a região, como o servidor devolve. */
export interface RepetitionPair {
  from: string;
  to: string;
  shuttleKm: number;
  slept: "base" | "hotel" | "other" | null;
  sharedShare: number;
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

/**
 * Equipes que repetiram a região e o que isso custou em deslocamento. Noite em hotel não conta,
 * e só entra quem andou pelo menos `minKm` entre dormir e a área. Mais km primeiro.
 */
export function rankRepetitions(rows: RepetitionApiRow[], minKm: number): RepetitionEntry[] {
  const entries: RepetitionEntry[] = [];
  for (const row of rows) {
    const pairs = row.pairs.filter((pair) => pair.slept !== "hotel" && pair.shuttleKm >= minKm);
    if (!pairs.length) continue;
    const totalKm = pairs.reduce((sum, pair) => sum + pair.shuttleKm, 0);
    entries.push({ row, pairs, totalKm, averageKm: totalKm / pairs.length, nights: pairs.length, run: longestRun(pairs) });
  }
  return entries.sort((a, b) => b.totalKm - a.totalKm || a.row.plate.localeCompare(b.row.plate));
}

