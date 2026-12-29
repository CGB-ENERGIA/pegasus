import { describe, expect, test } from "bun:test";
import type { ChecklistRow } from "../../server/checklist-period";
import type { ChecklistMark } from "./checklist";
import { cellState, countStates, listChecklistRows, missedDays, readChecklistChoices, type ChecklistFilters } from "./checklist-page";

const D1 = "2026-12-22";
const D2 = "2026-12-23";
const sent = (at: string, over: object = {}): ChecklistMark => ({ status: "ok", id: "x", at: Date.parse(at), firstAt: Date.parse(at), operator: "", nc: 0, blocking: 0, count: 1, ...over });
const ok = sent(`${D1}T07:00:00-03:00`);
const row = (plate: string, cells: ChecklistRow["cells"], over: Partial<ChecklistRow> = {}): ChecklistRow => ({ plate, prefix: `MA-BCB-${plate}`, supervisor: "FULANO", base: "BCB", type: "MUNCK", field: true, cells, ...over });
const all: ChecklistFilters = { day: "all", state: null, base: null, wholeFleet: false, term: "" };

test("situação de um dia em que o carro rodou", () => {
  expect(cellState(D1, null)).toBe("missing");
  expect(cellState(D1, { status: "justified", reason: "NÃO RODOU" })).toBe("denied");
  expect(cellState(D1, { status: "justified", reason: "Nao rodou" })).toBe("denied");
  expect(cellState(D1, { status: "justified", reason: "OFICINA" })).toBe("justified");
  expect(cellState(D1, sent(`${D1}T07:00:00-03:00`, { status: "blocking" }))).toBe("blocking");
  expect(cellState(D1, sent(`${D2}T07:00:00-03:00`))).toBe("late");
  expect(cellState(D1, ok)).toBe("done");
});

describe("lista", () => {
  const rows = [
    row("A", { [D1]: { km: 10, mark: ok }, [D2]: { km: 10, mark: null } }),
    row("B", { [D1]: { km: 10, mark: null }, [D2]: { km: 10, mark: null } }, { base: "STI", supervisor: "CICRANO" }),
    row("C", { [D1]: { km: 80, mark: null } }, { field: false }),
    row("D", { [D1]: { km: 80, mark: ok } })
  ];
  const plates = (change: Partial<ChecklistFilters>) => listChecklistRows(rows, { ...all, ...change }).map((item) => item.plate);

  test("no período, quem mais faltou vem primeiro; fora do campo, só em toda a frota", () => {
    expect(plates({})).toEqual(["B", "A", "D"]);
    expect(plates({ wholeFleet: true })).toEqual(["B", "C", "A", "D"]);
  });
  test("num dia, só quem rodou nele, com o problema antes", () => {
    expect(plates({ day: D2 })).toEqual(["A", "B"]);
    expect(plates({ day: D1 })).toEqual(["B", "A", "D"]);
  });
  test("situação, base e busca", () => {
    expect(plates({ state: "missing" })).toEqual(["B", "A"]);
    expect(plates({ state: "missing", day: D1 })).toEqual(["B"]);
    expect(plates({ base: "STI" })).toEqual(["B"]);
    expect(plates({ term: "cicrano" })).toEqual(["B"]);
  });
  test("contagem por situação e dias em falta", () => {
    expect(countStates(rows.slice(0, 2), "all")).toMatchObject({ missing: 3, done: 1, denied: 0 });
    expect(countStates(rows.slice(0, 2), D1)).toMatchObject({ missing: 1, done: 1 });
    expect(missedDays(rows[1])).toEqual({ missed: 2, ran: 2 });
  });
});

test("escolhas lembradas; o padrão abre em quem está sem checklist hoje", () => {
  const read = (text: string | null) => readChecklistChoices({ getItem: () => text });
  expect(read(null)).toEqual({ period: 7, day: "today", state: "missing", base: null, wholeFleet: false });
  expect(read("{oi")).toEqual(read(null));
  expect(read('{"period":14,"day":"all","state":null,"base":"STI","wholeFleet":true}')).toEqual({ period: 14, day: "all", state: null, base: "STI", wholeFleet: true });
});
