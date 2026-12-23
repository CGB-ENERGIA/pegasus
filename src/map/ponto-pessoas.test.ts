import { expect, test } from "bun:test";
import type { PontoPessoas } from "../../server/gerenciador";
import { peopleTable, personName } from "./ponto-pessoas";

const bateu = (data: string, entrada: string, saida: string | null, extra: number, noite = false) => ({
  data, entrada, saida, vira_a_noite: noite, completo: saida !== null, trabalhado_min: 500 + extra, extra_min: extra
});
// MA-BCB-O006M: em 21/12 uma pessoa saiu às 11:32 e as outras perto das 02:00.
const dados: PontoPessoas = {
  ponto_ate: "2026-12-22",
  pessoas: [
    { nome: "CLEBSON ANACLETO DA SILVA", funcao: "ELETRICISTA", dias: [bateu("2026-12-17", "06:49", "19:17", 118), bateu("2026-12-21", "08:00", "02:09", 459, true), bateu("2026-12-22", "07:01", null, 0)] },
    { nome: "VILCEAN ROSA DE SOUSA", funcao: "ELETRICISTA", dias: [bateu("2026-12-17", "07:04", null, 0), bateu("2026-12-21", "07:56", "11:32", 0)] }
  ]
};
const dias = ["2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22"];

test("cada pessoa, cada dia: quanto gerou e a que horas entrou e saiu", () => {
  const [clebson, vilcean] = peopleTable(dados, dias, "2026-12-22").rows;
  expect(clebson.cells).toEqual([
    { day: "2026-12-17", state: "extra", text: "1h58", clock: "06:49 às 19:17" },
    { day: "2026-12-18", state: "absent", text: "não bateu", clock: null },
    { day: "2026-12-21", state: "extra", text: "7h39", clock: "08:00 às 02:09 (+1)" },
    { day: "2026-12-22", state: "open", text: "em aberto", clock: "entrou 07:01" }
  ]);
  expect(vilcean.cells[0]).toEqual({ day: "2026-12-17", state: "incomplete", text: "falta batida", clock: "entrou 07:04" });
  expect(vilcean.cells[2]).toEqual({ day: "2026-12-21", state: "none", text: "sem extra", clock: "07:56 às 11:32" });
});

test("quem gerou mais vem primeiro, e o total fecha por pessoa, por dia e no geral", () => {
  const table = peopleTable({ ...dados, pessoas: [...dados.pessoas].reverse() }, dias, "2026-12-22");
  expect(table.rows.map((row) => [row.name, row.total])).toEqual([["Clebson Anacleto da Silva", "9h37"], ["Vilcean Rosa de Sousa", null]]);
  expect(table.dayTotals).toEqual(["1h58", null, "7h39", null]);
  expect(table.total).toBe("9h37");
});

test("batida faltando, com hora extra já contada, mostra o que há e avisa", () => {
  const falta: PontoPessoas = { ponto_ate: "2026-12-17", pessoas: [{ nome: "ANA", funcao: "", dias: [bateu("2026-12-17", "05:00", null, 60)] }] };
  const table = peopleTable(falta, ["2026-12-17"], "2026-12-22");
  expect(table.rows[0].cells[0]).toEqual({ day: "2026-12-17", state: "incomplete", text: "1h00, falta batida", clock: "entrou 05:00" });
  expect(table.total).toBe("1h00");
});

test("dia que o Gerenciador ainda não carregou não vira falta", () => {
  const table = peopleTable({ ...dados, ponto_ate: "2026-12-17" }, dias, "2026-12-23");
  expect(table.rows[0].cells[1]).toEqual({ day: "2026-12-18", state: "waiting", text: "sem ponto ainda", clock: null });
});

test("nome legível, com as partículas em minúscula", () => {
  expect(personName("JOSE RAIMUNDO SILVA DA COSTA")).toBe("Jose Raimundo Silva da Costa");
  expect(personName("  ANA   D'AVILA E SILVA ")).toBe("Ana D'avila e Silva");
});
