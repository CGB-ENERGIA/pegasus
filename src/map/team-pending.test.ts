import { expect, test } from "bun:test";
import type { ControlRow, FieldValues } from "../../server/team-overrides";
import { gerenciaGroups, missingFields, pendingRows, readControlChoices } from "./team-pending";

const full: FieldValues = { prefixo: "MA-BCB-O001M", responsavel: "A", supervisor: "B", coordenador: "C", gerencia: "G", base: "BCB", processo: "PODA", setor: "OPERACIONAL", tipo: "SKY" };
const row = (plate: string, values: Partial<FieldValues> = {}): ControlRow => ({ plate, values: { ...full, prefixo: `MA-BCB-${plate}1`, ...values }, original: full, edited: [], lastSeen: null });
const plates = (rows: ControlRow[]) => rows.map((item) => item.plate);

test("sem gerência, cadastro incompleto e prefixo em dois carros", () => {
  const rows = [
    row("A"), row("B", { gerencia: "" }), row("C", { setor: "", tipo: "" }), row("D", { prefixo: "MA-STI-O007M" }), row("E", { prefixo: "ma-sti-o007m " }),
    row("F", { prefixo: "LEVANTADOR" }), row("G", { prefixo: "LEVANTADOR" })
  ];
  const pending = pendingRows(rows);
  expect(plates(pending.gerencia)).toEqual(["B"]);
  expect(plates(pending.incompleto)).toEqual(["C"]);
  // Cargo repetido (LEVANTADOR, RESERVA) é normal: só prefixo de equipe conta.
  expect(plates(pending.repetido)).toEqual(["D", "E"]);
});

test("o que falta, em palavras; a gerência tem lista própria", () => {
  expect(missingFields(row("A", { setor: "", tipo: "", gerencia: "" }).values)).toEqual(["setor", "tipo de veículo"]);
  expect(missingFields(full)).toEqual([]);
});

test("os sem gerência juntos por coordenador, do maior grupo ao menor", () => {
  const rows = [row("A", { gerencia: "", coordenador: "X" }), row("B", { gerencia: "", coordenador: "Y" }), row("C", { gerencia: "", coordenador: "Y" }), row("D"), row("E", { gerencia: "", coordenador: "" })];
  expect(gerenciaGroups(rows)).toEqual([
    { coordenador: "Y", plates: ["B", "C"] }, { coordenador: "", plates: ["E"] }, { coordenador: "X", plates: ["A"] }
  ]);
});

test("escolhas lembradas; valor estragado vira o padrão", () => {
  const read = (text: string | null) => readControlChoices({ getItem: () => text });
  const none = { processo: "", base: "", onlyEdited: false, pending: null };
  expect(read(null)).toEqual(none);
  expect(read('{"pending":"x","base":3}')).toEqual(none);
  expect(read('{"pending":"gerencia","base":"STI","processo":"PODA","onlyEdited":true}')).toEqual({ pending: "gerencia", base: "STI", processo: "PODA", onlyEdited: true });
});
