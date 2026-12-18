import { expect, test } from "bun:test";
import { longestRun, rankRepetitions, type RepetitionApiRow, type RepetitionPair } from "./repetition-rank";

const pair = (from: string, to: string, shuttleKm: number, slept: RepetitionPair["slept"] = "base"): RepetitionPair => ({ from, to, shuttleKm, slept, sharedShare: 1 });
const row = (plate: string, pairs: RepetitionPair[]): RepetitionApiRow => ({ id: plate, plate, name: `${plate} · MA-TST`, days: 7, pairs });

test("a maior sequência de trocas seguidas dá os dias da comparação", () => {
  expect(longestRun([pair("2026-12-11", "2026-12-12", 60), pair("2026-12-14", "2026-12-15", 60), pair("2026-12-15", "2026-12-16", 60), pair("2026-12-16", "2026-12-17", 60)])).toEqual([
    "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"
  ]);
  expect(longestRun([])).toEqual([]);
});

test("soma o deslocamento das trocas que contam e ordena por mais km", () => {
  const out = rankRepetitions(
    [
      row("PERTO11", [pair("2026-12-14", "2026-12-15", 60), pair("2026-12-15", "2026-12-16", 60)]),
      row("LONGE22", [pair("2026-12-14", "2026-12-15", 200)])
    ],
    30
  );
  expect(out.map((entry) => [entry.row.plate, entry.totalKm, entry.nights, entry.averageKm])).toEqual([
    ["PERTO11", 120, 2, 60],
    ["LONGE22", 200, 1, 200]
  ].sort((a, b) => (b[1] as number) - (a[1] as number)));
  expect(out[0].row.plate).toBe("LONGE22");
});

test("noite em hotel e deslocamento abaixo do mínimo não contam; sem nada que conte, a equipe sai", () => {
  const out = rankRepetitions(
    [
      row("AAA1A11", [pair("2026-12-14", "2026-12-15", 90, "hotel"), pair("2026-12-15", "2026-12-16", 40, "other")]),
      row("BBB2B22", [pair("2026-12-14", "2026-12-15", 20)]),
      row("CCC3C33", [pair("2026-12-14", "2026-12-15", 90, "hotel")])
    ],
    30
  );
  expect(out.map((entry) => entry.row.plate)).toEqual(["AAA1A11"]);
  expect(out[0].nights).toBe(1);
  expect(out[0].totalKm).toBe(40);
});

test("subir o mínimo tira as equipes de deslocamento menor", () => {
  const rows = [row("AAA1A11", [pair("2026-12-14", "2026-12-15", 40)]), row("BBB2B22", [pair("2026-12-14", "2026-12-15", 120)])];
  expect(rankRepetitions(rows, 30)).toHaveLength(2);
  expect(rankRepetitions(rows, 80).map((entry) => entry.row.plate)).toEqual(["BBB2B22"]);
});
