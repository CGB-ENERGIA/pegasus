import { describe, expect, test } from "bun:test";
import type { PlanVisitRow } from "../../server/plan-visits";
import { daySummaries, detailOf, dayToSave, listRows, readVisitChoices, resultOf, savedDay, statusText, summaryOf, type VisitFilters } from "./plan-visits-page";

const at = (clock: string) => Date.parse(`2026-12-22T${clock}:00-03:00`);
const row = (change: Partial<PlanVisitRow> = {}): PlanVisitRow => ({
  id: 1, day: "2026-12-22", prefix: "MA-BCB-O001M", vehicleId: "1", plate: "AAA1A11", base: "BCB", supervisor: "FULANO", category: "obra", time: null, status: "ANDAMENTO",
  note: "440", pep: "MA-1", city: "BACABAL", state: "visited", arriveAt: at("08:10"), leaveAt: at("16:00"), minutes: 440, still: false, shared: false, nearestM: null, suspect: false, where: null, workshop: null, ...change
});
const all: VisitFilters = { day: "all", result: null, base: null, onlyWorks: true, term: "" };

describe("filtros e ordem", () => {
  const rows = [
    row({ id: 1 }),
    row({ id: 2, prefix: "MA-STI-O009M", base: "STI", state: "away", nearestM: 274_000 }),
    row({ id: 3, prefix: "MA-STI-O009M", base: "STI", day: "2026-12-23", state: "away" }),
    row({ id: 4, category: "eme", state: "unplaced" })
  ];
  const ids = (change: Partial<VisitFilters>) => listRows(rows, { ...all, ...change }).map((item) => item.id);

  test("no período, a equipe com mais faltas vem primeiro e o dia mais novo antes", () => expect(ids({})).toEqual([3, 2, 1]));
  test("num dia só, quem não foi vem antes de quem foi", () => expect(ids({ day: "2026-12-22" })).toEqual([2, 1]));
  test("todas as programações incluem emergência, custeio e PLA", () => expect(ids({ onlyWorks: false })).toContain(4));
  test("resultado, base e busca sem acento", () => {
    expect(ids({ result: "visited" })).toEqual([1]);
    expect(ids({ base: "STI" })).toEqual([3, 2]);
    expect(listRows([row({ city: "MARAJÁ" })], { ...all, term: "maraja" })).toHaveLength(1);
  });
});

test("o resumo só conta como conferida a obra que o GPS consegue responder", () => {
  const summary = summaryOf([
    row(), row({ state: "away", status: "CONCLUIDA" }), row({ state: "passed" }), row({ state: "idle" }), row({ state: "noTrace" }), row({ state: "unplaced" }), row({ state: "noVehicle" }), row({ state: "city", status: "CONCLUIDA" })
  ]);
  expect(summary).toMatchObject({ total: 8, checked: 3, visited: 1, doneWithoutVisit: 1 });
  expect(summary.results).toEqual({ away: 1, passed: 1, workshop: 0, parked: 2, pending: 0, visited: 1, city: 1, unknown: 2 });
});

test("um resumo por dia, inclusive o dia sem obra", () => {
  expect(daySummaries(["2026-12-22", "2026-12-25"], [row()]).map(({ day, total }) => [day, total])).toEqual([["2026-12-22", 1], ["2026-12-25", 0]]);
});

