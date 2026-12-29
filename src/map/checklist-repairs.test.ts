import { expect, test } from "bun:test";
import { isRoutine, listRepairs, oneLine, repairsLine, writtenProblem, type ChecklistRepair } from "./checklist-repairs";

test("texto do checklist: só conta quando descreve algum problema", () => {
  for (const text of ["", null, "NENHUM ", "NORMAL", "NÃO", "NAO", "TUDO CERTO ", "SEM POBLEMAS ", "Sem problema.", "ok", "Nada", "N/A", "-", "Não há", "nenhum problema", "Tudo ok"]) expect(writtenProblem(text)).toBeNull();
  expect(writtenProblem("VIATURA COM BARULHO NO DIFERENCIAL HÁ VÁRIOS DIAS ")).toBe("Viatura com barulho no diferencial há vários dias");
  expect(writtenProblem("NÃO", "Ar não funciona")).toBe("Ar não funciona");
  expect(writtenProblem("Não liga")).toBe("Não liga");
  expect(writtenProblem("PATOLA COM VAZAMENTO\n\nMALHAL TRINCANDO ")).toBe("Patola com vazamento; malhal trincando");
});

test("motivo da oficina numa linha só, começando com maiúscula", () => {
  expect(oneLine("Vazamento na patola direita\nVazamento na válvula")).toBe("Vazamento na patola direita; Vazamento na válvula");
  expect(oneLine("Vazamento na caixa\ne no painel")).toBe("Vazamento na caixa e no painel");
  expect(oneLine("rele de partida")).toBe("Rele de partida");
});

test("revisão não é defeito que o checklist pudesse avisar", () => {
  expect(["Revisão", "REVISAO ", "Revisão geral"].map(isRoutine)).toEqual([true, true, true]);
  expect(["Revisão do freio", "Troca de 1 pneu", null].map(isRoutine)).toEqual([false, false, false]);
});

const repair = (plate: string, warning: ChecklistRepair["warning"], over: Partial<ChecklistRepair> = {}): ChecklistRepair => ({
  plate, prefix: `MA-BCB-${plate}`, supervisor: "FULANO", base: "BCB", type: "MUNCK", field: true, os: plate, from: 1, reason: "Motor", warning, text: null, checklist: { id: "x", day: "2026-12-28", at: 1 }, ...over
});

test("a lista segue os filtros da página, da mais nova à mais antiga", () => {
  const all = [repair("A", "silent", { from: 1 }), repair("B", "written", { from: 3, base: "STI" }), repair("C", "flagged", { from: 2, field: false })];
  const plates = (change: object) => listRepairs(all, { base: null, wholeFleet: false, term: "", ...change }).map((item) => item.plate);
  expect(plates({})).toEqual(["B", "A"]);
  expect(plates({ wholeFleet: true })).toEqual(["B", "C", "A"]);
  expect(plates({ base: "STI" })).toEqual(["B"]);
  expect(plates({ term: "ma-bcb-a" })).toEqual(["A"]);
});

test("a linha da página diz quantas não tinham aviso e quantas só no texto", () => {
  expect(repairsLine([])).toBeNull();
  expect(repairsLine([repair("A", "silent"), repair("B", "silent"), repair("C", "written"), repair("D", "flagged")])).toEqual({ main: "2 de 4 idas à oficina por defeito não tinham aviso no checklist", rest: "Em 1 o motorista escreveu um problema, mas marcou tudo conforme." });
  expect(repairsLine([repair("A", "silent")])).toEqual({ main: "A única ida à oficina por defeito não tinha aviso no checklist", rest: null });
  expect(repairsLine([repair("A", "flagged"), repair("B", "flagged")])).toEqual({ main: "As 2 idas à oficina por defeito tinham aviso no checklist", rest: null });
});
