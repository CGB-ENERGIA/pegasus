import { expect, test } from "bun:test";
import type { Coordinate, StopPoint } from "../types";
import { markWorkday } from "./workday";

const at = (hhmm: string, day = "2026-12-16") => Date.parse(`${day}T${hhmm}:00-03:00`);
const HOTEL: [number, number] = [-3.6671, -45.3845];
const CASA: [number, number] = [-3.6816, -45.3965];
const OBRA: [number, number] = [-3.7313, -45.2667];
const stop = (place: [number, number], from: number, to: number, extra: Partial<StopPoint> = {}): StopPoint => ({
  index: 0, kind: "stop", latitude: place[0], longitude: place[1], timestamp: from,
  durationMinutes: Math.round((to - from) / 60_000), label: "", title: "Parada", ...extra
});
const point = (kind: "start" | "end", place: [number, number], ts: number): StopPoint => ({
  index: 0, kind, latitude: place[0], longitude: place[1], timestamp: ts, durationMinutes: 0, label: "", title: kind
});
const run = (stops: StopPoint[], extra: { now?: number; moved?: boolean; route?: Coordinate[] } = {}) =>
  markWorkday(stops, { day: "2026-12-16", now: extra.now ?? at("12:00", "2026-12-20"), moved: extra.moved ?? true, route: extra.route ?? [] });
const hm = (ts: number | null) => (ts === null ? null : new Date(ts - 3 * 3600_000).toISOString().slice(11, 16));
const rests = (stops: StopPoint[]) => stops.filter((s) => s.rest).map((s) => hm(s.timestamp));

test("dormiu no hotel: a jornada começa na saída dele e o pernoite é descanso", () => {
  const out = run([
    stop(HOTEL, at("18:57", "2026-12-15"), at("07:04"), { isHotelStop: true, hotelName: "Avenida", durationMinutes: 424, stayMinutes: 727 }),
    stop(OBRA, at("08:00"), at("16:30")),
    point("end", HOTEL, at("17:40"))
  ]);
  expect(hm(out.workday!.start)).toBe("07:04");
  expect(hm(out.workday!.end)).toBe("17:40");
  expect(out.stops[0].rest).toBe(true);
  expect(out.stops[1].rest).toBeFalsy();
});

test("o dia do SNQ1J62: 07:53 às 18:30, com o almoço no hotel descontado", () => {
  const out = run([
    stop(CASA, at("07:22"), at("07:53")),
    stop([-3.675, -45.3704], at("08:02"), at("10:55")),
    stop(OBRA, at("11:12"), at("11:45")),
    stop([-3.6834, -45.3965], at("12:08"), at("12:38"), { isFuelStop: true }),
    stop(HOTEL, at("12:42"), at("14:08"), { isHotelStop: true, hotelName: "Avenida" }),
    stop(OBRA, at("14:35"), at("15:22")),
    stop(OBRA, at("15:24"), at("17:50")),
    point("end", HOTEL, at("18:30"))
  ]);
  expect([hm(out.workday!.start), hm(out.workday!.end), out.workday!.minutes]).toEqual(["07:53", "18:30", 637 - 86]);
  expect(rests(out.stops)).toEqual(["07:22"]);
  expect(out.stops[4].meal).toBe(true);
  expect(out.stops[1].meal).toBeFalsy();
});

test("chegou e dormiu na base: a última parada longa é o fim da jornada", () => {
  const out = run([
    stop(CASA, at("00:00"), at("06:30")),
    stop(OBRA, at("08:00"), at("16:00")),
    stop(CASA, at("19:00"), at("23:59"))
  ]);
  expect([hm(out.workday!.start), hm(out.workday!.end)]).toEqual(["06:30", "19:00"]);
  expect(rests(out.stops)).toEqual(["00:00", "19:00"]);
});

test("saiu para jantar e voltou: a jornada terminou na primeira chegada", () => {
  const out = run([
    stop(CASA, at("00:00"), at("06:30")),
    stop(OBRA, at("08:00"), at("17:30")),
    stop(HOTEL, at("18:30"), at("20:00"), { isHotelStop: true }),
    stop([-3.66, -45.36], at("20:10"), at("20:50")),
    stop(HOTEL, at("21:00"), at("23:59"), { isHotelStop: true })
  ]);
  expect(hm(out.workday!.end)).toBe("18:30");
  expect(rests(out.stops)).toEqual(["00:00", "18:30", "20:10", "21:00"]);
});

