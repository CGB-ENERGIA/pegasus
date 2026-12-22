import { moment } from "./repetition-page";
import type { PairDay, RepetitionPair } from "./repetition-rank";

/** Um dia da equipe num local repetido, do começo ao fim da jornada: é assim que a lista se lê. */
export interface SiteDay extends PairDay {
  key: string;
  day: string;
  /** "14/12". */
  date: string;
  site: RepetitionPair["site"];
  /** Passagem pela base que não foi o começo nem o fim do dia; null quando a jornada já começa ou termina nela. */
  baseBefore: number | null;
  baseAfter: number | null;
  baseLabel: string;
  /** Km entre a base e o local que entram na conta das voltas. */
  km: number;
  /** O primeiro dia só tem a volta à base; o último, só a ida ao local. */
  legs: "both" | "back" | "out";
}

/** A hora dentro do dia da linha: a meia-noite que o fecha é 24:00, e não 00:00. */
export const clockOf = (day: string, at: number) => (at >= Date.parse(`${day}T00:00:00-03:00`) + 86_400_000 ? "24:00" : moment(at).time);

const dateOf = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

/**
 * As voltas de uma equipe viradas em dias. Cada volta liga dois dias, então o dia do meio aparece em duas e é juntado
 * aqui. A base fica no dia em que a equipe esteve nela: depois da meia-noite já é o dia seguinte.
 */
export function dayRows(pairs: readonly RepetitionPair[]): SiteDay[] {
  const rows = new Map<string, SiteDay>();
  const add = (pair: RepetitionPair, side: 0 | 1) => {
    const [day, own] = [side ? pair.to : pair.from, pair.days[side]];
    const date = dateOf(day);
    const key = `${day}|${pair.site.latitude},${pair.site.longitude}`;
    const baseHere = moment(pair.baseAt).date === date ? pair.baseAt : null;
    const row = rows.get(key) ?? { ...own, key, day, date, site: pair.site, baseBefore: null, baseAfter: null, baseLabel: pair.base.label, km: 0, legs: side ? ("out" as const) : ("back" as const) };
    row.arriveAt = Math.min(row.arriveAt, own.arriveAt);
    row.leaveAt = Math.max(row.leaveAt, own.leaveAt);
    row.minutes = Math.max(row.minutes, own.minutes);
    if (side && !row.start.base) row.baseBefore = baseHere;
    if (!side && !row.end.base) row.baseAfter = baseHere;
    if (row.km && row.legs !== (side ? "out" : "back")) row.legs = "both";
    row.km += side ? pair.kmOut : pair.kmBack;
    rows.set(key, row);
  };
  for (const pair of pairs) {
    add(pair, 0);
    add(pair, 1);
  }
  return [...rows.values()].sort((a, b) => a.day.localeCompare(b.day) || a.arriveAt - b.arriveAt);
}
