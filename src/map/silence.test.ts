import { expect, test } from "bun:test";
import { silentSpans } from "./silence";

const at = (clock: string) => Date.parse(`2026-12-22T${clock}:00-03:00`);
const point = (clock: string) => ({ timestamp: at(clock) });
const stop = (clock: string, minutes: number, stayMinutes?: number) => ({ kind: "stop" as const, timestamp: at(clock), durationMinutes: minutes, ...(stayMinutes ? { stayMinutes } : {}) });

test("sem sinal e sem parada por 30 minutos ou mais", () => {
  const route = ["05:30", "06:00", "13:00", "13:20", "13:49"].map(point);
  expect(silentSpans(route, [])).toEqual([[at("05:30"), at("06:00")], [at("06:00"), at("13:00")]]);
});

test("carro parado também não manda pontos: a parada cobre o intervalo, com um respiro nas pontas", () => {
  const route = [point("06:00"), point("08:00"), point("08:10")];
  expect(silentSpans(route, [stop("06:05", 110)])).toEqual([]);
  expect(silentSpans(route, [stop("06:05", 20)])).toEqual([[at("06:25"), at("08:00")]]);
  // A que atravessa a meia-noite vale pela duração inteira.
  expect(silentSpans(route, [stop("05:00", 60, 175)])).toEqual([]);
});

test("percurso vazio não tem o que dizer", () => expect(silentSpans([], [])).toEqual([]));
