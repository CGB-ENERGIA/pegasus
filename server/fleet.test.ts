import { expect, test } from "bun:test";
import * as XLSX from "xlsx";
import { attachFleet, fillGerencia, parseFleetWorkbook, type FleetRecord } from "./fleet";
import type { DashboardData, Vehicle, VehicleTeam } from "../src/types";

const HEADER = ["PLACA", "ANO", "MODELO", "TIPO", "PROPRIETÁRIO", "PREFIXO", "RESPONSÁVEL", "SUPERVISOR", "GERÊNCIA", "BASE", "SETOR", "PROCESSO", "STATUS"];
function workbook(rows: unknown[][]) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Frota");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
const row = (placa: string, processo: string, status = "ATIVO") => {
  const cells = HEADER.map(() => "");
  cells[0] = placa;
  cells[5] = "MA-TST-E001M";
  cells[6] = "RESP";
  cells[7] = "SUP";
  cells[8] = "AFONSO";
  cells[11] = processo;
  cells[12] = status;
  return cells;
};

test("lê a planilha de frota pelo cabeçalho", () => {
  const records = parseFleetWorkbook(workbook([HEADER, row("sox8c96", "SPOT")]));
  expect(records).toHaveLength(1);
  expect(records[0]).toMatchObject({ plate: "SOX8C96", processo: "SPOT", coordenador: "AFONSO", supervisor: "SUP" });
});

test("coluna faltando: a mensagem nomeia a coluna", () => {
  const semPlaca = HEADER.filter((h) => h !== "PROCESSO");
  expect(() => parseFleetWorkbook(workbook([semPlaca, []]))).toThrow(/PROCESSO/);
});

test("veículos inativos continuam na leitura, marcados como INATIVO (o processo ainda vale)", () => {
  const records = parseFleetWorkbook(workbook([HEADER, row("AAA1A11", "PODA", "INATIVO"), row("BBB2B22", "GSTC")]));
  expect(records.map((r) => [r.plate, r.status])).toEqual([["AAA1A11", "INATIVO"], ["BBB2B22", "ATIVO"]]);
  expect(records[0].processo).toBe("PODA");
});

function vehicle(id: string, plate: string, team?: VehicleTeam): Vehicle {
  return { id, plate, name: `${plate} · X`, team } as unknown as Vehicle;
}
const dash = (vehicles: Vehicle[]) => ({ vehicles } as unknown as DashboardData);

const fleet: FleetRecord[] = [
  { plate: "SOX8C96", prefixo: "MA-STI-D003M", processo: "SPOT", coordenador: "AFONSO", supervisor: "SUP", responsavel: "R", base: "", tipo: "", setor: "", status: "ATIVO" }
];

test("veículo sem equipe recebe o processo da frota pela placa", () => {
  const out = attachFleet(dash([vehicle("1", "SOX8C96")]), fleet, new Map()).vehicles[0];
  expect(out.team).toMatchObject({ processo: "SPOT", coordenador: "AFONSO", supervisor: "SUP", prefix: "MA-STI-D003M" });
});

test("equipe já cadastrada mantém supervisor, coordenador e gerência; processo, prefixo e base vêm da frota", () => {
  const existing: VehicleTeam = { prefix: "MA-X", name: "X", responsavel: "", supervisor: "S2", coordenador: "C2", gerencia: "G2", base: "", processo: "GOMAN" };
  const out = attachFleet(dash([vehicle("1", "SOX8C96", existing)]), fleet, new Map()).vehicles[0];
  expect(out.team).toEqual({ ...existing, processo: "SPOT", prefix: "MA-STI-D003M" });
});

test("prefixo e base da frota vencem o cadastro antigo (ex.: SNQ1J42 sai de BCB-O009M para MA-STI-O007M)", () => {
  const antigo: VehicleTeam = { prefix: "BCB-O009M", name: "BCB-O009M", responsavel: "R", supervisor: "S", coordenador: "AFONSO", gerencia: "G", base: "BCB", processo: "GOMAN" };
  const frotaSti = [{ ...fleet[0], prefixo: "MA-STI-O007M", base: "STI", processo: "SPOT - CONSTRUÇÃO" }];
  const out = attachFleet(dash([vehicle("1", "SOX8C96", antigo)]), frotaSti, new Map()).vehicles[0];
  expect(out.team).toMatchObject({ prefix: "MA-STI-O007M", base: "STI", processo: "SPOT - CONSTRUÇÃO" });
});