test("emergência de madrugada conta como jornada, e o sono entre ela e o dia não", () => {
  const out = run([
    stop(CASA, at("00:00"), at("02:00")),
    stop(OBRA, at("02:30"), at("03:30")),
    stop(CASA, at("04:00"), at("08:00")),
    stop(OBRA, at("09:00"), at("17:00")),
    point("end", CASA, at("18:00"))
  ]);
  expect([hm(out.workday!.start), hm(out.workday!.end)]).toEqual(["02:00", "18:00"]);
  expect(rests(out.stops)).toEqual(["00:00", "04:00"]);
  expect(out.workday!.minutes).toBe(16 * 60 - 4 * 60);
});

test("ainda na rua hoje: jornada em andamento, sem fim, contando até agora", () => {
  const out = run([stop(CASA, at("06:50"), at("07:30")), stop(OBRA, at("09:00"), at("11:00"))], { now: at("14:30") });
  expect([hm(out.workday!.start), out.workday!.end, out.workday!.minutes]).toEqual(["07:30", null, 420]);
});

test("hoje, chegou às 18:30 e está parado há horas: a jornada já terminou", () => {
  const out = run([stop(CASA, at("06:50"), at("07:30")), stop(OBRA, at("09:00"), at("17:00")), stop(HOTEL, at("18:30"), at("20:45"))], { now: at("20:45") });
  expect(hm(out.workday!.end)).toBe("18:30");
});

test("sem parada no local de partida: começa no primeiro movimento do GPS", () => {
  const route = [
    { latitude: CASA[0], longitude: CASA[1], timestamp: at("06:58"), speed: 0 },
    { latitude: CASA[0], longitude: CASA[1], timestamp: at("07:05"), speed: 38 },
    { latitude: OBRA[0], longitude: OBRA[1], timestamp: at("08:10"), speed: 40 }
  ];
  const out = run([point("start", CASA, at("06:58")), stop(OBRA, at("08:10"), at("16:00")), point("end", CASA, at("17:20"))], { route });
  expect(hm(out.workday!.start)).toBe("07:05");
});

test("não saiu o dia inteiro: não há jornada e toda parada é descanso", () => {
  const out = run([stop(CASA, at("00:00"), at("23:59"))], { moved: false });
  expect(out.workday).toBeNull();
  expect(out.stops[0].rest).toBe(true);
});

test("sem paradas e sem GPS: não inventa jornada", () => {
  expect(run([]).workday).toBeNull();
});

test("o almoço sai da jornada: parada mais longa de 30 min a 2h30 começando entre 10:30 e 14:00", () => {
  const out = run([
    stop(CASA, at("06:50"), at("07:30")),
    stop(OBRA, at("08:00"), at("11:00")),
    stop(OBRA, at("11:20"), at("11:55")),
    stop([-3.70, -45.30], at("12:10"), at("13:25")),
    stop(OBRA, at("14:30"), at("16:30")),
    point("end", CASA, at("17:30"))
  ]);
  expect(out.stops.filter((s) => s.meal).map((s) => hm(s.timestamp))).toEqual(["12:10"]);
  expect(out.workday!.lunchMinutes).toBe(75);
  expect(out.workday!.minutes).toBe(600 - 75);
});

test("almoço no hotel tem preferência sobre uma parada mais longa", () => {
  const out = run([
    stop(CASA, at("06:50"), at("07:30")),
    stop(OBRA, at("10:40"), at("12:50")),
    stop(HOTEL, at("13:00"), at("13:50"), { isHotelStop: true }),
    point("end", CASA, at("17:30"))
  ]);
  expect(out.stops.filter((s) => s.meal).map((s) => hm(s.timestamp))).toEqual(["13:00"]);
  expect(out.workday!.lunchMinutes).toBe(50);
});

