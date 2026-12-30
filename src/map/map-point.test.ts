import { expect, test } from "bun:test";
import type { StopPoint } from "../types";
import { pickedStops, pointCard } from "./map-point";

const at = (clock: string, day = "2026-12-23") => Date.parse(`${day}T${clock}:00-03:00`);
const stop = (clock: string, extra: Partial<StopPoint> = {}): StopPoint => ({
  index: 1, kind: "stop", latitude: -4.12, longitude: -44.12, timestamp: at(clock), durationMinutes: 31, label: "1", title: "Parada · 31 min", ...extra
});
const TZ = "America/Fortaleza";
const card = (point: StopPoint, route: Parameters<typeof pointCard>[1] = []) => pointCard(point, route, { timeZone: TZ, place: () => "a 7 km de Peritoró" });

test("parada: número, o que foi, chegada, saída, quanto ficou e onde", () => {
  expect(card(stop("09:10", { pointLabel: "7" }))).toEqual({
    title: "Ponto 7 · Parada",
    lines: ["23/12 · 09:10 às 09:41", "Ficou 31 min", "A 7 km de Peritoró", "-4.12000, -44.12000"]
  });
});

test("diz se foi na programação e a que distância da obra", () => {
  expect(card(stop("09:10", { pointLabel: "2", plan: { inside: false, distanceM: 2340 } })).title).toBe("Ponto 2 · Fora da programação");
  expect(card(stop("09:10", { plan: { inside: false, distanceM: 2340 } })).lines).toContain("A 2,3 km da obra mais próxima");
  expect(card(stop("09:10", { plan: { inside: true, distanceM: 300 } }))).toMatchObject({ title: "Na programação" });
  expect(card(stop("09:10", { plan: { inside: true, distanceM: 300 } })).lines).toContain("A 300 m da obra");
});

test("almoço, descanso, posto, hotel, base e apoio são chamados pelo que são", () => {
  const title = (extra: Partial<StopPoint>) => card(stop("12:00", extra)).title;
  expect(title({ meal: true, plan: { inside: true, distanceM: 10 } })).toBe("Almoço");
  expect(title({ rest: true, isHotelStop: true })).toBe("Descanso");
  expect(title({ isFuelStop: true, fuelStationName: "Posto Ipiranga" })).toBe("Posto Ipiranga");
  expect(title({ isFuelStop: true, fuelStationName: "Ipiranga" })).toBe("Posto Ipiranga");
  expect(title({ isFuelStop: true })).toBe("Posto");
  expect(title({ isHotelStop: true, hotelName: "Hotel Central" })).toBe("Hotel Central");
  expect(title({ baseName: "Base Bacabal" })).toBe("Base Bacabal");
  expect(title({ support: true })).toBe("Ponto de apoio");
  expect(card(stop("12:00", { isFuelStop: true, fuelLiters: 42.5 })).lines).toContain("Abasteceu 42,5 L");
});

test("salto de GPS: de quando a quando ficou sem sinal e quanto andou", () => {
  const route = [
    { latitude: -4, longitude: -44, timestamp: at("10:02"), speed: 60 },
    { latitude: -4.12, longitude: -44.12, timestamp: at("10:31"), speed: 50, gapBefore: true }
  ];
  const jump = stop("10:31", { kind: "jump", anchor: true, durationMinutes: 0, jumpMeters: 14_700, title: "Salto de GPS · 14,7 km" });
  expect(card(jump, route)).toEqual({
    title: "Salto de GPS · 14,7 km",
    lines: ["Sem sinal das 10:02 às 10:31", "O caminho entre os dois pontos não foi registrado", "A 7 km de Peritoró", "-4.12000, -44.12000"]
  });
  expect(card(jump).lines[0]).toBe("O sinal voltou às 10:31");
  // Dois registros no mesmo minuto: não houve silêncio, o GPS é que pulou.
  expect(card(jump, [{ ...route[0], timestamp: at("10:31") }, route[1]]).lines[0]).toBe("O GPS pulou este trecho às 10:31");
});

test("início, fim e último sinal mostram a hora", () => {
  expect(card(stop("07:01", { kind: "start", durationMinutes: 0 }))).toMatchObject({ title: "Início", lines: ["23/12 · 07:01", "A 7 km de Peritoró", "-4.12000, -44.12000"] });
  expect(card(stop("18:00", { kind: "end", durationMinutes: 0 })).title).toBe("Fim");
  expect(card(stop("18:00", { kind: "end", durationMinutes: 0, lastSignal: true })).title).toBe("Último sinal");
});

test("sem cidade por perto, a linha do lugar não aparece", () => {
  expect(pointCard(stop("09:10"), [], { timeZone: TZ, place: () => null }).lines).toEqual(["23/12 · 09:10 às 09:41", "Ficou 31 min", "-4.12000, -44.12000"]);
});

test("marcador com dois números traz as duas paradas; marca empilhada vem depois da parada", () => {
  const stops = [stop("08:00", { pointLabel: "3" }), stop("11:00", { pointLabel: "5" }), stop("09:10", { pointLabel: "7" }), stop("09:05", { kind: "jump", anchor: true, durationMinutes: 0 })];
  expect(pickedStops(stops, [{ number: "3·5", at: at("11:00") }]).map((item) => item.pointLabel)).toEqual(["3", "5"]);
  expect(pickedStops(stops, [{ number: "", at: at("09:05") }, { number: "7", at: at("09:10") }]).map((item) => item.kind)).toEqual(["stop", "jump"]);
  // O mesmo marcador lido duas vezes pelo mapa não repete.
  expect(pickedStops(stops, [{ number: "7", at: at("09:10") }, { number: "7", at: at("09:10") }])).toHaveLength(1);
  expect(pickedStops(stops, [{ number: "9", at: 1 }])).toEqual([]);
});

test("parada curta diz que é curta, sem número", () => {
  expect(card(stop("09:10", { durationMinutes: 10, brief: true }))).toMatchObject({ title: "Parada curta", lines: ["23/12 · 09:10 às 09:20", "Ficou 10 min", "A 7 km de Peritoró", "-4.12000, -44.12000"] });
  expect(card(stop("09:10", { durationMinutes: 10, brief: true, isFuelStop: true, fuelStationName: "Ipiranga" })).title).toBe("Posto Ipiranga");
});

test("almoço e descanso dizem o nome do lugar quando ele é conhecido", () => {
  const title = (extra: Partial<StopPoint>) => card(stop("12:00", extra)).title;
  expect(title({ meal: true, place: "Restaurante A" })).toBe("Almoço · Restaurante A");
  expect(title({ rest: true, place: "Hotel A" })).toBe("Descanso · Hotel A");
});

test("almoço estimado dentro da parada: diz quanto saiu da jornada", () => {
  const { title, lines } = card(stop("09:10", { durationMinutes: 400, lunchInside: 120 }));
  expect(title).toBe("Parada");
  expect(lines.slice(1, 3)).toEqual(["Ficou 6h40", "Almoço estimado de 2h00, descontado da jornada"]);
});
