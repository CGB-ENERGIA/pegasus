import { expect, test } from "bun:test";
import type { StopPoint } from "../types";
import { insightOfDay, overtimeMinutes, scheduleRows, scheduledMinutes, totalInsights, OVERTIME_TOLERANCE_MIN, type InsightInput } from "./day-insights";

const at = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00-03:00`);
const stop = (minutes: number, extra: Partial<StopPoint> = {}): StopPoint => ({
  index: 0, kind: "stop", latitude: 0, longitude: 0, timestamp: 0,
  durationMinutes: minutes, label: "", title: "Parada", ...extra
});
const trace = (day: string, stops: StopPoint[], minutes: number | null, end: number | null = at(day, "18:00")): InsightInput => ({
  day,
  stops,
  distanceKm: 100,
  workday: minutes === null ? null : { start: at(day, "07:00"), end, minutes }
});

const SEG = "2026-12-14";
const QUI = "2026-12-17";
const SEX = "2026-12-18";
const SAB = "2026-12-19";
const DOM = "2026-12-20";
const FERIADO = "2026-12-25"; // sexta, Natal

test("carga do dia: seg a qui 8h30, sexta 8h, fim de semana e feriado 0", () => {
  expect(scheduledMinutes(SEG)).toBe(510);
  expect(scheduledMinutes(QUI)).toBe(510);
  expect(scheduledMinutes(SEX)).toBe(480);
  expect(scheduledMinutes(SAB)).toBe(0);
  expect(scheduledMinutes(DOM)).toBe(0);
  expect(scheduledMinutes(FERIADO)).toBe(0);
});

test("hora extra: acima da carga do dia, com 10 min de tolerância", () => {
  expect(overtimeMinutes(QUI, 510)).toBe(0);
  expect(overtimeMinutes(QUI, 400)).toBe(0);
  expect(overtimeMinutes(QUI, 520)).toBe(0);
  expect(overtimeMinutes(QUI, 521)).toBe(11);
  expect(overtimeMinutes(SEX, 570)).toBe(90);
});

test("fim de semana e feriado: toda a jornada é extra", () => {
  expect(overtimeMinutes(SAB, 300)).toBe(300);
  expect(overtimeMinutes(FERIADO, 120)).toBe(120);
  expect(overtimeMinutes(DOM, 8)).toBe(0);
});

test("o dia separa deslocamento, postos, hotel, base, apoio e campo, sem contar nada duas vezes", () => {
  const insight = insightOfDay(trace(QUI, [
    stop(20, { isFuelStop: true }),
    stop(15, { isFuelStop: true, baseName: "Base Bacabal" }), // posto e base: conta só como posto
    stop(30, { isHotelStop: true }),
    stop(40, { baseName: "Base Bacabal" }),
    stop(25, { support: true }),
    stop(180),
    stop(600, { rest: true }),
    stop(90, { meal: true })
  ], 700));
  expect(insight.workedMinutes).toBe(700);
  expect(insight.fuelStops).toBe(2);
  expect(insight.fuelMinutes).toBe(35);
  expect(insight.hotelMinutes).toBe(30);
  expect(insight.baseMinutes).toBe(40);
  expect(insight.supportMinutes).toBe(25);
  expect(insight.fieldMinutes).toBe(180);
  expect(insight.movingMinutes).toBe(700 - (35 + 30 + 40 + 25 + 180));
  expect(insight.overtimeMinutes).toBe(190);
  expect(insight.km).toBe(100);
});

test("almoço vem da jornada calculada", () => {
  const t = trace(QUI, [], 500);
  t.workday!.lunchMinutes = 75;
  expect(insightOfDay(t).lunchMinutes).toBe(75);
});

test("sem jornada ou com jornada em andamento não inventa número", () => {
  const sem = insightOfDay(trace(QUI, [stop(30)], null));
  expect(sem.workedMinutes).toBeNull();
  expect(sem.movingMinutes).toBeNull();
  expect(sem.overtimeMinutes).toBeNull();
  const andando = insightOfDay(trace(QUI, [stop(30)], 600, null));
  expect(andando.inProgress).toBe(true);
  expect(andando.workedMinutes).toBe(600);
  expect(andando.overtimeMinutes).toBeNull();
});

test("o total soma os dias com dado e deixa de fora o que não dá para afirmar", () => {
  const dia1 = insightOfDay(trace(QUI, [stop(20, { isFuelStop: true })], 600)); // +90
  const dia2 = insightOfDay(trace(SEX, [stop(10, { isFuelStop: true })], 500)); // +20
  const sem = insightOfDay(trace(SEG, [], null));
  const andando = insightOfDay(trace(SAB, [], 300, null));
  const total = totalInsights([dia1, dia2, sem, andando]);
  expect(total.days).toBe(4);
  expect(total.daysWithWorkday).toBe(3);
  expect(total.workedMinutes).toBe(600 + 500 + 300);
  expect(total.fuelStops).toBe(2);
  expect(total.fuelMinutes).toBe(30);
  expect(total.overtimeMinutes).toBe(110);
  expect(total.overtimeDays).toBe(2);
  expect(total.inProgressDays).toBe(1);
  expect(total.km).toBe(100 * 4);
});

test("o total de dias sem nenhuma jornada não quebra", () => {
  const total = totalInsights([insightOfDay(trace(QUI, [], null))]);
  expect(total.workedMinutes).toBe(0);
  expect(total.movingShare).toBeNull();
  expect(total.overtimeMinutes).toBe(0);
});

test("o horário explicado na tela é o mesmo que a conta usa", () => {
  const rows = scheduleRows();
  expect(rows.map((row) => row.label)).toEqual(["Segunda a quinta", "Sexta", "Sábado, domingo e feriado"]);
  expect(rows[0]).toMatchObject({ windows: ["07:00–12:00", "14:00–17:30"], minutes: 510 });
  expect(rows[1]).toMatchObject({ windows: ["07:00–12:00", "14:00–17:00"], minutes: 480 });
  expect(rows[2]).toMatchObject({ windows: [], minutes: 0 });
  expect(rows[0].minutes).toBe(scheduledMinutes(QUI));
  expect(rows[1].minutes).toBe(scheduledMinutes(SEX));
  expect(rows[2].minutes).toBe(scheduledMinutes(SAB));
  expect(OVERTIME_TOLERANCE_MIN).toBe(10);
});
