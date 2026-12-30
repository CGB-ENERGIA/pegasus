import { expect, test } from "bun:test";
import type { StopPoint } from "../types";
import { insightOfDay } from "./day-insights";
import { estimateLunch, needsSi, workedMinutes } from "./estimated-lunch";
import type { DaySi } from "./si-rule";
import { markWorkday } from "./workday";

const DAY = "2026-12-16";
const at = (hhmm: string) => Date.parse(`${DAY}T${hhmm}:00-03:00`);
const CASA: [number, number] = [-3.6816, -45.3965];
const OBRA: [number, number] = [-3.7313, -45.2667];
const OUTRA: [number, number] = [-3.8, -45.2];
const stop = (place: [number, number], from: string, to: string, extra: Partial<StopPoint> = {}): StopPoint => ({
  index: 0, kind: "stop", latitude: place[0], longitude: place[1], timestamp: at(from),
  durationMinutes: Math.round((at(to) - at(from)) / 60_000), label: "", title: "Parada", ...extra
});
const end = (hhmm: string): StopPoint => ({ index: 0, kind: "end", latitude: CASA[0], longitude: CASA[1], timestamp: at(hhmm), durationMinutes: 0, label: "", title: "end" });
const NORMAL: DaySi = { kind: "normal" };
const LATER = Date.parse("2026-12-20T12:00:00-03:00");
const day = (stops: StopPoint[], now = LATER) => markWorkday(stops, { day: DAY, now, moved: true, route: [] });
const estimate = (stops: StopPoint[], si: DaySi | null = NORMAL, now = LATER) => estimateLunch(day(stops, now), si, { day: DAY, now });
/** Saiu 07:00, na obra das 08:00 às 16:30, em casa às 17:30. */
const LONG_DAY = [stop(CASA, "00:00", "07:00"), stop(OBRA, "08:00", "16:30"), end("17:30")];

test("parada longa que cobre o almoço, sem SI: 2h saem da jornada, marcadas como estimadas", () => {
  const out = estimate(LONG_DAY);
  expect(out.workday).toMatchObject({ minutes: 630 - 120, lunchMinutes: 120, lunchEstimated: true });
  expect(out.stops[1].lunchInside).toBe(120);
  expect(out.stops[1].durationMinutes).toBe(510);
  expect(out.stops[1].meal).toBeFalsy();
});

test("com SI, com dúvida na SI, sem programação ou sem resposta do SGPO, nada muda", () => {
  const before = day(LONG_DAY);
  const unsure: Array<DaySi | null> = [{ kind: "si", numbers: ["123456"] }, { kind: "check", label: "SI a marcar", detail: null }, { kind: "unplanned" }, null];
  for (const si of unsure) expect(estimate(LONG_DAY, si)).toEqual(before);
});

test("almoço já reconhecido não ganha outro", () => {
  const stops = [stop(CASA, "00:00", "07:00"), stop(OBRA, "08:00", "11:30"), stop(OUTRA, "12:00", "12:50"), stop(OBRA, "13:10", "16:30"), end("17:30")];
  expect(day(stops).workday!.lunchMinutes).toBe(50);
  expect(estimate(stops)).toEqual(day(stops));
});

test("a parada precisa ter espaço para as 2h entre 11h e 15h", () => {
  const morning = [stop(CASA, "00:00", "07:00"), stop(OBRA, "08:00", "12:30"), end("17:30")];
  const afternoon = [stop(CASA, "00:00", "07:00"), stop(OBRA, "13:30", "17:00"), end("17:30")];
  const exact = [stop(CASA, "00:00", "07:00"), stop(OBRA, "08:00", "13:00"), end("17:30")];
  expect(estimate(morning).workday!.lunchMinutes).toBeUndefined();
  expect(estimate(afternoon).workday!.lunchMinutes).toBeUndefined();
  expect(estimate(exact).workday!.lunchMinutes).toBe(120);
});

test("ninguém almoça nas 2 primeiras horas do turno", () => {
  const late = [stop(CASA, "00:00", "11:30"), stop(OBRA, "11:50", "18:30"), end("19:30")];
  expect(day(late).workday!.minutes).toBeGreaterThan(360);
  expect(estimate(late).workday!.lunchMinutes).toBeUndefined();
});

test("jornada de até 6h não tem almoço", () => {
  const short = [stop(CASA, "00:00", "09:00"), stop(OBRA, "09:30", "14:20"), stop(CASA, "15:00", "23:59")];
  expect(day(short).workday!.minutes).toBe(360);
  expect(estimate(short).workday!.lunchMinutes).toBeUndefined();
});

test("carro na oficina não é a equipe almoçando", () => {
  const marked = day(LONG_DAY);
  const stops = marked.stops.map((item, index) => (index === 1 ? { ...item, workshop: {} as StopPoint["workshop"] } : item));
  expect(estimateLunch({ ...marked, stops }, NORMAL, { day: DAY, now: LATER }).workday!.lunchMinutes).toBeUndefined();
});

test("hoje, só desconta depois que as 2h couberam na parada", () => {
  const until = (now: string) => estimate([stop(CASA, "00:00", "06:00"), stop(OBRA, "07:00", now)], NORMAL, at(now)).workday!;
  expect(until("12:40")).toMatchObject({ end: null, minutes: 400 });
  expect(until("13:00")).toMatchObject({ end: null, minutes: 420 - 120, lunchEstimated: true });
});

test("só pergunta a SI quando a resposta pode mudar o dia", () => {
  expect(needsSi(day(LONG_DAY), { day: DAY, now: LATER })).toBe(true);
  expect(needsSi(day([stop(CASA, "00:00", "07:00"), stop(OBRA, "08:00", "10:00"), end("17:30")]), { day: DAY, now: LATER })).toBe(false);
  expect(needsSi({ workday: null, stops: [] }, { day: DAY, now: LATER })).toBe(false);
});

test("o resumo do dia tira as 2h do tempo parado, não do deslocamento", () => {
  const input = (result: ReturnType<typeof day>) => insightOfDay({ day: DAY, distanceKm: 50, ...result });
  const [before, after] = [input(day(LONG_DAY)), input(estimate(LONG_DAY))];
  expect(after.movingMinutes).toBe(before.movingMinutes!);
  expect(after.fieldMinutes).toBe(before.fieldMinutes - 120);
  expect(after.overtimeMinutes).toBe(0);
  expect(before.overtimeMinutes).toBe(120);
  expect([after.lunchMinutes, after.lunchEstimated, before.lunchEstimated]).toEqual([120, true, false]);
  expect(workedMinutes(estimate(LONG_DAY).stops[1])).toBe(390);
});
