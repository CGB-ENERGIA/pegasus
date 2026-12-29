import { expect, test } from "bun:test";
import { DEFAULT_VIEW, parseViewState, VIEW_KEY, writeViewState, readViewState, type ViewState } from "./view-state";

test("sem nada salvo, usa os padrões", () => {
  expect(parseViewState(null)).toEqual(DEFAULT_VIEW);
});

test("JSON quebrado volta aos padrões", () => {
  expect(parseViewState("{não é json")).toEqual(DEFAULT_VIEW);
  expect(parseViewState("[1,2,3]")).toEqual(DEFAULT_VIEW);
});

const NEW_FIELDS = {
  sidebarOpen: false,
  page: "alertas" as const,
  alertsView: "repeticao" as const,
  analysisView: "hoteis" as const,
  analysisScope: "range" as const,
  analysisFrom: "2026-12-01",
  analysisTo: "2026-12-15",
  analysisMonth: "2026-11",
  timeRange: "4h" as const,
  mapMaximized: false,
  summaryMinimized: true,
  showShortStops: false
};

test("valores válidos são mantidos", () => {
  const saved: ViewState = {
    selectedId: "64621",
    selectedDay: "2026-12-14",
    counterFocus: "nao",
    sideMenuOpen: false,
    lunchLayer: true,
    showFuelStations: false,
    showHotels: true,
    showBases: false,
    planLayer: true,
    basemap: "satellite",
    statusFilters: ["moving", "offline"],
    includeMotos: false,
    includeGroups: [],
    groupSelection: ["GOMAN/PODA"],
    compare: null,
    ...NEW_FIELDS
  };
  expect(parseViewState(JSON.stringify(saved))).toEqual(saved);
});

test("valor inválido cai para o padrão só daquele campo", () => {
  const state = parseViewState(
    JSON.stringify({ basemap: "marte", statusFilters: ["voando", "moving"], showHotels: "sim", lunchLayer: true, selectedId: 123 })
  );
  expect(state.basemap).toBe(DEFAULT_VIEW.basemap);
  expect(state.statusFilters).toEqual(["moving"]);
  expect(state.showHotels).toBe(DEFAULT_VIEW.showHotels);
  expect(state.selectedId).toBe(DEFAULT_VIEW.selectedId);
  expect(state.lunchLayer).toBe(true);
});

test("quem estava na antiga aba Análise volta na página Análises, na mesma análise", () => {
  expect(parseViewState(JSON.stringify({ page: "alertas", alertsView: "postos" }))).toMatchObject({ page: "analises", alertsView: "todos", analysisView: "postos" });
  expect(parseViewState(JSON.stringify({ page: "operacao", alertsView: "jornada" }))).toMatchObject({ page: "operacao", alertsView: "todos", analysisView: "jornada" });
  expect(parseViewState(JSON.stringify({ page: "alertas", alertsView: "todos" }))).toMatchObject({ page: "alertas", alertsView: "todos", analysisView: "resumo" });
});

test("dia com formato errado é descartado", () => {
  expect(parseViewState(JSON.stringify({ selectedDay: "14/12" })).selectedDay).toBeNull();
});

test("grava e lê pelo mesmo armazenamento", () => {
  const data = new Map<string, string>();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  writeViewState(storage, { ...DEFAULT_VIEW, planLayer: false, selectedId: "abc" });
  expect(data.has(VIEW_KEY)).toBe(true);
  expect(readViewState(storage)).toMatchObject({ planLayer: false, selectedId: "abc" });
});

test("sem armazenamento disponível, não quebra", () => {
  expect(readViewState(undefined)).toEqual(DEFAULT_VIEW);
  expect(() => writeViewState(undefined, DEFAULT_VIEW)).not.toThrow();
});

test("sem status salvo, todos ficam marcados", () => {
  expect(parseViewState("{}").statusFilters).toEqual(["moving", "stopped", "service", "offline"]);
});

test("motos vêm desmarcadas e a escolha é lembrada", () => {
  expect(DEFAULT_VIEW.includeMotos).toBe(false);
  expect(parseViewState(JSON.stringify({ includeMotos: true })).includeMotos).toBe(true);
  expect(parseViewState(JSON.stringify({ includeMotos: "sim" })).includeMotos).toBe(false);
});

test("grupos opcionais (frota, transporte, outros) vêm desmarcados e a escolha é lembrada", () => {
  expect(DEFAULT_VIEW.includeGroups).toEqual([]);
  expect(parseViewState(JSON.stringify({ includeGroups: ["FROTA", "GERE", "OUTROS"] })).includeGroups).toEqual(["FROTA", "OUTROS"]);
  expect(parseViewState(JSON.stringify({ includeGroups: "FROTA" })).includeGroups).toEqual([]);
});

