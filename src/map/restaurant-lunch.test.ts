import { expect, test } from "bun:test";
import type { StopPoint } from "../types";
import { insightOfDay } from "./day-insights";
import { estimateLunch } from "./estimated-lunch";
import { fillRestaurantLunch, joinRestaurantLunch } from "./restaurant-lunch";
import type { TeamPlace } from "./team-places";
import { markWorkday } from "./workday";

const DAY = "2026-12-16";
const at = (hhmm: string) => Date.parse(`${DAY}T${hhmm}:00-03:00`);
const CASA: [number, number] = [-3.6816, -45.3965];
const OBRA: [number, number] = [-3.7313, -45.2667];
const RESTAURANTE: [number, number] = [-3.7, -45.3];
const DESCANSO: [number, number] = [-3.705, -45.31];
/** Uns 12 km adiante. */
const LONGE: [number, number] = [-3.8, -45.35];
const PLACES: TeamPlace[] = [
  { name: "Restaurante Teste", kind: "food", latitude: RESTAURANTE[0], longitude: RESTAURANTE[1] },
  { name: "Hotel Teste", kind: "hotel", latitude: OBRA[0], longitude: OBRA[1] }
];
const WHEN = { day: DAY, now: Date.parse("2026-12-20T12:00:00-03:00") };
const stop = (place: [number, number], from: string, to: string, extra: Partial<StopPoint> = {}): StopPoint => ({
  index: 0, kind: "stop", latitude: place[0], longitude: place[1], timestamp: at(from),
  durationMinutes: Math.round((at(to) - at(from)) / 60_000), label: "", title: "Parada", ...extra
});
const end = (hhmm: string): StopPoint => ({ index: 0, kind: "end", latitude: CASA[0], longitude: CASA[1], timestamp: at(hhmm), durationMinutes: 0, label: "", title: "end" });
const mark = (...middle: StopPoint[]) => markWorkday([stop(CASA, "00:00", "07:00"), stop(OBRA, "08:00", "11:30"), ...middle, end("17:30")], { ...WHEN, moved: true, route: [] });
const join = (...middle: StopPoint[]) => joinRestaurantLunch(mark(...middle), PLACES);
const fill = (...middle: StopPoint[]) => fillRestaurantLunch(mark(...middle), PLACES, WHEN);
const meals = (stops: StopPoint[]) => stops.filter((item) => item.meal).map((item) => item.durationMinutes);
/** O dia típico: 27 min no restaurante, 5 de caminho e 1h40 parado em outro lugar. */
const TWO_PARTS = [stop(RESTAURANTE, "12:00", "12:27"), stop(DESCANSO, "12:32", "14:12"), stop(OBRA, "14:40", "16:30")];

test("restaurante e parada longa em seguida são um almoço só, e os dois saem da jornada", () => {
  const before = mark(...TWO_PARTS);
  expect([before.workday!.lunchMinutes, meals(before.stops)]).toEqual([100, [100]]);
  const after = join(...TWO_PARTS);
  expect(after.workday).toMatchObject({ lunchMinutes: 127, minutes: before.workday!.minutes - 27 });
  expect(meals(after.stops)).toEqual([27, 100]);
  expect(after.stops[2].place).toBe("Restaurante Teste");
  // O tempo no restaurante sai do serviço, e o deslocamento continua o mesmo.
  const [a, b] = [before, after].map((result) => insightOfDay({ day: DAY, distanceKm: 50, ...result }));
  expect([b.fieldMinutes, b.movingMinutes]).toEqual([a.fieldMinutes - 27, a.movingMinutes]);
});

test("vale também quando o restaurante vem depois, ou fica junto de um posto", () => {
  expect(join(stop(DESCANSO, "11:50", "13:10"), stop(RESTAURANTE, "13:20", "13:40")).workday!.lunchMinutes).toBe(100);
  const beside = join(stop(RESTAURANTE, "12:00", "12:27", { isFuelStop: true, fuelStationName: "Posto" }), stop(DESCANSO, "12:32", "14:12"));
  expect(beside.workday!.lunchMinutes).toBe(127);
  expect([beside.stops[2].meal, beside.stops[2].isFuelStop, beside.stops[2].fuelStationName]).toEqual([true, false, null]);
});

test("não é a outra parte do almoço: longe no tempo, comprido demais, com o cartão do combustível, na obra, na base ou na oficina", () => {
  const alone = (extra: Partial<StopPoint>) => join(stop(RESTAURANTE, "12:00", "12:27", extra), stop(DESCANSO, "12:32", "14:12"));
  for (const extra of [{ isFuelStop: true, fuelRefillId: "1" }, { plan: { inside: true, distanceM: 50 } }, { baseName: "Base" }, { workshop: {} as StopPoint["workshop"] }]) expect(alone(extra).workday!.lunchMinutes).toBe(100);
  expect(join(stop(RESTAURANTE, "10:40", "11:00"), stop(DESCANSO, "11:50", "13:10")).workday!.lunchMinutes).toBe(80);
  expect(join(stop(RESTAURANTE, "11:35", "12:45"), stop(DESCANSO, "12:50", "15:10")).workday!.lunchMinutes).toBe(140);
});