describe("texto do resultado", () => {
  test("quem não foi: a menor distância e onde ficou", () => {
    expect(detailOf(row({ state: "away", nearestM: 28_300, where: { label: "Dom Pedro", minutes: 316 } }))).toBe("O mais perto que chegou: 28 km. Ficou mais tempo em Dom Pedro, 5h16.");
    expect(detailOf(row({ state: "away", nearestM: 4_100, where: { label: "a 9 km de Bacabal", minutes: 20 } }))).toBe("O mais perto que chegou: 4,1 km. Ficou mais tempo a 9 km de Bacabal, 20 min.");
    expect(detailOf(row({ state: "away", nearestM: 28_300, where: null }))).toBe("O mais perto que chegou: 28 km.");
  });
  test("cada situação diz o motivo", () => {
    expect(detailOf(row({ state: "passed", nearestM: 300 }))).toBe("Passou a 300 m, sem parar 15 min.");
    expect(detailOf(row({ state: "unplaced" }))).toBe("Sem local no SGPO.");
    expect(detailOf(row({ state: "unplaced", suspect: true }))).toContain("errado");
    expect(detailOf(row({ state: "noVehicle" }))).toContain("sem veículo");
    expect(detailOf(row({ state: "pending", nearestM: 12_000 }))).toBe("O mais perto até agora: 12 km.");
    expect(detailOf(row())).toBe("");
    expect(detailOf(row({ shared: true }))).toContain("outra obra");
  });
  test("na cidade: diz que falta o local, e não que foi à obra", () => {
    expect(detailOf(row({ state: "city", city: "SAO MATEUS DO MARANHAO" }))).toBe("Sem local no SGPO: não dá para dizer se foi na obra.");
    expect(detailOf(row({ state: "city", city: "BACABAL", suspect: true, shared: true }))).toBe("Local errado no SGPO: não dá para dizer se foi na obra. A parada também vale para outra obra da equipe.");
    expect(resultOf("city")).toBe("city");
  });
  test("na oficina: o motivo, desde quando e a previsão", () => {
    const order = { os: "26120183", kind: "corretiva" as const, reason: "Revisão", from: at("09:04"), to: null, forecast: at("11:05"), place: null, status: null };
    expect(detailOf(row({ state: "workshop", workshop: order }))).toBe("Corretiva · Revisão. Entrou às 09:04, previsão 11:05.");
    expect(detailOf(row({ state: "workshop", workshop: { ...order, from: at("09:04") - 86_400_000, to: at("15:00") } }))).toBe("Corretiva · Revisão. Entrou em 21/12 às 09:04, saiu às 15:00.");
    expect(resultOf("workshop")).toBe("workshop");
  });
  test("situação do SGPO legível", () => {
    expect(statusText("CONCLUIDA")).toBe("Concluída");
    expect(statusText("OBRA_CONCLUIDA")).toBe("Obra concluída");
    expect(statusText("ANDAMENTO")).toBe("Em andamento");
    expect(statusText("NOVA_COISA")).toBe("Nova coisa");
  });
  test("estado vira resultado", () => expect([resultOf("idle"), resultOf("noTrace"), resultOf("unplaced")]).toEqual(["parked", "parked", "unknown"]));
});

describe("escolhas lembradas", () => {
  const days = ["2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29"];
  const rows = [row({ day: "2026-12-26" }), row({ day: "2026-12-28" }), row({ day: "2026-12-29", state: "pending" })];
  test("'hoje' e 'último dia' acompanham o calendário", () => {
    expect(dayToSave("2026-12-29", days, "2026-12-29", rows)).toBe("today");
    expect(dayToSave("2026-12-28", days, "2026-12-29", rows)).toBe("last");
    expect(dayToSave("2026-12-26", days, "2026-12-29", rows)).toBe("2026-12-26");
    expect(savedDay("today", days, "2026-12-29", rows)).toBe("2026-12-29");
    expect(savedDay("last", days, "2026-12-29", rows)).toBe("2026-12-28");
    expect(savedDay("all", days, "2026-12-29", rows)).toBe("all");
  });
  test("dia que saiu do período volta ao último com obra", () => expect(savedDay("2026-12-01", days, "2026-12-29", rows)).toBe("2026-12-28"));
  test("valor estragado vira o padrão", () => {
    const read = (text: string | null) => readVisitChoices({ getItem: () => text });
    expect(read("{oi")).toEqual({ period: 7, day: "last", result: null, base: null, onlyWorks: true });
    expect(read('{"period":14,"day":"all","result":"away","base":"STI","onlyWorks":false}')).toEqual({ period: 14, day: "all", result: "away", base: "STI", onlyWorks: false });
    expect(read('{"period":9,"result":"x","day":5}')).toEqual({ period: 7, day: "last", result: null, base: null, onlyWorks: true });
  });
});