test("grupos marcados na árvore voltam ao recarregar; valor inválido vira lista vazia", () => {
  expect(parseViewState(JSON.stringify({ groupSelection: ["GOMAN/PODA", "GERE", "GERE", 3, ""] })).groupSelection).toEqual(["GOMAN/PODA", "GERE"]);
  expect(parseViewState(JSON.stringify({ groupSelection: "GERE" })).groupSelection).toEqual([]);
});

const COMPARE = { plate: "SPB8F97", prefix: "MA-BCB-O006M", name: "HILUX", base: "Bacabal", days: ["2026-12-14", "2026-12-15", "2026-12-16"] };

test("a comparação de dias aberta volta ao recarregar", () => {
  expect(DEFAULT_VIEW.compare).toBeNull();
  const data = new Map<string, string>();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  writeViewState(storage, { ...DEFAULT_VIEW, compare: COMPARE });
  expect(readViewState(storage).compare).toEqual(COMPARE);
});

test("comparação sem base volta sem base", () => {
  const { base: _base, ...semBase } = COMPARE;
  expect(parseViewState(JSON.stringify({ compare: semBase })).compare).toEqual(semBase);
});

test("comparação salva com dado estragado é descartada, sem derrubar o resto", () => {
  for (const ruim of [
    "sim", [], { prefix: "x", days: COMPARE.days }, { ...COMPARE, plate: "" }, { ...COMPARE, plate: 7 },
    { ...COMPARE, days: "2026-12-14" }, { ...COMPARE, days: ["14/12", "15/12"] }, { ...COMPARE, days: ["2026-12-14"] },
    { ...COMPARE, days: ["2026-12-14", "2026-12-14"] }
  ]) {
    const state = parseViewState(JSON.stringify({ compare: ruim, showHotels: false }));
    expect(state.compare).toBeNull();
    expect(state.showHotels).toBe(false);
  }
});

test("comparação: dias repetidos ou de formato errado saem, e ela só vale com 2 dias ou mais", () => {
  const state = parseViewState(JSON.stringify({ compare: { ...COMPARE, days: ["2026-12-14", "x", "2026-12-14", "2026-12-15"] } }));
  expect(state.compare?.days).toEqual(["2026-12-14", "2026-12-15"]);
});

test("as escolhas de menu, página, alertas, análise e período voltam ao recarregar", () => {
  const data = new Map<string, string>();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  writeViewState(storage, { ...DEFAULT_VIEW, ...NEW_FIELDS });
  expect(readViewState(storage)).toMatchObject(NEW_FIELDS);
});

test("estado salvo por uma versão antiga (sem os campos novos) ganha os padrões", () => {
  const state = parseViewState(JSON.stringify({ basemap: "satellite", showHotels: false }));
  expect(state.basemap).toBe("satellite");
  expect(state.sidebarOpen).toBeNull();
  expect(state.page).toBe("operacao");
  expect(state.alertsView).toBe("todos");
  expect(state.analysisScope).toBe("day");
  expect(state.analysisFrom).toBeNull();
  expect(state.analysisMonth).toBeNull();
  expect(state.timeRange).toBe("today");
  expect(state.mapMaximized).toBe(false);
  expect(state.summaryMinimized).toBe(false);
});

test("só as páginas voltam (gavetas como histórico e configurações não), e valor desconhecido vira o padrão", () => {
  for (const ok of ["operacao", "controle", "analises", "alertas", "programado", "checklists"] as const) expect(parseViewState(JSON.stringify({ page: ok })).page).toBe(ok);
  for (const ruim of ["historico", "equipes", "configuracoes", "marte", 3, null]) {
    expect(parseViewState(JSON.stringify({ page: ruim })).page).toBe("operacao");
  }
  expect(parseViewState(JSON.stringify({ alertsView: "marte", analysisScope: "ano", timeRange: "2h" }))).toMatchObject({
    alertsView: "todos",
    analysisScope: "day",
    timeRange: "today"
  });
});

test("datas da análise só valem no formato certo", () => {
  const state = parseViewState(JSON.stringify({ analysisFrom: "01/12", analysisTo: "2026-12-15", analysisMonth: "2026-12-01" }));
  expect(state.analysisFrom).toBeNull();
  expect(state.analysisTo).toBe("2026-12-15");
  expect(state.analysisMonth).toBeNull();
  expect(parseViewState(JSON.stringify({ analysisMonth: "2026-11" })).analysisMonth).toBe("2026-11");
});

test("mapa maximizado só volta na visão operacional (as outras páginas mostram o mapa de volta ao tamanho normal)", () => {
  expect(parseViewState(JSON.stringify({ page: "operacao", mapMaximized: true })).mapMaximized).toBe(true);
  expect(parseViewState(JSON.stringify({ page: "alertas", mapMaximized: true })).mapMaximized).toBe(false);
});

test("a página Análises volta como ficou", () => {
  expect(parseViewState(JSON.stringify({ page: "analises", analysisView: "hoteis", analysisScope: "month" }))).toMatchObject({ page: "analises", analysisView: "hoteis", analysisScope: "month" });
});