test("posto não é almoço, parada curta não é almoço, serviço de mais de 2h30 não é almoço", () => {
  const out = run([
    stop(CASA, at("06:50"), at("07:30")),
    stop([-3.70, -45.30], at("10:30"), at("10:55")),
    stop(OBRA, at("11:05"), at("13:45")),
    stop([-3.68, -45.39], at("13:55"), at("14:40"), { isFuelStop: true }),
    point("end", CASA, at("17:30"))
  ]);
  expect(out.stops.some((s) => s.meal)).toBe(false);
  expect(out.workday!.lunchMinutes).toBeUndefined();
  expect(out.workday!.minutes).toBe(600);
});

test("parada longa fora do horário de almoço não é almoço", () => {
  const out = run([
    stop(CASA, at("06:50"), at("07:30")),
    stop(OBRA, at("08:30"), at("10:00")),
    stop(OBRA, at("14:30"), at("16:00")),
    point("end", CASA, at("17:30"))
  ]);
  expect(out.stops.some((s) => s.meal)).toBe(false);
});

test("jornada curta, de menos de 6h, não tem almoço descontado", () => {
  const out = run([
    stop(CASA, at("06:50"), at("10:00")),
    stop(OBRA, at("11:30"), at("12:30")),
    point("end", CASA, at("15:10"))
  ]);
  expect(out.stops.some((s) => s.meal)).toBe(false);
  expect(out.workday!.minutes).toBe(310);
});

// --- Turnos que viram a noite, plantão e emergência -------------------------------------------

const APOIO: [number, number] = [-4.54822, -45.12649];
const APOIO_PERTO: [number, number] = [-4.54829, -45.12644];
const D15 = "2026-12-15";
const endAt = (place: [number, number], ts: number, durationMinutes = 0): StopPoint => ({ ...point("end", place, ts), durationMinutes });

test("já rodando na virada do dia: a jornada vem de ontem, começa à meia-noite e o descanso do meio sai da conta", () => {
  const out = run([
    point("start", CASA, at("23:58", D15)),
    stop(OBRA, at("02:41"), at("02:58")),
    stop(APOIO, at("04:05"), at("12:57"), { stayMinutes: 532 }),
    stop(OBRA, at("14:30"), at("16:00")),
    endAt(CASA, at("17:30"))
  ]);
  expect(out.workday!.carried).toBe(true);
  expect([hm(out.workday!.start), hm(out.workday!.end)]).toEqual(["00:00", "17:30"]);
  expect(rests(out.stops)).toEqual(["04:05"]);
  expect(out.workday!.minutes).toBe(17 * 60 + 30 - 532);
});

test("acordou de madrugada de um descanso longo: não é continuação de ontem", () => {
  const out = run([
    point("start", CASA, at("20:00", D15)),
    stop(OBRA, at("08:00"), at("16:00")),
    endAt(CASA, at("17:30"))
  ]);
  expect(out.workday!.carried).toBeUndefined();
});

test("rota resumida que perdeu a manhã não adianta o início: vale o primeiro sinal do dia", () => {
  const route = [
    { latitude: CASA[0], longitude: CASA[1], timestamp: at("00:00"), speed: 0 },
    { latitude: OBRA[0], longitude: OBRA[1], timestamp: at("20:40"), speed: 35 }
  ];
  const out = run([point("start", CASA, at("08:23")), stop(OBRA, at("09:55"), at("10:39")), endAt(HOTEL, at("17:40"))], { route });
  expect(hm(out.workday!.start)).toBe("08:23");
});

test("parou e ficou dias parado: a jornada termina quando ele parou, não quando saiu de novo", () => {
  const sixDaysLater = at("10:52", "2026-12-22");
  const out = run([
    point("start", CASA, at("08:23")),
    stop(OBRA, at("09:55"), at("10:39")),
    endAt(HOTEL, sixDaysLater, (sixDaysLater - at("10:52")) / 60_000)
  ]);
  expect([hm(out.workday!.start), hm(out.workday!.end), out.workday!.minutes]).toEqual(["08:23", "10:52", 149]);
});

