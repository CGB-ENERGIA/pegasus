import { expect, test } from "bun:test";
import type { ChecklistDay } from "../src/map/checklist";
import type { Vehicle } from "../src/types";
import { checklistPeriod } from "./checklist-period";

const NOW = Date.parse("2026-12-29T10:00:00-03:00");
const car = (plate: string, km: number, extra: Partial<Vehicle> = {}) =>
  ({ id: plate, imei: plate, plate, name: `${plate} · MA-BCB-O001M`, distanceTodayKm: km, sector: "OPERACIONAL", team: { prefix: "MA-BCB-O001M", supervisor: "FULANO", base: "BCB", processo: "CONSTRUÇÃO" }, ...extra }) as unknown as Vehicle;
const ok = { status: "ok" as const, id: "x", at: 1, firstAt: 1, operator: "PAULO", nc: 0, blocking: 0, count: 1 };
const dayOf = (day: string, plates: ChecklistDay["plates"] = {}): ChecklistDay => ({ configured: true, day, plates });

const sources = (over: Partial<Parameters<typeof checklistPeriod>[1]> = {}): Parameters<typeof checklistPeriod>[1] => ({
  days: async () => ["2026-12-27", "2026-12-28", "2026-12-29"],
  history: async (day) => (day === "2026-12-28" ? [car("AAA1A11", 40), car("BBB2B22", 0.4), car("CCC3C33", 10, { sector: "ADM" })] : [car("AAA1A11", 12)]),
  live: async () => [car("AAA-1A11", 5), car("DDD4D44", 0)],
  checklists: async (day) => dayOf(day, day === "2026-12-28" ? { AAA1A11: ok } : {}),
  ...over
});

test("cada carro que rodou 1 km ou mais, com o checklist de cada dia", async () => {
  const period = await checklistPeriod(7, sources(), NOW);
  expect(period.days).toEqual(["2026-12-27", "2026-12-28", "2026-12-29"]);
  expect(period.rows.map((row) => [row.plate, row.field, Object.keys(row.cells)])).toEqual([
    ["AAA1A11", true, ["2026-12-27", "2026-12-28", "2026-12-29"]],
    ["CCC3C33", false, ["2026-12-28"]]
  ]);
  expect(period.rows[0]).toMatchObject({ prefix: "MA-BCB-O001M", supervisor: "FULANO", base: "BCB" });
  expect(period.rows[0].cells["2026-12-28"]).toEqual({ km: 40, mark: { ...ok, operator: "" } });
  expect(period.rows[0].cells["2026-12-29"]).toEqual({ km: 5, mark: null });
});

test("dia em que o sistema de checklist não respondeu não acusa ninguém", async () => {
  const period = await checklistPeriod(7, sources({ checklists: async (day) => { if (day === "2026-12-27") throw new Error("fora"); return dayOf(day); } }), NOW);
  expect(period.failed).toEqual(["2026-12-27"]);
  expect(period.days).toEqual(["2026-12-28", "2026-12-29"]);
  expect(period.rows[0].cells["2026-12-27"]).toBeUndefined();
});

test("carro sem placa válida no rastreador não é acusado, e é listado", async () => {
  const period = await checklistPeriod(7, sources({ live: async () => [car("XXX", 30, { name: "GERENTE" })] }), NOW);
  expect(period.rows.some((row) => row.plate === "XXX")).toBe(false);
  expect(period.unknown).toEqual(["GERENTE"]);
});

test("sem painel ao vivo, hoje fica de fora", async () => {
  expect((await checklistPeriod(7, sources({ live: async () => null }), NOW)).days).toEqual(["2026-12-27", "2026-12-28"]);
});
