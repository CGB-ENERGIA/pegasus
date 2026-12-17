import { expect, test } from "bun:test";
import { checklistAnswers, checklistBadge, type ChecklistMark } from "./checklist";

const done = (status: "ok" | "nc" | "blocking", nc = 0): ChecklistMark => ({
  status, id: "x", at: Date.parse("2026-12-17T06:59:00-03:00"), operator: "PAULO", nc, blocking: status === "blocking" ? 1 : 0, count: 1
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