test("a mais de 3 km é outra parada, não a outra parte do almoço", () => {
  const far = [stop(RESTAURANTE, "11:40", "12:00"), stop(LONGE, "12:25", "14:00")];
  expect(join(...far)).toEqual(mark(...far));
});

test("almoçou no restaurante junto do posto e seguiu viagem: o almoço é ele, e a parada curta lá na frente volta a ser serviço", () => {
  // O SOX2E59 em 22/12: 1h11 na churrascaria, 23 km de estrada e mais 34 min parado.
  const trip = [stop(RESTAURANTE, "12:11", "13:22", { isFuelStop: true, fuelStationName: "Posto" }), stop(LONGE, "13:58", "14:32")];
  const before = mark(...trip);
  expect(meals(before.stops)).toEqual([34]);
  const after = join(...trip);
  expect(after.workday).toMatchObject({ lunchMinutes: 71, minutes: before.workday!.minutes + 34 - 71 });
  expect(after.stops.filter((item) => item.meal).map((item) => item.place)).toEqual(["Restaurante Teste"]);
  // Mais curto que a outra parada, ou com menos de 30 min, não toma o lugar dela.
  const shorter = [stop(RESTAURANTE, "12:11", "12:51", { isFuelStop: true }), stop(LONGE, "13:20", "14:20")];
  expect(join(...shorter)).toEqual(mark(...shorter));
});

test("almoço já no restaurante, ou nenhum restaurante conhecido por perto: nada muda", () => {
  const eaten = [stop(RESTAURANTE, "12:00", "13:00"), stop(RESTAURANTE, "13:10", "13:30")];
  expect(join(...eaten)).toEqual(mark(...eaten));
  const unknown = [stop(DESCANSO, "12:00", "12:27"), stop(DESCANSO, "12:32", "14:12")];
  expect(join(...unknown)).toEqual(mark(...unknown));
  expect(joinRestaurantLunch(mark(...TWO_PARTS), [])).toEqual(mark(...TWO_PARTS));
  // Hotel da lista não é restaurante.
  expect(join(stop(OBRA, "12:00", "12:27"), stop(DESCANSO, "12:32", "14:12")).workday!.lunchMinutes).toBe(100);
});

test("dia sem almoço reconhecido: a parada de 15 min ou mais no restaurante é o almoço", () => {
  const short = [stop(RESTAURANTE, "12:00", "12:25"), stop(OBRA, "12:50", "16:30")];
  expect(mark(...short).workday!.lunchMinutes).toBeUndefined();
  const out = fill(...short);
  expect(out.workday).toMatchObject({ lunchMinutes: 25, minutes: mark(...short).workday!.minutes - 25 });
  expect(out.workday!.lunchEstimated).toBeUndefined();
  expect(meals(out.stops)).toEqual([25]);
  // Quem já tem almoço, trabalhou até 6h ou parou fora da hora fica como está.
  expect(fill(...TWO_PARTS)).toEqual(mark(...TWO_PARTS));
  expect(fill(stop(RESTAURANTE, "15:00", "15:25")).workday!.lunchMinutes).toBeUndefined();
  const half = markWorkday([stop(CASA, "00:00", "07:00"), stop(RESTAURANTE, "12:00", "12:25"), stop(CASA, "13:00", "23:59", { stayMinutes: 1000 })], { ...WHEN, moved: true, route: [] });
  expect(fillRestaurantLunch(half, PLACES, WHEN)).toEqual(half);
});

test("logo depois de sair, o restaurante é café, não almoço", () => {
  const late = markWorkday([stop(CASA, "00:00", "10:40"), stop(RESTAURANTE, "11:00", "11:25"), stop(OBRA, "12:00", "18:30"), end("19:30")], { ...WHEN, moved: true, route: [] });
  expect(fillRestaurantLunch(late, PLACES, WHEN)).toEqual(late);
});

test("as 2 horas da regra valem mais que os minutos do restaurante quando a parada longa cobre o almoço", () => {
  const seen = joinRestaurantLunch(mark(stop(RESTAURANTE, "11:35", "11:55"), stop(OBRA, "12:10", "16:30")), PLACES);
  const estimated = fillRestaurantLunch(estimateLunch(seen, { kind: "normal" }, WHEN), PLACES, WHEN);
  expect(estimated.workday).toMatchObject({ lunchMinutes: 120, lunchEstimated: true });
  // Com SI não se estima: fica só o que o carro mostrou.
  expect(fillRestaurantLunch(estimateLunch(seen, { kind: "si", numbers: ["123456"] }, WHEN), PLACES, WHEN).workday!.lunchMinutes).toBe(20);
});
