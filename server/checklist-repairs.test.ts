import { expect, test } from "bun:test";
import type { ChecklistDay, ChecklistMark } from "../src/map/checklist";
import type { Vehicle, WorkshopOrder } from "../src/types";
import { checklistRepairs } from "./checklist-repairs";

const NOW = Date.parse("2026-12-29T18:00:00-03:00");
const at = (day: string, time: string) => Date.parse(`${day}T${time}:00-03:00`);
const sent = (id: string, when: number, nc = 0, over: Partial<Extract<ChecklistMark, { id: string }>> = {}): ChecklistMark => ({ status: nc ? "nc" : "ok", id, at: when, firstAt: when, operator: "PAULO", nc, blocking: 0, count: 1, ...over });
const order = (from: number, over: Partial<WorkshopOrder> = {}): WorkshopOrder => ({ os: "1", kind: "corretiva", reason: "Motor", from, to: null, forecast: null, place: null, status: null, ...over });
const car = { id: "1", plate: "AAA-1A11", name: "AAA1A11", sector: "OPERACIONAL", vehicleType: "MUNCK", team: { prefix: "MA-BCB-O001M", supervisor: "FULANO", base: "bcb", processo: "CONSTRUÇÃO" } } as unknown as Vehicle;

const run = (orders: WorkshopOrder[], marks: Record<string, ChecklistMark>, over: Partial<Parameters<typeof checklistRepairs>[1]> = {}) =>
  checklistRepairs(7, {
    days: async () => ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-26", "2026-12-27", "2026-12-28"],
    fleet: async () => [car],
    orders: async () => new Map([["AAA1A11", orders]]),
    checklists: async (day): Promise<ChecklistDay> => ({ configured: true, day, plates: marks[day] ? { AAA1A11: marks[day] } : {} }),
    problem: async () => null,
    ...over
  }, NOW);

test("tudo conforme antes de ir para a oficina: sem aviso, com o último checklist enviado antes", async () => {
  const { repairs, failed } = await run([order(at("2026-12-28", "10:00"))], {
    "2026-12-27": sent("ontem", at("2026-12-27", "07:00")),
    "2026-12-28": sent("hoje", at("2026-12-28", "07:00"))
  });
  expect(failed).toBe(0);
  expect(repairs).toEqual([{ plate: "AAA1A11", prefix: "MA-BCB-O001M", supervisor: "FULANO", base: "BCB", type: "MUNCK", field: true, os: "1", from: at("2026-12-28", "10:00"), reason: "Motor", warning: "silent", text: null, checklist: { id: "hoje", day: "2026-12-28", at: at("2026-12-28", "07:00") } }]);
});

test("item não conforme em qualquer um dos 3 dias antes é aviso", async () => {
  const { repairs } = await run([order(at("2026-12-28", "10:00"))], { "2026-12-25": sent("nc", at("2026-12-25", "07:00"), 1), "2026-12-28": sent("hoje", at("2026-12-28", "07:00")) });
  expect(repairs[0]).toMatchObject({ warning: "flagged", checklist: { id: "nc" } });
});

test("defeito só escrito no texto, com tudo conforme, é separado e traz o texto", async () => {
  const { repairs } = await run([order(at("2026-12-28", "10:00"))], { "2026-12-27": sent("ontem", at("2026-12-27", "07:00")), "2026-12-28": sent("hoje", at("2026-12-28", "07:00")) }, { problem: async (id) => (id === "ontem" ? "Barulho no motor" : null) });
  expect(repairs[0]).toMatchObject({ warning: "written", text: "Barulho no motor", checklist: { id: "ontem" } });
});

test("checklist enviado depois da entrada não conta; o primeiro do mesmo dia, sim", async () => {
  const after = sent("depois", at("2026-12-28", "15:00"));
  expect((await run([order(at("2026-12-28", "10:00"))], { "2026-12-28": after })).repairs).toEqual([]);
  const two = sent("depois", at("2026-12-28", "15:00"), 0, { count: 2, earlier: [{ id: "cedo", at: at("2026-12-28", "07:00"), nc: 1 }] });
  expect((await run([order(at("2026-12-28", "10:00"))], { "2026-12-28": two })).repairs[0]).toMatchObject({ warning: "flagged", checklist: { id: "cedo" } });
});

test("fica de fora: preventiva, revisão, antes do período e quem não tinha checklist recente", async () => {
  const marks = { "2026-12-20": sent("a", at("2026-12-20", "06:00")), "2026-12-24": sent("b", at("2026-12-24", "07:00")) };
  const { repairs } = await run([
    order(at("2026-12-24", "10:00"), { kind: "preventiva" }),
    order(at("2026-12-24", "10:00"), { reason: "Revisão" }),
    order(at("2026-12-20", "10:00")),
    order(at("2026-12-28", "10:00"))
  ], marks);
  expect(repairs).toEqual([]);
});

test("sem conseguir ler o checklist não se diz que ele não avisou", async () => {
  const marks = { "2026-12-28": sent("hoje", at("2026-12-28", "07:00")) };
  const noText = await run([order(at("2026-12-28", "10:00"))], marks, { problem: async () => { throw new Error("fora"); } });
  expect(noText).toEqual({ repairs: [], failed: 1 });
  const noDay = await run([order(at("2026-12-28", "10:00"))], marks, { checklists: async (day): Promise<ChecklistDay> => { if (day === "2026-12-27") throw new Error("fora"); return { configured: true, day, plates: {} }; } });
  expect(noDay).toEqual({ repairs: [], failed: 1 });
});

test("carro que não está no cadastro aparece pela placa", async () => {
  const { repairs } = await run([order(at("2026-12-28", "10:00"))], { "2026-12-28": sent("hoje", at("2026-12-28", "07:00")) }, { fleet: async () => [] });
  expect(repairs[0]).toMatchObject({ prefix: "AAA1A11", supervisor: "", field: true });
});
