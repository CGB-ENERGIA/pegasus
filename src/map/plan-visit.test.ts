import { describe, expect, test } from "bun:test";
import type { Coordinate, PlannedWork, StopPoint } from "../types";
import { visitsOf, type VisitTrace } from "./plan-visit";

const DAY = "2026-12-22";
const at = (clock: string) => Date.parse(`${DAY}T${clock}:00-03:00`);
/** ~1 km de latitude. */
const KM = 1 / 111.2;
const SITE = { latitude: -4, longitude: -45 };

const work = (change: Partial<PlannedWork> = {}): PlannedWork => ({
  id: 1, order: 1, time: "08:00", status: "PROGRAMADA", kind: null, category: "obra", pep: "MA-1", note: "440", city: "BACABAL", ...SITE, points: [], ...change
});
const stop = (from: string, minutes: number, km: number, change: Partial<StopPoint> = {}): StopPoint => ({
  index: 1, kind: "stop", latitude: SITE.latitude + km * KM, longitude: SITE.longitude, timestamp: at(from), durationMinutes: minutes, label: "", title: "", ...change
});
const point = (clock: string, km: number, speed = 40): Coordinate => ({ latitude: SITE.latitude + km * KM, longitude: SITE.longitude, timestamp: at(clock), speed });
const trace = (route: Coordinate[], stops: StopPoint[], change: Partial<VisitTrace> = {}): VisitTrace => ({ route, stops, moved: true, ...change });
const one = (works: PlannedWork[], given: VisitTrace | null, open = false) => visitsOf(works, { vehicle: true, trace: given, open })[0];

describe("foi à obra", () => {
  test("parou dentro da região: chegada, saída e o tempo parado", () => {
    const visit = one([work()], trace([point("07:00", 30), point("08:10", 1), point("16:00", 30)], [stop("08:10", 120, 1), stop("10:40", 60, 2)]));
    expect(visit).toMatchObject({ state: "visited", arriveAt: at("08:10"), leaveAt: at("11:40"), minutes: 180 });
  });

  test("o almoço na obra conta: a equipe estava lá", () => {
    expect(one([work()], trace([point("11:00", 1)], [stop("11:00", 90, 0, { meal: true })]))).toMatchObject({ state: "visited", minutes: 90 });
  });

  test("a região cresce para cobrir os pontos da obra", () => {
    const wide = work({ points: [{ code: "PG1", latitude: SITE.latitude + 8 * KM, longitude: SITE.longitude }] });
    expect(one([wide], trace([point("08:00", 8)], [stop("08:00", 60, 8)])).state).toBe("visited");
  });

  test("sem coordenada, valem os pontos (PG) da obra", () => {
    const onlyPoints = work({ latitude: null, longitude: null, points: [{ code: "PG1", ...SITE }] });
    expect(one([onlyPoints], trace([point("08:00", 0)], [stop("08:00", 60, 0)])).state).toBe("visited");
  });

  test("duas obras no mesmo lugar: a mesma parada vale para as duas, e isso é dito", () => {
    const visits = visitsOf([work(), work({ id: 2, order: 2 }), work({ id: 3, order: 3, latitude: -6 })], { vehicle: true, trace: trace([point("08:00", 0)], [stop("08:00", 60, 0)]), open: false });
    expect(visits.map((visit) => [visit.state, visit.shared])).toEqual([["visited", true], ["visited", true], ["away", false]]);
  });
});

describe("não foi", () => {
  test("passou pela região sem parar 15 minutos", () => {
    const visit = one([work()], trace([point("08:00", 20), point("08:30", -20)], [stop("08:15", 10, 0)]));
    expect(visit).toMatchObject({ state: "passed", minutes: 0, arriveAt: null });
  });

  test("dormir ou parar na base dentro da região não é ir à obra", () => {
    const visit = one([work()], trace([point("08:00", 1), point("09:00", 30)], [stop("00:00", 400, 1, { rest: true }), stop("07:00", 40, 1, { baseName: "Base Bacabal" }), stop("12:00", 40, 1, { support: true })]));
    expect(visit.state).toBe("passed");
  });

  test("longe: a menor distância e onde a equipe mais ficou", () => {
    const visit = one([work()], trace([point("08:00", 50), point("12:00", 80)], [stop("09:00", 60, 60), stop("11:00", 200, 80), stop("20:00", 600, 90, { rest: true })]));
    expect(visit.state).toBe("away");
    expect(visit.nearestM! / 1000).toBeCloseTo(50, 0);
    expect(visit.longest).toMatchObject({ minutes: 200, latitude: SITE.latitude + 80 * KM });
  });

  test("carro parado o dia todo e carro sem percurso não são 'não foi'", () => {
    expect(one([work()], trace([point("08:00", 0, 0)], [stop("00:00", 1440, 0, { rest: true })], { moved: false })).state).toBe("idle");
    expect(one([work()], null).state).toBe("noTrace");
  });
});

describe("sem como conferir", () => {
  const there = trace([point("08:00", 0)], [stop("08:00", 60, 0)]);
  test("obra sem local ou com local suspeito", () => {
    expect(one([work({ latitude: null, longitude: null })], there).state).toBe("unplaced");
    expect(one([work({ latitude: 0, longitude: 0 })], there).state).toBe("unplaced");
    expect(one([work({ suspect: true })], there).state).toBe("unplaced");
  });
  test("equipe sem veículo", () => {
    expect(visitsOf([work()], { vehicle: false, trace: null, open: false })[0].state).toBe("noVehicle");
  });
});

describe("hoje", () => {
  test("quem ainda não foi está pendente, com a distância", () => {
    expect(one([work()], trace([point("08:00", 50)], []), true)).toMatchObject({ state: "pending" });
    expect(one([work()], null, true).state).toBe("pending");
    expect(one([work({ suspect: true })], null, true).state).toBe("unplaced");
  });
  test("quem está na obra agora ainda não tem saída", () => {
    const now = one([work()], trace([point("07:00", 20), point("08:00", 0), point("09:00", 0, 0)], [stop("08:00", 60, 0)]), true);
    expect(now).toMatchObject({ state: "visited", still: true });
    const gone = one([work()], trace([point("08:00", 0), point("10:00", 20)], [stop("08:00", 60, 0)]), true);
    expect(gone.still).toBe(false);
  });
});

test("folga lançada como obra não entra", () => {
  expect(visitsOf([work({ note: "FOLGA (DSR)" }), work({ id: 2 })], { vehicle: true, trace: null, open: false }).map((visit) => visit.work.id)).toEqual([2]);
});

describe("carro na oficina", () => {
  const order = { os: "1", kind: "corretiva" as const, reason: "Motor", from: at("08:00"), to: null, forecast: null, place: null, status: null };
  const away = trace([point("08:00", 50)], []);
  const state = (given: VisitTrace | null, open = false) => visitsOf([work()], { vehicle: true, trace: given, open, workshop: order })[0].state;

  test("explica não ter ido, carro parado, sem percurso e o que ainda não chegou", () => {
    expect([state(away), state(null), state({ ...away, moved: false }), state(away, true)]).toEqual(["workshop", "workshop", "workshop", "workshop"]);
  });
  test("quem foi à obra foi, mesmo com OS no dia", () => {
    expect(state(trace([point("08:00", 0)], [stop("08:00", 60, 0)]))).toBe("visited");
  });
  test("a obra sem local continua sem como conferir", () => {
    expect(visitsOf([work({ suspect: true })], { vehicle: true, trace: away, open: false, workshop: order })[0].state).toBe("unplaced");
  });
});
