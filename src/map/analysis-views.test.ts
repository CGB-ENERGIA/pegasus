import { expect, test } from "bun:test";
import { ANALYSIS_VIEWS, eventFields, isIdle, matchesRow, timeShares, viewOf, shownGroups } from "./analysis-views";
import type { AnalyticsEventRow, StopInsightRow, StopInsights } from "./insights";

const row = (plate: string, extra: Partial<StopInsightRow> = {}): StopInsightRow => ({ vehicleId: plate, plate, name: plate, placeName: "Posto X", durationMinutes: 30, totalMinutes: 60, stopCount: 2, timestamp: 0, events: [], ...extra });
const insights = {
  deslocamento: [], primeiroServico: [], postos: [row("A"), row("B")], hoteis: [], paradas: [], foraDoCampo: [],
  menosProdutivas: [row("P", { metricLabel: "Não trabalhou" }), row("Q", { metricLabel: "2.0 h" })],
  audit: { semParada: [], postoSemCartao: [], consumo: [], hodometro: [], jornada: [], unmatchedCount: 7, stationOnlyCount: 0, fleetKmPerLiter: 0, cardDays: 0, gpsUntil: 0 },
  perVehicle: [],
  totals: { movingMinutes: 300, fuelMinutes: 60, hotelMinutes: 0, fieldMinutes: 240, totalMinutes: 600, distanceKm: 0, cardKm: 0, liters: 0, spend: 0, refillCount: 0, fuelTeams: 2, hotelTeams: 0 },
  meta: { teamCount: 2, dayCount: 1, from: "", to: "" }
} as StopInsights;

test("cada análise tem nome, grupo, como é feita e o número do índice", () => {
  expect(new Set(ANALYSIS_VIEWS.map((view) => view.id)).size).toBe(ANALYSIS_VIEWS.length);
  for (const view of ANALYSIS_VIEWS) {
    expect(view.label.length).toBeGreaterThan(3);
    expect(view.how).toEndWith(".");
    expect(typeof view.headline(insights)).toBe("string");
    expect(Array.isArray(view.rows(insights))).toBe(true);
  }
  expect(viewOf("postos")!.headline(insights)).toBe("1,0 h");
  expect(viewOf("semParada")!.headline(insights)).toBe("7");
  expect(viewOf("menosProdutivas")!.headline(insights)).toBe("1 sem rodar");
  expect(viewOf("consumo")!.headline(insights)).toBe("—");
  expect(viewOf("primeiroServico")!.headline(insights)).toBe("—");
  expect(viewOf("resumo")).toBeUndefined();
});

test("equipe que não trabalhou, no dia e no período", () => {
  expect(isIdle(row("A", { metricLabel: "Não trabalhou" }))).toBe(true);
  expect(isIdle(row("A", { placeName: "Não trabalhou em 2 dias" }))).toBe(true);
  expect(isIdle(row("A"))).toBe(false);
});

test("divisão do tempo em partes do total; sem tempo, nada", () => {
  expect(timeShares(insights).map((part) => [part.id, part.share])).toEqual([["moving", 0.5], ["field", 0.4], ["fuel", 0.1]]);
  expect(timeShares({ ...insights, totals: { ...insights.totals, totalMinutes: 0 } })).toEqual([]);
});

test("busca por placa, equipe ou lugar", () => {
  expect(matchesRow(row("ABC1D23", { name: "MA-STI-O001" }), "sti")).toBe(true);
  expect(matchesRow(row("ABC1D23"), "posto x")).toBe(true);
  expect(matchesRow(row("ABC1D23"), "hotel")).toBe(false);
  expect(matchesRow(row("ABC1D23"), " ")).toBe(true);
});

test("cada tipo de evento diz o que tem: entrada e saída, cartão, saída e chegada, dia", () => {
  const event = (kind: AnalyticsEventRow["kind"], extra: Partial<AnalyticsEventRow> = {}): AnalyticsEventRow => ({ day: "2026-12-18", placeName: "Posto X", arrivedAt: 1, departedAt: 2, durationMinutes: 90, kind, ...extra });
  const labels = (item: AnalyticsEventRow) => eventFields(item).map(([label]) => label);
  expect(labels(event("stop"))).toEqual(["Entrou", "Saiu", "Duração"]);
  expect(labels(event("stop", { countedMinutes: 40 }))).toEqual(["Entrou", "Saiu", "Duração", "No recorte"]);
  expect(labels(event("refill", { liters: 40 }))).toEqual(["Cartão", "Litros"]);
  expect(labels(event("first", { roadMinutes: 40 }))).toEqual(["Saiu", "Começou", "Levou", "Estrada"]);
  expect(labels(event("shift"))).toEqual(["Saída", "Chegada"]);
  expect(eventFields(event("odometer", { placeName: "Posto X · hodômetro 120.500" }))[1]).toEqual(["Hodômetro", "120.500"]);
  expect(labels(event("moving-day"))).toEqual(["Tempo"]);
  expect(labels(event("moving-day", { durationMinutes: 0, liters: 30 }))).toEqual(["Litros"]);
});

test("combustível só entra no índice quando há abastecimento no recorte", () => {
  const groups = (cardDays: number) => shownGroups({ audit: { cardDays } }).map((group) => group.id);
  expect(groups(0)).toEqual(["tempo"]);
  expect(groups(3)).toEqual(["tempo", "combustivel"]);
});

test("quem não dorme na base aparece pelo lugar onde o carro dorme, não por hotel do mapa", () => {
  expect(viewOf("hoteis")!.label).toBe("Onde o carro dorme");
  expect(ANALYSIS_VIEWS.some((view) => /hote/i.test(`${view.label} ${view.how} ${view.empty}`))).toBe(false);
});
