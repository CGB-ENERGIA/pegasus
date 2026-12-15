import { expect, test } from "bun:test";
import * as XLSX from "xlsx";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFsStore } from "./storage";
import {
  attachTeams,
  buildTeamsStatus,
  importTeams,
  loadTeams,
  matchTeams,
  normalizeKey,
  parseTeamsWorkbook,
  saveTeams,
  type TeamRecord
} from "./teams";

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

// ---------------------------------------------------------------------------
// Anexar a equipe ao veículo, guardar o cadastro e o status
// ---------------------------------------------------------------------------

const veiculo = (id: string, name: string) => ({
  id, imei: id, name, plate: "P", driver: "", status: "stopped" as const, speed: 0, latitude: 0, longitude: 0,
  heading: 0, lastUpdate: 0, stoppedMinutes: 0, distanceTodayKm: 0, route: [], stops: [], repeatedSegments: 0
});

test("attachTeams anexa team ao veículo que casou e deixa os outros sem", () => {
  const dash = { source: "import" as const, generatedAt: 0, alerts: [], vehicles: [veiculo("1", "UHW1C33 · MA-SJC-E001M"), veiculo("2", "RESERVA-05749")] };
  const out = attachTeams(dash, [team("MA-SJC-E001M", { gerencia: "JAMERSON", processo: "GSTC" })]);
  expect(out.vehicles[0].team).toEqual({
    prefix: "MA-SJC-E001M", name: "N", responsavel: "R", supervisor: "S", coordenador: "C",
    gerencia: "JAMERSON", base: "STI", processo: "GSTC"
  });
  expect(out.vehicles[1].team).toBeUndefined();
  expect(dash.vehicles[0]).not.toHaveProperty("team"); // não altera o original
});

function comPasta<T>(work: (store: ReturnType<typeof createFsStore>) => Promise<T>) {
  const pasta = mkdtempSync(join(tmpdir(), "pegasus-teams-"));
  return work(createFsStore(pasta)).finally(() => rmSync(pasta, { recursive: true, force: true }));
}

test("saveTeams e loadTeams guardam o cadastro na camada de armazenamento", () =>
  comPasta(async (store) => {
    expect(await loadTeams({ store })).toEqual({ teams: [], updatedAt: null });
    const updatedAt = await saveTeams([team("MA-SJC-E001M")], { store });
    const lido = await loadTeams({ store });
    expect(lido.updatedAt).toBe(updatedAt);
    expect(lido.teams[0].prefix).toBe("MA-SJC-E001M");
  }));

test("buildTeamsStatus conta equipes, aparelhos ligados e pendências", () => {
  const status = buildTeamsStatus(
    [{ id: "1", name: "A -MA-SJC-E001M- 1" }, { id: "2", name: "RESERVA-2" }],
    [team("MA-SJC-E001M"), team("MA-XXX-E009M"), team("PDT553", { active: false })],
    1234
  );
  expect(status).toEqual({
    configured: true, updatedAt: 1234, teams: 3, matched: 1,
    unmatchedTeams: ["MA-XXX-E009M"], ambiguousTeams: [], devicesWithoutTeam: 1
  });
});

test("buildTeamsStatus sem cadastro indica que não está configurado", () => {
  expect(buildTeamsStatus([{ id: "1", name: "X" }], [], null).configured).toBe(false);
});

test("importTeams guarda a planilha e devolve o status", () =>
  comPasta(async (store) => {
    const bytes = workbook([HEADER, ["MA-SJC-E001M", "N", "R", "S", "C", "G", "STI", "GSTC", "ativo"]]);
    const status = await importTeams(bytes, [{ id: "1", name: "A -MA-SJC-E001M- 1" }], { store });
    expect(status.teams).toBe(1);
    expect(status.matched).toBe(1);
    expect((await loadTeams({ store })).teams).toHaveLength(1);
  }));

test("importTeams com coluna faltando falha nomeando a coluna e não apaga o cadastro anterior", () =>
  comPasta(async (store) => {
    await saveTeams([team("MA-SJC-E001M")], { store });
    const ruim = workbook([HEADER.filter((h) => h !== "Supervisor"), ["A-1", "N", "R", "C", "G", "STI", "GSTC", "ativo"]]);
    await expect(importTeams(ruim, [], { store })).rejects.toThrow("Supervisor");
    expect((await loadTeams({ store })).teams[0].prefix).toBe("MA-SJC-E001M");
  }));
