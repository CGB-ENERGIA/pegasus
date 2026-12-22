import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChecklistDay } from "../map/checklist";
import { DayChecklistButton, type ChecklistLoad } from "./Checklist";

const day = "2026-12-17";
const at = Date.parse("2026-12-17T06:59:00-03:00");
const read = (plates: ChecklistDay["plates"], configured = true): ChecklistDay => ({ configured, day, plates });
const button = (load: ChecklistLoad) =>
  renderToStaticMarkup(<DayChecklistButton load={load} day={day} label="qui., 17 de dez." plate="SOX-2G09" moved onRetry={() => undefined} />);

test("o botão diz a data e a situação para quem não vê a cor", () => {
  const html = button(read({ SOX2G09: { status: "ok", id: "x", at, firstAt: at, operator: "PAULO", nc: 0, blocking: 0, count: 1 } }));
  expect(html).toContain('aria-label="qui., 17 de dez.: Checklist feito às 06:59"');
  expect(html).toContain("is-done");
  expect(button(read({}))).toContain("Rodou sem checklist");
});

test("carregando ou com falha, nunca diz que faltou checklist", () => {
  expect(button("loading")).toContain("disabled");
  expect(button("failed")).toContain("tentar de novo");
  for (const load of ["loading", "failed"] as const) {
    expect(button(load)).not.toContain("sem checklist");
    expect(button(load)).not.toContain("is-missing");
  }
});

test("sem a integração configurada, o botão não aparece", () => {
  expect(button(read({}, false))).toBe("");
});
