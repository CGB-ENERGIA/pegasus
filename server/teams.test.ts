import { expect, test } from "bun:test";
import * as XLSX from "xlsx";
import { matchTeams, normalizeKey, parseTeamsWorkbook, type TeamRecord } from "./teams";

const HEADER = ["Prefixo", "Nome", "Responsável", "Supervisor", "Coordenador", "Gerência", "Base", "Processo", "Status"];
function workbook(rows: unknown[][]) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Equipes");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
const team = (prefix: string, extra: Partial<TeamRecord> = {}): TeamRecord => ({
  prefix,
  name: "N",
  responsavel: "R",
  supervisor: "S",
  coordenador: "C",
  gerencia: "G",
  base: "STI",
  processo: "GSTC",
  active: true,
  ...extra
});

test("normalizeKey mantém só letras e números em maiúsculas", () => {
  expect(normalizeKey("ma-sjc-E001M/T")).toBe("MASJCE001MT");
});

test("parseTeamsWorkbook lê equipes e marca inativas", () => {
  const teams = parseTeamsWorkbook(
    workbook([
      HEADER,
      ["MA-SJC-E001M", "JORDEN", "JORDEN", "JORDEN", "AFONSO", "JAMERSON", "STI", "GSTC", "ativo"],
      ["PDT553", "CLIMACO", "CLIMACO", "CLIMACO", "THIAGO FARIAS", "CESAR AUGUSTO", "PDS", "GOMAN", "inativo"]
    ])
  );
  expect(teams[0]).toEqual({
    prefix: "MA-SJC-E001M",
    name: "JORDEN",
    responsavel: "JORDEN",
    supervisor: "JORDEN",
    coordenador: "AFONSO",
    gerencia: "JAMERSON",
    base: "STI",
    processo: "GSTC",
    active: true
  });
  expect(teams[1].active).toBe(false);
});

test("parseTeamsWorkbook mantém célula vazia como texto vazio e ignora linha sem prefixo", () => {
  const teams = parseTeamsWorkbook(
    workbook([
      HEADER,
      ["A-1", "N", "R", null, "C", "G", "STI", "GSTC", "ativo"],
      [null, "x", "x", "x", "x", "x", "x", "x", "ativo"]
    ])
  );
  expect(teams).toHaveLength(1);
  expect(teams[0].supervisor).toBe("");
});

test("parseTeamsWorkbook lança erro que nomeia a coluna faltando", () => {
  const sem = HEADER.filter((h) => h !== "Processo");
  expect(() => parseTeamsWorkbook(workbook([sem, ["A-1", "N", "R", "S", "C", "G", "STI", "ativo"]]))).toThrow("Processo");
});

test("parseTeamsWorkbook rejeita arquivo que não é planilha", () => {
  expect(() => parseTeamsWorkbook(Buffer.from("isto não é uma planilha"))).toThrow();
});

test("matchTeams cruza o prefixo com o nome do aparelho", () => {
  const m = matchTeams(
    [
      { id: "1", name: "UHW1C33 -MA-SJC-E001M- 64621" },
      { id: "2", name: "SOX8G96-RESERVA-05749" }
    ],
    [team("MA-SJC-E001M"), team("MA-XXX-E009M")]
  );
  expect(m.byDevice.get("1")?.prefix).toBe("MA-SJC-E001M");
  expect(m.byDevice.has("2")).toBe(false);
  expect(m.unmatchedDeviceIds).toEqual(["2"]);
  expect(m.unmatchedTeams.map((t) => t.prefix)).toEqual(["MA-XXX-E009M"]);
});

test("matchTeams prefere o trecho exato, depois o prefixo mais longo", () => {
  const teams = [team("MA-STI-E002M"), team("MA-STI-E002M/T")];
  const m = matchTeams(
    [
      { id: "a", name: "SOX1A11 -MA-STI-E002M/T- 11111" },
      { id: "b", name: "SOX2B22 -MA-STI-E002M- 22222" }
    ],
    teams
  );
  expect(m.byDevice.get("a")?.prefix).toBe("MA-STI-E002M/T");
  expect(m.byDevice.get("b")?.prefix).toBe("MA-STI-E002M");
});

test("matchTeams: equipe em dois aparelhos fica só com o de trecho exato", () => {
  const m = matchTeams(
    [
      { id: "a", name: "A1 -MA-ALP-E001M- 1" },
      { id: "b", name: "B2 -MA-ALP-E001M-RESERVA- 2" }
    ],
    [team("MA-ALP-E001M")]
  );
  expect(m.byDevice.get("a")?.prefix).toBe("MA-ALP-E001M");
  expect(m.byDevice.has("b")).toBe(false);
});

test("matchTeams: equipe em dois aparelhos sem trecho exato não fica com nenhum", () => {
  const m = matchTeams(
    [
      { id: "a", name: "A1 -MA-ALP-E001M-R1- 1" },
      { id: "b", name: "B2 -MA-ALP-E001M-R2- 2" }
    ],
    [team("MA-ALP-E001M")]
  );
  expect(m.byDevice.size).toBe(0);
  expect(m.ambiguousTeams.map((t) => t.prefix)).toEqual(["MA-ALP-E001M"]);
});

test("matchTeams ignora equipe inativa", () => {
  const m = matchTeams([{ id: "1", name: "X -PDT553- 1" }], [team("PDT553", { active: false })]);
  expect(m.byDevice.size).toBe(0);
});
