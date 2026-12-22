import { expect, test } from "bun:test";
import { longestStreak, placeParts, rankRepetitions, type RepetitionApiRow, type RepetitionPair } from "./repetition-rank";

const at = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00-03:00`);
/** `north` afasta o local, em graus: 0.001 são uns 110 m. */
const pair = (from: string, to: string, shuttleKm: number, label = "Monção", north = 0): RepetitionPair => ({
  from, to, shuttleKm,
  base: { latitude: -3.68, longitude: -45.39, label: "Base Santa Inês" },
  site: { latitude: -3.4 + north, longitude: -45.2, label },
  leftAt: at(from, "16:00"), baseAt: at(from, "18:00"), backAt: at(to, "08:30"), kmBack: 0, kmOut: 0, days: [] as never
});
const row = (plate: string, pairs: RepetitionPair[]): RepetitionApiRow => ({ id: plate, plate, name: `${plate} · MA-TST`, days: 7, pairs });
const [D11, D12, D13, D14, D15, D16] = [11, 12, 13, 14, 15, 16].map((day) => `2026-12-${day}`);

test("a maior sequência de dias seguidos dá os dias da comparação", () => {
  expect(longestStreak([D11, D12, D14, D15, D16, "2026-12-17"])).toEqual([D14, D15, D16, "2026-12-17"]);
  expect(longestStreak([])).toEqual([]);
});

test("soma os km das voltas; abaixo do mínimo não conta, e sem nada que conte a equipe sai", () => {
  const rows = [row("AAA1A11", [pair(D14, D15, 40), pair(D15, D16, 120)]), row("BBB2B22", [pair(D14, D15, 20)])];
  expect(rankRepetitions(rows, 30).map((entry) => [entry.row.plate, entry.totalKm, entry.pairs.length])).toEqual([["AAA1A11", 160, 2]]);
  expect(rankRepetitions(rows, 50)[0]).toMatchObject({ totalKm: 120 });
});

test("ordena por voltas, por dias seguidos ou por km", () => {
  const rows = [
    row("POUCOS1", [pair(D14, D15, 300)]),
    row("SOLTOS2", [pair(D11, D12, 60), pair(D13, D14, 60, "Codó", 1), pair(D15, D16, 60, "Zé Doca", 2)]),
    row("SEGUID3", [pair(D13, D14, 70), pair(D14, D15, 70), pair(D15, D16, 70)])
  ];
  const plates = (sort?: "returns" | "run" | "km") => rankRepetitions(rows, 30, sort).map((entry) => entry.row.plate);
  expect(plates()).toEqual(["SEGUID3", "SOLTOS2", "POUCOS1"]);
  expect(plates("run")).toEqual(["SEGUID3", "SOLTOS2", "POUCOS1"]);
  expect(plates("km")).toEqual(["POUCOS1", "SEGUID3", "SOLTOS2"]);
});

test("segunda, terça e quarta no mesmo local: três dias e duas voltas", () => {
  const [entry] = rankRepetitions([row("A", [pair(D14, D15, 60, "a 8 km de Monção"), pair(D15, D16, 90, "a 8 km de Monção", 0.002)])], 50);
  expect(entry.regions).toHaveLength(1);
  expect(entry.regions[0]).toMatchObject({ from: "Base Santa Inês", to: "Monção", days: [D14, D15, D16], km: 150 });
  expect(entry.pairs.map((pair) => pair.from)).toEqual([D14, D15]);
});

test("outro ponto da mesma cidade é outro local", () => {
  const [entry] = rankRepetitions([row("A", [pair(D11, D12, 60), pair(D15, D16, 60, "Monção", 0.02)])], 50);
  expect(entry.regions.map((region) => region.days)).toEqual([[D11, D12], [D15, D16]]);
});

test("a cidade e a distância dela ficam separadas", () => {
  expect(placeParts("a 21 km de Fernando Falcão")).toEqual({ town: "Fernando Falcão", away: "a 21 km da cidade" });
  expect(placeParts("Bom Jardim")).toEqual({ town: "Bom Jardim", away: null });
});

test("a mesma obra tem um nome só, mesmo quando a cidade mais próxima muda de um dia para o outro", () => {
  const [entry] = rankRepetitions([row("A", [pair(D14, D15, 158, "a 13 km de Peritoró"), pair(D15, D16, 155, "a 12 km de Lima Campos", 0.009)])], 50);
  expect(new Set(entry.pairs.map((item) => item.site.label)).size).toBe(1);
  expect(entry.run).toEqual([D14, D15, D16]);
  expect(entry.days).toBe(3);
});
