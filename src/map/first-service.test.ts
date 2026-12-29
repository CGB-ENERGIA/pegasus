import { describe, expect, test } from "bun:test";
import type { StopPoint } from "../types";
import { firstServiceBases, firstServiceEvent, firstServiceRows, typicalFirstService } from "./first-service";
import { tripTime } from "./trip-time";

const DAY = "2026-12-22";
const at = (clock: string, day = DAY) => Date.parse(`${day}T${clock}:00-03:00`);
const KM = 1 / 111.195;
const stop = (from: string, minutes: number, km: number, change: Partial<StopPoint> = {}): StopPoint => ({ index: 1, kind: "stop", latitude: -4 + km * KM, longitude: -44, timestamp: at(from), durationMinutes: minutes, label: "", title: "", ...change });
const bed = stop("00:00", 420, 0, { rest: true });
const workday = { start: at("07:00"), end: at("17:00"), minutes: 600 };

describe("da saída ao primeiro serviço", () => {
  test("conta até a primeira parada de serviço, com a distância e o tempo de estrada", () => {
    const event = firstServiceEvent(DAY, workday, [bed, stop("08:38", 60, 23.9), stop("11:00", 90, 30)])!;
    expect(event).toMatchObject({ day: DAY, arrivedAt: at("07:00"), departedAt: at("08:38"), durationMinutes: 98, kind: "first" });
    expect(event.straightKm!).toBeCloseTo(23.9, 1);
    expect(event.roadMinutes!).toBeCloseTo(tripTime([23_900])!.typical, 0);
  });
  test("posto, base, almoço, oficina e parada curta não são serviço", () => {
    const stops = [bed, stop("07:20", 20, 1, { isFuelStop: true }), stop("07:50", 30, 1, { baseName: "Base Bacabal" }), stop("08:30", 10, 5), stop("08:45", 40, 5, { workshop: {} as never }), stop("12:00", 60, 9, { meal: true }), stop("13:30", 60, 10)];
    expect(firstServiceEvent(DAY, workday, stops)!.departedAt).toBe(at("13:30"));
  });
  test("quem rodou na virada da noite e dormiu depois conta a partir de quando levantou", () => {
    const night = { ...workday, start: at("00:06") };
    const event = firstServiceEvent(DAY, night, [stop("00:00", 6, 0, { rest: true }), stop("00:40", 440, 12, { rest: true }), stop("08:44", 60, 22)])!;
    expect(event).toMatchObject({ arrivedAt: at("08:00"), departedAt: at("08:44"), durationMinutes: 44 });
    expect(event.straightKm!).toBeCloseTo(10, 1);
  });
  test("saída de madrugada é plantão, e à tarde é outro turno: não medem demora para começar", () => {
    const leaving = (clock: string, minutes: number) => firstServiceEvent(DAY, { ...workday, start: at(clock) }, [stop("00:00", minutes, 0, { rest: true }), stop("15:30", 60, 10)]);
    expect([leaving("04:59", 299), leaving("05:00", 300), leaving("11:59", 719), leaving("12:00", 720)].map((event) => event !== null)).toEqual([false, true, true, false]);
  });
  test("rastreador mudo entre a saída e o serviço: não se sabe o que a equipe fez, e o dia fica de fora", () => {
    const stops = [bed, stop("14:11", 73, 20)];
    const silent = (from: string, to: string) => firstServiceEvent(DAY, workday, stops, [[at(from), at(to)]]);
    expect(silent("07:08", "13:05")).toBeNull();
    expect(silent("16:00", "17:00")).not.toBeNull();
    // Mudo antes de sair, com o carro na garagem, não atrapalha: só sobra uma ponta de minutos.
    expect(silent("05:00", "07:10")).not.toBeNull();
  });
  test("sem saber de onde ou quando saiu, ou sem serviço no dia, não há número", () => {
    const service = stop("08:00", 60, 10);
    expect(firstServiceEvent(DAY, null, [bed, service])).toBeNull();
    expect(firstServiceEvent(DAY, { ...workday, carried: true }, [bed, service])).toBeNull();
    expect(firstServiceEvent(DAY, { ...workday, arrived: true }, [bed, service])).toBeNull();
    expect(firstServiceEvent(DAY, workday, [service])).toBeNull();
    expect(firstServiceEvent(DAY, workday, [bed])).toBeNull();
  });
});

const event = (day: string, minutes: number, roadMinutes: number, straightKm = 10) => ({ day, placeName: "", arrivedAt: at("07:00", day), departedAt: at("07:00", day) + minutes * 60_000, durationMinutes: minutes, kind: "first" as const, straightKm, roadMinutes });
const team = (plate: string, events: Array<ReturnType<typeof event>>) => ({ vehicle: { id: plate, plate, name: plate }, events });

test("cada equipe fica com o dia típico dela, e quem foi longe não passa na frente de quem demorou", () => {
  const rows = firstServiceRows([
    team("LONGE", [event("2026-12-21", 100, 90, 60)]),
    team("DEMOROU", [event("2026-12-21", 70, 10, 5), event("2026-12-22", 80, 10, 5), event("2026-12-23", 400, 10, 5)]),
    team("NADA", [])
  ], 3);
  expect(rows.map((row) => [row.plate, row.metricLabel, row.totalMinutes])).toEqual([["DEMOROU", "1h20", 80], ["LONGE", "1h40", 100]]);
  expect(rows[1].placeName).toBe("a 60 km, 1h30 de estrada");
});

test("num período longo, um dia solto não põe a equipe no topo", () => {
  const steady = team("TRES", [event("2026-12-21", 60, 20), event("2026-12-22", 60, 20), event("2026-12-23", 60, 20)]);
  const rows = firstServiceRows([team("UM", [event("2026-12-21", 500, 20)]), steady], 10);
  expect(rows.map((row) => row.plate)).toEqual(["TRES", "UM"]);
});

test("por base: o valor típico e o que passou da estrada; sem base não entra", () => {
  const rows = firstServiceRows([team("A", [event("2026-12-21", 60, 20), event("2026-12-22", 40, 20)]), team("B", [event("2026-12-21", 90, 20)]), team("C", [event("2026-12-21", 30, 25)]), team("D", [event("2026-12-21", 999, 1)])], 2);
  const base = (row: { plate: string }) => ({ A: "STI", B: "STI", C: "PDS" })[row.plate] ?? "";
  expect(firstServiceBases(rows, base)).toEqual([{ base: "STI", minutes: 60, beyond: 40, days: 3 }, { base: "PDS", minutes: 30, beyond: 5, days: 1 }]);
  expect(typicalFirstService(rows)).toBe(60);
  expect(typicalFirstService([])).toBeNull();
});
