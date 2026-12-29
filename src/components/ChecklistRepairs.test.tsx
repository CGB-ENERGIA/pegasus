import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChecklistRepair } from "../map/checklist-repairs";
import { RepairList } from "./ChecklistRepairs";

const repair = (over: Partial<ChecklistRepair>): ChecklistRepair => ({
  plate: "THK4I40", prefix: "MA-BCB-O001M", supervisor: "FULANO", base: "BCB", type: "MUNCK", field: true, os: "1", from: Date.parse("2026-12-26T17:34:00-03:00"), reason: "PROBLEMA NO MOTOR", warning: "silent", text: null,
  checklist: { id: "x", day: "2026-12-26", at: Date.parse("2026-12-26T07:02:00-03:00") }, ...over
});

test("quem escreveu o defeito vem antes de quem não avisou, com o texto entre aspas", () => {
  const html = renderToStaticMarkup(<RepairList repairs={[repair({ plate: "AAA1A11" }), repair({ warning: "written", text: "Barulho no diferencial" })]} onOpen={() => undefined} />);
  expect(html.indexOf("Escreveu um problema")).toBeLessThan(html.indexOf("Nenhum aviso"));
  expect(html).toContain("Barulho no diferencial");
  expect(html).toContain("Problema no motor");
  expect(html).toContain("26/12 às 17:34");
  expect(html).not.toContain("Marcou item não conforme");
});
