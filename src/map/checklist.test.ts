import { expect, test } from "bun:test";
import { checklistAnswers, checklistBadge, checklistOfDay, isPlate, type ChecklistMark } from "./checklist";

const done = (status: "ok" | "nc" | "blocking", nc = 0): ChecklistMark => ({
  status, id: "x", at: Date.parse("2026-12-17T06:59:00-03:00"), firstAt: Date.parse("2026-12-17T06:59:00-03:00"), operator: "PAULO", nc, blocking: status === "blocking" ? 1 : 0, count: 1
});

test("selo de cada situação", () => {
  expect(checklistBadge(done("ok"), true)).toEqual({ tone: "ok", emoji: "✅", text: "Checklist feito · 06:59" });
  expect(checklistBadge(done("nc", 2), true)).toEqual({ tone: "nc", emoji: "⚠️", text: "Checklist com 2 NC · 06:59" });
  expect(checklistBadge(done("blocking", 3), true)).toEqual({ tone: "blocking", emoji: "⛔", text: "NC impeditiva · 06:59" });
  expect(checklistBadge({ status: "justified", reason: "RESERVA" }, false)).toEqual({ tone: "justified", emoji: "🔵", text: "Sem checklist · Reserva" });
});

test("sem checklist pesa diferente para quem rodou e para quem não rodou", () => {
  expect(checklistBadge(undefined, true)).toEqual({ tone: "missing", emoji: "❌", text: "Rodou sem checklist" });
  expect(checklistBadge(undefined, false)).toEqual({ tone: "idle", emoji: "➖", text: "Sem checklist" });
});

const schema = {
  nome: "Picape Leve",
  grupos: [{ titulo: "Antes de operar", itens: [
    { id: "a", label: "Adesivo" },
    { id: "b", label: "Pneus", imperativo: true },
    { id: "c", label: "Rodas" }
  ] }]
};

test("respostas viram grupos com os nomes dos itens, e as NC vêm separadas com a observação", () => {
  const out = checklistAnswers({ a: "c", b: "nc", c: "na" }, { b: "Pneu murcho" }, schema);
  expect(out.counts).toEqual({ c: 1, nc: 1, na: 1 });
  expect(out.problems).toEqual([{ id: "b", label: "Pneus", imperative: true, answer: "nc", note: "Pneu murcho" }]);
  expect(out.groups).toEqual([{ title: "Antes de operar", items: [
    { id: "a", label: "Adesivo", imperative: false, answer: "c", note: "" },
    { id: "b", label: "Pneus", imperative: true, answer: "nc", note: "Pneu murcho" },
    { id: "c", label: "Rodas", imperative: false, answer: "na", note: "" }
  ] }]);
});

test("resposta de um item que o modelo não conhece não some", () => {
  const out = checklistAnswers({ zzz: "nc" }, null, schema);
  expect(out.problems.map((item) => item.label)).toEqual(["zzz"]);
  expect(out.groups.map((group) => group.title)).toEqual(["Outros itens"]);
});

test("sem modelo e sem respostas", () => {
  expect(checklistAnswers(null, null, undefined)).toEqual({ counts: { c: 0, nc: 0, na: 0 }, problems: [], groups: [] });
});

const day = "2026-12-17";
const sent = (at: string, over: Partial<Extract<ChecklistMark, { id: string }>> = {}): ChecklistMark => ({
  status: "ok", id: "x", at: Date.parse(at), firstAt: Date.parse(at), operator: "PAULO", nc: 0, blocking: 0, count: 1, ...over
});

test("checklist do dia: feito no dia abre o checklist", () => {
  expect(checklistOfDay(day, sent("2026-12-17T06:59:00-03:00"), true)).toEqual({ look: "done", text: "Checklist feito às 06:59", id: "x" });
});

test("checklist do dia: enviado em outro dia não passa por feito no dia", () => {
  expect(checklistOfDay(day, sent("2026-12-18T08:15:00-03:00"), true)).toEqual({ look: "late", text: "Checklist enviado só em 18/12 às 08:15", id: "x" });
  // 23:30 em Fortaleza já é dia 18 em UTC, mas ainda é o próprio dia.
  expect(checklistOfDay(day, sent("2026-12-17T23:30:00-03:00"), true).look).toBe("done");
});

test("checklist do dia: com mais de um, vale o primeiro para saber se foi no dia", () => {
  const mark = sent("2026-12-18T08:15:00-03:00", { firstAt: Date.parse("2026-12-17T06:59:00-03:00"), count: 2 });
  expect(checklistOfDay(day, mark, true)).toEqual({ look: "done", text: "Checklist feito às 06:59 (2 enviados, abre o último)", id: "x" });
});

test("checklist do dia: não conformidade e item impeditivo aparecem, mesmo enviado depois", () => {
  expect(checklistOfDay(day, sent("2026-12-17T06:59:00-03:00", { status: "nc", nc: 1 }), true)).toEqual({ look: "problem", text: "Checklist feito às 06:59, com 1 não conformidade", id: "x" });
  expect(checklistOfDay(day, sent("2026-12-17T06:59:00-03:00", { status: "nc", nc: 2 }), true).text).toBe("Checklist feito às 06:59, com 2 não conformidades");
  expect(checklistOfDay(day, sent("2026-12-18T08:15:00-03:00", { status: "blocking", nc: 2, blocking: 1 }), true)).toEqual({ look: "blocking", text: "Checklist enviado só em 18/12 às 08:15, com item impeditivo", id: "x" });
});

test("checklist do dia: quem não fez não tem o que abrir", () => {
  expect(checklistOfDay(day, undefined, true)).toEqual({ look: "missing", text: "Rodou sem checklist", id: null });
  expect(checklistOfDay(day, undefined, false)).toEqual({ look: "none", text: "Sem checklist neste dia", id: null });
  expect(checklistOfDay(day, { status: "justified", reason: "OFICINA" }, true)).toEqual({ look: "justified", text: "Sem checklist. Justificativa: Oficina", id: null });
});

test("justificou que não rodou, mas rodou: não passa por justificado", () => {
  const mark: ChecklistMark = { status: "justified", reason: "NÃO RODOU" };
  expect(checklistOfDay(day, mark, true)).toEqual({ look: "missing", text: "Justificou “não rodou”, mas rodou", id: null });
  expect(checklistOfDay(day, mark, false).look).toBe("justified");
  expect(checklistBadge(mark, true)).toEqual({ tone: "missing", emoji: "❌", text: "Justificou “não rodou”, mas rodou" });
  expect(checklistOfDay(day, { status: "justified", reason: "OFICINA" }, true).look).toBe("justified");
});

test("placa de verdade: antiga, Mercosul e com traço", () => {
  expect(["ABC1234", "ABC1D23", "abc-1d23"].every(isPlate)).toBe(true);
  expect(["CRX3N", "XXX", "GR411", "", null].some(isPlate)).toBe(false);
});