test("cargo na coluna PREFIXO da frota não troca o prefixo de equipe do cadastro", () => {
  const cadastro: VehicleTeam = { prefix: "MA-X", name: "X", responsavel: "", supervisor: "S", coordenador: "C", gerencia: "G", base: "BCB", processo: "GOMAN" };
  const cargo = [{ ...fleet[0], prefixo: "TÉCNICO DE OBRAS", base: "" }];
  const out = attachFleet(dash([vehicle("1", "SOX8C96", cadastro)]), cargo, new Map()).vehicles[0];
  expect(out.team).toMatchObject({ prefix: "MA-X", base: "BCB" });
});

test("placa que não está na frota continua sem equipe", () => {
  const out = attachFleet(dash([vehicle("1", "ZZZ9Z99")]), fleet, new Map()).vehicles[0];
  expect(out.team).toBeUndefined();
});

test("gerência vem do cadastro de equipes pelo coordenador, quando existe", () => {
  const out = attachFleet(dash([vehicle("1", "SOX8C96")]), fleet, new Map([["AFONSO", "CESAR AUGUSTO"]])).vehicles[0];
  expect(out.team?.gerencia).toBe("CESAR AUGUSTO");
});

test("a base da frota vai para a equipe do veículo", () => {
  const withBase = [{ ...fleet[0], base: "PDT" }];
  const out = attachFleet(dash([vehicle("1", "SOX8C96")]), withBase, new Map()).vehicles[0];
  expect(out.team?.base).toBe("PDT");
});

test("planilha de frota com coluna BASE lê a base", () => {
  const records = parseFleetWorkbook(workbook([HEADER, row("sox8c96", "SPOT")].map((r, i) => (i === 1 ? r.map((c, j) => (j === 9 ? "STI" : c)) : r))));
  expect(records[0].base).toBe("STI");
});

test("tipo do veículo (TIPO da frota) vai para o veículo, mesmo quando ele já tem equipe", () => {
  const moto = [{ ...fleet[0], tipo: "MOTO" }];
  const existing: VehicleTeam = { prefix: "MA-X", name: "X", responsavel: "", supervisor: "S", coordenador: "C", gerencia: "G", base: "", processo: "SPOT" };
  const out = attachFleet(dash([vehicle("1", "SOX8C96", existing)]), moto, new Map()).vehicles[0] as Vehicle & { vehicleType?: string };
  expect(out.vehicleType).toBe("MOTO");
});

test("leitura da frota traz o TIPO", () => {
  const records = parseFleetWorkbook(workbook([HEADER, row("sox8c96", "SPOT")].map((r, i) => (i === 1 ? r.map((c, j) => (j === 3 ? "MOTO" : c)) : r))));
  expect(records[0].tipo).toBe("MOTO");
});

test("processo da frota vale mesmo quando a equipe vem do cadastro antigo", () => {
  const frotaNova = [{ ...fleet[0], processo: "CONSTRUÇÃO" }];
  const cadastro: VehicleTeam = { prefix: "MA-X", name: "X", responsavel: "", supervisor: "S", coordenador: "C", gerencia: "G", base: "BCB", processo: "GOMAN" };
  const out = attachFleet(dash([vehicle("1", "SOX8C96", cadastro)]), frotaNova, new Map()).vehicles[0];
  expect(out.team?.processo).toBe("CONSTRUÇÃO");
  expect(out.team?.base).toBe("BCB");
});

test("setor da frota (ADM…) vai para o veículo, mesmo quando ele já tem equipe", () => {
  const adm = [{ ...fleet[0], setor: "ADM" }];
  const existing: VehicleTeam = { prefix: "MA-X", name: "X", responsavel: "", supervisor: "S", coordenador: "C", gerencia: "G", base: "", processo: "GOMAN" };
  const out = attachFleet(dash([vehicle("1", "SOX8C96", existing)]), adm, new Map()).vehicles[0];
  expect(out.sector).toBe("ADM");
});