test("parada que atravessa o fim do dia, mesmo começando cedo, encerra a jornada onde começou", () => {
  const out = run([
    stop(CASA, at("00:00"), at("06:30")),
    stop(OBRA, at("08:00"), at("11:00")),
    stop(HOTEL, at("12:00"), at("23:59"), { stayMinutes: 1800 })
  ]);
  expect(hm(out.workday!.end)).toBe("12:00");
  expect(rests(out.stops)).toEqual(["00:00", "12:00"]);
});

test("turno que segue depois da meia-noite termina às 24h do dia e avisa que continua", () => {
  const out = run([stop(CASA, at("00:00"), at("06:30")), stop(OBRA, at("08:00"), at("20:00")), endAt(CASA, at("00:01", "2026-12-17"), 2)]);
  expect(out.workday!.end).toBe(at("00:00", "2026-12-17"));
  expect(out.workday!.continues).toBe(true);
});

test("o almoço precisa vir depois de 2h de turno: parada logo depois do descanso não é almoço", () => {
  const out = run([
    point("start", CASA, at("23:58", D15)),
    stop(APOIO, at("04:05"), at("12:57"), { stayMinutes: 532 }),
    stop(OBRA, at("13:39"), at("14:37")),
    stop(OBRA, at("16:00"), at("17:00")),
    endAt(CASA, at("22:00"))
  ]);
  expect(out.stops.some((s) => s.meal)).toBe(false);
  expect(out.workday!.lunchMinutes).toBeUndefined();
});

test("ponto de apoio: parada no lugar onde a equipe descansa não é campo, e o almoço continua sendo almoço", () => {
  const out = run([
    point("start", CASA, at("23:58", D15)),
    stop(APOIO, at("04:05"), at("08:45"), { stayMinutes: 280 }),
    stop(OBRA, at("09:30"), at("11:30")),
    stop(APOIO_PERTO, at("12:00"), at("13:10")),
    stop(APOIO_PERTO, at("15:11"), at("16:28")),
    stop(OBRA, at("17:00"), at("17:30")),
    endAt(CASA, at("22:00"))
  ]);
  expect(out.stops.filter((s) => s.kind === "stop").map((s) => [Boolean(s.meal), Boolean(s.support)])).toEqual([
    [false, false], [false, false], [true, false], [false, true], [false, false]
  ]);
});

test("posto, hotel e base nunca viram ponto de apoio", () => {
  const out = run([
    point("start", CASA, at("23:58", D15)),
    stop(APOIO, at("04:05"), at("08:45"), { stayMinutes: 280 }),
    stop(APOIO_PERTO, at("15:11"), at("16:28"), { isHotelStop: true }),
    stop(APOIO_PERTO, at("16:40"), at("17:20"), { isFuelStop: true }),
    stop(APOIO_PERTO, at("17:30"), at("18:20"), { baseName: "Base Bacabal" }),
    endAt(CASA, at("22:00"))
  ]);
  expect(out.stops.some((s) => s.support)).toBe(false);
});

test("estacionado por dias e saiu de manhã: o início é a saída, não a meia-noite", () => {
  const route = [
    { latitude: CASA[0], longitude: CASA[1], timestamp: at("08:53"), speed: 0 },
    { latitude: OBRA[0], longitude: OBRA[1], timestamp: at("09:25"), speed: 38 }
  ];
  const out = run([point("start", CASA, at("12:04", "2026-12-12")), stop(OBRA, at("09:02"), at("09:24")), stop(OBRA, at("13:00"), at("16:00")), endAt(CASA, at("17:30"))], { route });
  expect(out.workday!.carried).toBeUndefined();
  expect(hm(out.workday!.start)).toBe("08:53");
});

test("parada antiga, de dias antes, no relatório não puxa o início para trás do dia", () => {
  const route = [
    { latitude: CASA[0], longitude: CASA[1], timestamp: at("11:56"), speed: 0 },
    { latitude: OBRA[0], longitude: OBRA[1], timestamp: at("12:10"), speed: 30 }
  ];
  const out = run([stop(CASA, at("10:54", "2026-12-13"), at("11:19", "2026-12-13")), stop(OBRA, at("12:32"), at("14:36")), endAt(HOTEL, at("17:30"))], { route });
  expect(hm(out.workday!.start)).toBe("11:56");
});
