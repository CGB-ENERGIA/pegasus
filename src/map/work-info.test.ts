import { expect, test } from "bun:test";
import type { PlannedWork } from "../types";
import { workInfo } from "./work-info";

const work = (more: Partial<PlannedWork> = {}): PlannedWork => ({
  id: 1082730, order: 1, time: null, status: "CONCLUIDA", kind: null, category: "obra", pep: "MA-2601112UNR3.L.0012", note: "430135101",
  city: "VITORINO FREIRE", latitude: -4.0634, longitude: -45.1628, points: [], ...more
});

test("PEP e nota aparecem como estão no SGPO", () => {
  expect(workInfo(work())).toMatchObject({ dayOff: null, pep: "MA-2601112UNR3.L.0012", note: "430135101" });
});

test("folga, feriado e interjornada não são obra", () => {
  expect(workInfo(work({ pep: "FOLGA (DSR)", note: "FOLGA (DSR)", city: null }))).toEqual({ dayOff: "Folga (DSR)", pep: null, note: null, details: [] });
  expect(workInfo(work({ pep: null, note: "FERIADO NACIONAL" })).dayOff).toBe("Feriado nacional");
  expect(workInfo(work({ pep: "CUSTEIO", note: null })).dayOff).toBeNull();
});

test("os detalhes trazem só o que o SGPO informou", () => {
  expect(workInfo(work()).details).toEqual([]);
  const full = work({ period: "MANHA", kind: "LINHA VIVA", feeder: "BCB01C4", si: "221956", points: [{ code: "4014232", latitude: -4, longitude: -45 }, { code: "", latitude: -4, longitude: -45 }] });
  expect(workInfo(full).details).toEqual([["SI", "221956"], ["Período", "Manhã"], ["Tipo", "Linha viva"], ["Alimentador", "BCB01C4"], ["Ponto (PG)", "4014232"]]);
  expect(workInfo(work({ period: "INTEGRAL" })).details).toEqual([["Período", "Dia inteiro"]]);
});

test("a SI diz a situação dela", () => {
  const si = (more: Partial<PlannedWork>) => workInfo(work(more)).details[0]?.[1];
  expect(si({ si: null })).toBe("Não tem");
  expect(si({ si: null, siPending: true })).toBe("A marcar");
  expect(si({ si: "221956", siRejected: true })).toBe("221956, rejeitada");
  expect(si({ si: "FAZER SI" })).toBe("FAZER SI");
  // Sem o campo, não se sabe se tinha.
  expect(si({})).toBeUndefined();
});
