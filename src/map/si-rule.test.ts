import { expect, test } from "bun:test";
import { siNumbers, siOfDay, type SiWork } from "./si-rule";

const work = (more: Partial<SiWork> = {}): SiWork => ({ status: "ANDAMENTO", nota: "430096492", si: null, siRejeitada: false, siAMarcar: false, reprogramadaParaId: null, ...more });

test("SI de verdade é número de 6 dígitos, com ou sem 'SI' na frente", () => {
  expect(siNumbers("221956")).toEqual(["221956"]);
  expect(siNumbers("SI 209777")).toEqual(["209777"]);
  expect(siNumbers("SI - 204163")).toEqual(["204163"]);
  expect(siNumbers("201923 / 201946")).toEqual(["201923", "201946"]);
  expect(siNumbers("SI 210112 / SI 210126")).toEqual(["210112", "210126"]);
});

test("o resto que escrevem no campo não é SI", () => {
  for (const text of ["INC 1491276797", "EXECUTAR", "COPIAR SI", "FAZER SI", "CP 060122X/597023/599360", "307143X - 0 CLIENTES", "1186191", "DSG 1 CLT", "", null]) expect(siNumbers(text)).toEqual([]);
});

test("dia com SI, mesmo que outra programação do dia não tenha", () => {
  expect(siOfDay([work({ si: "223780" }), work({ nota: "1491607941" })])).toEqual({ kind: "si", numbers: ["223780"] });
  expect(siOfDay([work({ si: "221956" }), work({ si: "221956" }), work({ si: "SI 221957" })])).toEqual({ kind: "si", numbers: ["221956", "221957"] });
});

test("dia normal: programado e sem nada no campo da SI", () => {
  expect(siOfDay([work()])).toEqual({ kind: "normal" });
});

test("na dúvida, é para conferir, e diz o porquê", () => {
  expect(siOfDay([work({ si: "INC 1491276797" })])).toEqual({ kind: "check", label: "conferir SI", detail: "INC 1491276797" });
  expect(siOfDay([work({ si: "207930", siRejeitada: true })])).toEqual({ kind: "check", label: "SI rejeitada", detail: "207930" });
  expect(siOfDay([work(), work({ siAMarcar: true })])).toEqual({ kind: "check", label: "SI a marcar", detail: null });
});

test("cancelada, reprogramada e folga não são programação do dia", () => {
  expect(siOfDay([work({ status: "REPROGRAMAR", si: "221956" }), work()])).toEqual({ kind: "normal" });
  expect(siOfDay([work({ status: "CANCELADA" }), work({ reprogramadaParaId: 9 })])).toEqual({ kind: "unplanned" });
  for (const nota of ["FOLGA (DSR)", "INTERJORNADA", "FERIADO NACIONAL", "SOBREAVISO", "FOLGA COMPENSAÇÃO H", "SABADO", "Domingo"]) expect(siOfDay([work({ nota })])).toEqual({ kind: "unplanned" });
  expect(siOfDay([])).toEqual({ kind: "unplanned" });
});
