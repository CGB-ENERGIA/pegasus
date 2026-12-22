import { expect, test } from "bun:test";
import { rankRepetitions, type RepetitionApiRow, type RepetitionPair } from "./repetition-rank";
import { baseTotals, flowsOf, hotelVerdict, hours, moment, parseMoney, readChoices } from "./repetition-page";

const spot = (label: string) => ({ latitude: -4, longitude: -44, label });
const pair = (from: string, to: string, shuttleKm: number, site = spot("Peritoró")): RepetitionPair => ({
  from, to, shuttleKm, base: spot("Base Bacabal"), site, leftAt: 0, baseAt: 0, backAt: 0, minutes: [240, 90]
});
const row = (plate: string, pairs: RepetitionPair[]): RepetitionApiRow => ({ id: plate, plate, name: plate, days: 7, pairs });
const [d1, d2, d3, d4] = ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"];

test("vale hotel: compara volta a volta, soma só onde compensa e diz a partir de quantos km", () => {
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

test("os horários da prova", () => {
  const left = Date.parse("2026-12-17T17:43:00-03:00");
  expect(moment(left, [d1, d2, d3])).toBe("qui 17:43");
  expect(moment(left, ["2026-12-10", d3])).toBe("qui 17, 17:43");
  // 22h em Fortaleza já é o dia seguinte em Londres.
  expect(moment(Date.parse("2026-12-17T22:00:00-03:00"), [d3])).toBe("qui 22:00");
  expect([45, 60, 325].map(hours)).toEqual(["45 min", "1h00", "5h25"]);
});

test("dinheiro digitado à brasileira", () => {
  expect(["1,20", "1.200,50", "1.2", " 180 ", "", "abc", "-3"].map(parseMoney)).toEqual([1.2, 1200.5, 1.2, 180, 0, 0, 0]);
});

test("as escolhas voltam como ficaram; valor estragado cai no padrão", () => {
  const store = (value: string | null) => ({ getItem: () => value });
  const base = { period: 7, sort: "returns", minKm: 50, base: null, showMap: true };
  expect(readChoices(store(null))).toEqual(base as never);
  expect(readChoices(store('{"period":14,"sort":"km","minKm":80,"base":"STI","showMap":false}'))).toEqual({ period: 14, sort: "km", minKm: 80, base: "STI", showMap: false });
  expect(readChoices(store('{"period":99,"sort":"x","minKm":"a"}'))).toEqual(base as never);
  expect(readChoices(store('{"sort":"nights"}'))).toEqual(base as never);
  expect(readChoices(store("{quebrado"))).toEqual(base as never);
});

test("no mapa, cada local vira um arco saindo da base, com os dias somados", () => {
  const far = { latitude: -4.4, longitude: -44.3, label: "Peritoró" };
  const flows = flowsOf(rankRepetitions([row("A", [pair(d1, d2, 160, far), pair(d2, d3, 160, far)])], 50));
  expect(flows).toHaveLength(1);
  expect(flows[0]).toMatchObject({ id: "A", days: 3, km: 320, from: "Base Bacabal", to: "Peritoró" });
  expect(flows[0].line[0]).toEqual([-44, -4]);
  expect(flows[0].line.at(-1)).toEqual([-44.3, -4.4]);
  expect(flows[0].line.length).toBeGreaterThan(8);
});
