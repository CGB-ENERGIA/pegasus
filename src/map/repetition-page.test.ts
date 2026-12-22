import { expect, test } from "bun:test";
import { rankRepetitions, type RepetitionApiRow, type RepetitionPair } from "./repetition-rank";
import { baseTotals, flowsOf, hotelVerdict, nightStrip, parseMoney, readChoices, routeOf } from "./repetition-page";

const spot = (label: string) => ({ latitude: -4, longitude: -44, label });
const pair = (from: string, to: string, shuttleKm: number, extra: Partial<RepetitionPair> = {}): RepetitionPair => ({
  from, to, shuttleKm, slept: "base", sharedShare: 1, bed: spot("Base Bacabal"), area: spot("Peritoró"), ...extra
});
const row = (plate: string, pairs: RepetitionPair[]): RepetitionApiRow => ({ id: plate, plate, name: plate, days: 7, pairs });
const [d1, d2, d3, d4] = ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"];

test("noites: todas fora de hotel, só na base ou só em lugar não reconhecido", () => {
  const rows = [row("A", [pair(d1, d2, 90), pair(d2, d3, 90, { slept: "other" }), pair(d3, d4, 90, { slept: "hotel" })])];
  const nights = (slept: "all" | "base" | "other") => rankRepetitions(rows, 50, { slept })[0].nights;
  expect([nights("all"), nights("base"), nights("other")]).toEqual([2, 1, 1]);
});

test("vale hotel: compara noite a noite, soma só onde compensa e diz a partir de quantos km", () => {
  const entries = rankRepetitions([row("A", [pair(d1, d2, 200), pair(d2, d3, 60)]), row("B", [pair(d1, d2, 100)])], 50);
  const verdict = hotelVerdict(entries, 1.5, 180)!;
  expect(verdict.kmCost).toBe(540);
  expect(verdict.breakEvenKm).toBe(120);
  expect(verdict.nights).toBe(1);
  expect(verdict.saving).toBe(120);
  expect(hotelVerdict(entries, 0, 180)).toBeNull();
  expect(hotelVerdict(entries, 1.5, 0)).toBeNull();
});

test("total por base, da que mais anda à que menos anda", () => {
  const entries = rankRepetitions([row("A", [pair(d1, d2, 60)]), row("B", [pair(d1, d2, 100), pair(d2, d3, 100)]), row("C", [pair(d1, d2, 70)])], 50);
  const totals = baseTotals(entries, (entry) => ({ A: "BCB", B: "STI", C: "BCB" })[entry.row.plate] ?? null);
  expect(totals).toEqual([{ base: "STI", teams: 1, nights: 2, km: 200 }, { base: "BCB", teams: 2, nights: 2, km: 130 }]);
});

test("a fita mostra cada noite do período: onde dormiu, e se conta no filtro", () => {
  const strip = nightStrip([d1, d2, d3, d4], [pair(d1, d2, 90), pair(d3, d4, 20, { slept: "hotel" })], new Set([`${d1}>${d2}`]));
  expect(strip.map((night) => [night.from, night.slept, night.counted])).toEqual([[d1, "base", true], [d2, null, false], [d3, "hotel", false]]);
});

test("trajeto da equipe: o que mais pesou, e quantos outros houve", () => {
  const entry = rankRepetitions([row("A", [pair(d1, d2, 60), pair(d2, d3, 160, { area: spot("Codó") }), pair(d3, d4, 60)])], 50)[0];
  expect(routeOf(entry)).toEqual({ from: "Base Bacabal", to: "Codó", others: 1 });
  const around = rankRepetitions([row("C", [pair(d1, d2, 60, { bed: spot("Bacabal"), area: spot("Bacabal") })])], 50)[0];
  expect(routeOf(around)?.to).toBe("arredores de Bacabal");
  const unknown = rankRepetitions([row("B", [pair(d1, d2, 60, { bed: null, area: null })])], 50)[0];
  expect(routeOf(unknown)).toBeNull();
});

test("dinheiro digitado à brasileira", () => {
  expect(["1,20", "1.200,50", "1.2", " 180 ", "", "abc", "-3"].map(parseMoney)).toEqual([1.2, 1200.5, 1.2, 180, 0, 0, 0]);
});

test("as escolhas voltam como ficaram; valor estragado cai no padrão", () => {
  const store = (value: string | null) => ({ getItem: () => value });
  const base = { period: 7, sort: "nights", slept: "all", minKm: 50, base: null, showMap: true };
  expect(readChoices(store(null))).toEqual(base as never);
  expect(readChoices(store('{"period":14,"sort":"km","slept":"base","minKm":80,"base":"STI","showMap":false}'))).toEqual({ period: 14, sort: "km", slept: "base", minKm: 80, base: "STI", showMap: false });
  expect(readChoices(store('{"period":99,"sort":"x","minKm":"a"}'))).toEqual(base as never);
  expect(readChoices(store("{quebrado"))).toEqual(base as never);
});

test("no mapa, cada trajeto vira um arco com as noites somadas; sem lugar, não há arco", () => {
  const far = { latitude: -4.4, longitude: -44.3, label: "Peritoró" };
  const entries = rankRepetitions([row("A", [pair(d1, d2, 160, { area: far }), pair(d2, d3, 160, { area: far }), pair(d3, d4, 90, { area: null })])], 50);
  const flows = flowsOf(entries);
  expect(flows).toHaveLength(1);
  expect(flows[0]).toMatchObject({ id: "A", nights: 2, km: 320, slept: "base" });
  expect(flows[0].line[0]).toEqual([-44, -4]);
  expect(flows[0].line.at(-1)).toEqual([-44.3, -4.4]);
  expect(flows[0].line.length).toBeGreaterThan(8);
});