test("cargo TÉCNICO DE PLANEJAMENTO vira setor ADM, mesmo com setor operacional na frota", () => {
  const cargo = [{ ...fleet[0], prefixo: "TECNICO DE PLANEJAMENTO", setor: "OPERACIONAL" }];
  const out = attachFleet(dash([vehicle("1", "SOX8C96")]), cargo, new Map()).vehicles[0];
  expect(out.sector).toBe("ADM");
});

test("cargo RESERVA na frota vira setor RESERVA, mesmo com setor operacional", () => {
  const reserva = [{ ...fleet[0], prefixo: "RESERVA", setor: "OPERACIONAL" }];
  const out = attachFleet(dash([vehicle("1", "SOX8C96")]), reserva, new Map()).vehicles[0];
  expect(out.sector).toBe("RESERVA");
});

test("veículo da frota sem GPS entra na lista como sem comunicação, sem posição", () => {
  const out = attachFleet(dash([]), fleet, new Map()).vehicles;
  expect(out).toHaveLength(1);
  expect(out[0]).toMatchObject({ id: "fleet:SOX8C96", plate: "SOX8C96", status: "offline", latitude: 0, longitude: 0 });
  expect(out[0].team).toMatchObject({ prefix: "MA-STI-D003M", processo: "SPOT" });
});

test("veículo da frota que já está no painel não é duplicado", () => {
  const out = attachFleet(dash([vehicle("1", "SOX8C96")]), fleet, new Map()).vehicles;
  expect(out.map((v) => v.id)).toEqual(["1"]);
});

test("veículo INATIVO na frota e sem GPS não entra na lista", () => {
  const inativo = [{ ...fleet[0], status: "INATIVO" }];
  expect(attachFleet(dash([]), inativo, new Map()).vehicles).toHaveLength(0);
});

test("equipe do cadastro sem placa na frota pega o processo da frota do mesmo prefixo", () => {
  const frotaPrefixo = [{ ...fleet[0], plate: "UVE3H74", prefixo: "MA-TST-P009M", processo: "SPOT - CONSTRUÇÃO" }];
  const cadastro: VehicleTeam = { prefix: "MA-TST-P009M", name: "X", responsavel: "", supervisor: "S", coordenador: "C", gerencia: "G", base: "BDC", processo: "GOMAN" };
  const out = attachFleet(dash([vehicle("1", "PDY2H93", cadastro)]), frotaPrefixo, new Map()).vehicles[0];
  expect(out.team?.processo).toBe("SPOT - CONSTRUÇÃO");
});

test("equipe do cadastro sem placa e sem prefixo na frota mantém o processo do cadastro", () => {
  const cadastro: VehicleTeam = { prefix: "MA-X-Z999M", name: "X", responsavel: "", supervisor: "S", coordenador: "C", gerencia: "G", base: "BDC", processo: "GOMAN" };
  const out = attachFleet(dash([vehicle("1", "PDY2H93", cadastro)]), fleet, new Map()).vehicles[0];
  expect(out.team?.processo).toBe("GOMAN");
});

test("gerência que falta vem dos outros carros do mesmo coordenador, só quando é uma só", () => {
  const car = (id: string, coordenador: string, gerencia: string) => ({ id, plate: id, name: id, team: { prefix: "", name: "", responsavel: "", supervisor: "", coordenador, gerencia, base: "", processo: "" } }) as unknown as Vehicle;
  const out = fillGerencia({
    vehicles: [car("1", "THIAGO", "CESAR"), car("2", "THIAGO", ""), car("3", "AFONSO", "CESAR"), car("4", "AFONSO", "JAMERSON"), car("5", "AFONSO", ""), car("6", "CESAR", ""), car("7", "DANIEL", ""), car("8", "", "")]
  } as unknown as DashboardData).vehicles.map((vehicle) => vehicle.team?.gerencia);
  // 5: dois gerentes, não adivinha. 6: o coordenador é ele mesmo um gerente.
  expect(out).toEqual(["CESAR", "CESAR", "CESAR", "JAMERSON", "", "CESAR", "", ""]);
});
