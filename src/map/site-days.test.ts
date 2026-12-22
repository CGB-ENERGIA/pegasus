import { expect, test } from "bun:test";
import type { PairDay, RepetitionPair } from "./repetition-rank";
import { clockOf, dayRows } from "./site-days";

const at = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00-03:00`);
const [D14, D15, D16] = ["2026-12-14", "2026-12-15", "2026-12-16"];
const base = { label: "Base Bacabal", base: true };
const home = { label: "Dom Pedro", base: false };
const site = { latitude: -4.4, longitude: -44.3, label: "a 13 km de Peritoró" };
const day = (d: string, extra: Partial<PairDay> = {}): PairDay => ({
  startAt: at(d, "08:00"), start: base, arriveAt: at(d, "09:20"), leaveAt: at(d, "17:30"), endAt: at(d, "19:00"), end: base, minutes: 450, ...extra
});
const pair = (from: string, to: string, extra: Partial<RepetitionPair> = {}): RepetitionPair => ({
  from, to, shuttleKm: 150, kmBack: 78, kmOut: 72, base: { latitude: -4.2, longitude: -44.7, label: "Base Bacabal" }, site,
  leftAt: at(from, "17:30"), baseAt: at(from, "19:00"), backAt: at(to, "09:20"), days: [day(from), day(to)], ...extra
});

test("três dias no local viram três linhas, cada uma do começo ao fim da jornada", () => {
  const rows = dayRows([pair(D14, D15), pair(D15, D16)]);
  expect(rows.map((row) => row.date)).toEqual(["14/12", "15/12", "16/12"]);
  expect(rows[0]).toMatchObject({ startAt: at(D14, "08:00"), start: base, arriveAt: at(D14, "09:20"), leaveAt: at(D14, "17:30"), endAt: at(D14, "19:00"), end: base, minutes: 450 });
});

test("os km de cada dia somam o total das voltas: a ida do primeiro e a volta do último não contam", () => {
  const rows = dayRows([pair(D14, D15), pair(D15, D16)]);
  expect(rows.map((row) => [row.km, row.legs])).toEqual([[78, "back"], [150, "both"], [72, "out"]]);
  expect(rows.reduce((sum, row) => sum + row.km, 0)).toBe(300);
});

test("dormiu fora e passou na base de manhã: a base aparece no dia em que ele esteve nela", () => {
  const rows = dayRows([pair(D14, D15, { baseAt: at(D15, "06:41"), days: [day(D14, { end: home }), day(D15, { start: home })] })]);
  expect(rows[0]).toMatchObject({ baseBefore: null, baseAfter: null });
  expect(rows[1]).toMatchObject({ baseBefore: at(D15, "06:41"), baseAfter: null });
});

test("passou na base depois do local e foi dormir em outro lugar", () => {
  const [first] = dayRows([pair(D14, D15, { days: [day(D14, { end: home }), day(D15, { start: home })] })]);
  expect(first).toMatchObject({ baseAfter: at(D14, "19:00"), end: home });
});

test("o que passa da meia-noite é do dia seguinte", () => {
  const rows = dayRows([pair(D14, D15, { baseAt: at(D15, "00:40"), days: [day(D14, { end: home, continues: true }), day(D15, { start: home, carried: true })] })]);
  expect(rows[0]).toMatchObject({ continues: true, baseAfter: null });
  expect(rows[1]).toMatchObject({ carried: true, baseBefore: at(D15, "00:40") });
});

test("dois locais no mesmo dia são duas linhas, na ordem em que esteve neles", () => {
  const other = { latitude: -5.9, longitude: -44.8, label: "Codó" };
  const rows = dayRows([pair(D14, D15), pair(D15, D16, { site: other, days: [day(D15, { arriveAt: at(D15, "18:00") }), day(D16)] })]);
  expect(rows.map((row) => [row.date, row.site.label])).toEqual([["14/12", site.label], ["15/12", site.label], ["15/12", "Codó"], ["16/12", "Codó"]]);
});

test("o mesmo dia visto por duas voltas pega a chegada mais cedo e a saída mais tarde", () => {
  const rows = dayRows([pair(D14, D15, { days: [day(D14), day(D15, { leaveAt: at(D15, "16:00"), minutes: 300 })] }), pair(D15, D16, { days: [day(D15, { arriveAt: at(D15, "10:00") }), day(D16)] })]);
  expect(rows[1]).toMatchObject({ arriveAt: at(D15, "09:20"), leaveAt: at(D15, "17:30"), minutes: 450 });
});

test("a meia-noite que fecha o dia é 24:00", () => {
  expect([at(D14, "00:00"), at(D14, "23:59"), at(D15, "00:00")].map((time) => clockOf(D14, time))).toEqual(["00:00", "23:59", "24:00"]);
});
