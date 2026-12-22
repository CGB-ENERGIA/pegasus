import { expect, test } from "bun:test";
import { rankRepetitions, type RepetitionApiRow, type RepetitionPair } from "./repetition-rank";
import { baseTotals, flowsOf, dayList, dayMarks, hotelVerdict, parseMoney, readChoices } from "./repetition-page";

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
  expect(totals).toEqual([{ base: "STI", teams: 1, km: 200 }, { base: "BCB", teams: 2, km: 130 }]);
});

test("os dias em que foi, como a gente fala", () => {
  const week = ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"];
  expect(dayList([d1, d2], week)).toBe("terça e quarta");
  expect(dayList([d1, d2, d4], week)).toBe("terça, quarta e sexta");
  expect(dayList([d1, d2, d3, d4], week)).toBe("terça a sexta");
  expect(dayList([d1, d2, d3, d4, "2026-12-20", "2026-12-21"], week)).toBe("terça a sexta, domingo e segunda");
});

test("em período com o mesmo dia da semana duas vezes, o dia do mês vai junto", () => {
  const long = Array.from({ length: 14 }, (_, index) => `2026-12-${String(index + 8).padStart(2, "0")}`);
  expect(dayList([d1, d2], long)).toBe("ter 15 e qua 16");
});

test("cada dia do período diz para qual região a equipe foi", () => {
  const entry = rankRepetitions([row("A", [pair(d1, d2, 60), pair(d3, d4, 60, { area: spot("Codó") })])], 50)[0];
  expect(dayMarks([d1, d2, d3, d4, "2026-12-19"], entry.regions).map((mark) => mark.region?.to ?? null)).toEqual(["Peritoró", "Peritoró", "Codó", "Codó", null]);
});

test("dinheiro digitado à brasileira", () => {
  expect(["1,20", "1.200,50", "1.2", " 180 ", "", "abc", "-3"].map(parseMoney)).toEqual([1.2, 1200.5, 1.2, 180, 0, 0, 0]);
});

test("as escolhas voltam como ficaram; valor estragado cai no padrão", () => {
  const store = (value: string | null) => ({ getItem: () => value });
  const base = { period: 7, sort: "days", slept: "all", minKm: 50, base: null, showMap: true };
  expect(readChoices(store(null))).toEqual(base as never);
  expect(readChoices(store('{"period":14,"sort":"km","slept":"base","minKm":80,"base":"STI","showMap":false}'))).toEqual({ period: 14, sort: "km", slept: "base", minKm: 80, base: "STI", showMap: false });
  expect(readChoices(store('{"period":99,"sort":"x","minKm":"a"}'))).toEqual(base as never);
  expect(readChoices(store('{"sort":"nights"}'))).toEqual(base as never);
  expect(readChoices(store("{quebrado"))).toEqual(base as never);
});

test("no mapa, cada região vira um arco com os dias somados; sem lugar, não há arco", () => {
  const far = { latitude: -4.4, longitude: -44.3, label: "Peritoró" };
  const entries = rankRepetitions([row("A", [pair(d1, d2, 160, { area: far }), pair(d2, d3, 160, { area: far })]), row("B", [pair(d3, d4, 90, { area: null })])], 50);
  const flows = flowsOf(entries);
  expect(flows).toHaveLength(1);
  expect(flows[0]).toMatchObject({ id: "A", days: 3, km: 320, from: "Base Bacabal", to: "Peritoró" });
  expect(flows[0].line[0]).toEqual([-44, -4]);
  expect(flows[0].line.at(-1)).toEqual([-44.3, -4.4]);
  expect(flows[0].line.length).toBeGreaterThan(8);
});
