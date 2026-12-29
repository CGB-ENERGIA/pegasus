import { expect, test } from "bun:test";
import type { DashboardData, Vehicle, VehicleTeam } from "../src/types";
import type { Store } from "./storage";
import { applyOverrides, buildRows, loadOverrides, saveChanges, saveManyChanges, type Overrides } from "./team-overrides";

const team = (over: Partial<VehicleTeam> = {}): VehicleTeam => ({
  prefix: "MA-BCB-O001M", name: "MA-BCB-O001M", responsavel: "RAIMUNDO", supervisor: "RAIMUNDO ALMEIDA",
  coordenador: "LUIS", gerencia: "JAMERSON", base: "BCB", processo: "CONSTRUÇÃO", ...over
});
const vehicle = (plate: string, extra: Partial<Vehicle> = {}) => ({ id: plate, plate, name: plate, team: team(), ...extra }) as Vehicle;
const dash = (vehicles: Vehicle[]) => ({ vehicles }) as unknown as DashboardData;
function memoryStore(): Store {
  const data = new Map<string, Uint8Array>();
  return {
    kind: "fs",
    getBytes: async (key) => data.get(key) ?? null,
    putBytes: async (key, bytes) => void data.set(key, bytes),
    list: async () => [],
    stat: async () => null,
    del: async (key) => void data.delete(key)
  };
}

test("edição vale por cima do que veio das planilhas, só nos campos editados", () => {
  const overrides: Overrides = { SNQ1J62: { supervisor: "EDIVAN", prefixo: "MA-BCB-O099M" } };
  const out = applyOverrides(dash([vehicle("SNQ1J62")]), overrides).vehicles[0];
  expect(out.team).toEqual(team({ supervisor: "EDIVAN", prefix: "MA-BCB-O099M", name: "MA-BCB-O099M" }));
});

test("setor e tipo vão para o veículo", () => {
  const out = applyOverrides(dash([vehicle("SNQ1J62", { sector: "OPERACIONAL" })]), { SNQ1J62: { setor: "ADM", tipo: "MUNCK" } }).vehicles[0];
  expect(out.sector).toBe("ADM");
  expect(out.vehicleType).toBe("MUNCK");
});

test("veículo sem equipe ganha uma ao ser editado; veículo sem edição não muda", () => {
  const semEquipe = vehicle("ABC1D23", { team: undefined });
  const intacto = vehicle("XYZ9Z99");
  const out = applyOverrides(dash([semEquipe, intacto]), { ABC1D23: { processo: "PODA" } }).vehicles;
  expect(out[0].team).toMatchObject({ processo: "PODA", prefix: "", supervisor: "" });
  expect(out[1]).toBe(intacto);
});

test("a placa casa com traço ou minúscula", () => {
  const out = applyOverrides(dash([vehicle("snq-1j62")]), { SNQ1J62: { base: "STI" } }).vehicles[0];
  expect(out.team?.base).toBe("STI");
});

test("linhas da página: valor atual, valor original e o que foi editado; sem placa não entra", () => {
  const rows = buildRows(dash([vehicle("SNQ1J62", { sector: "OPERACIONAL", vehicleType: "MUNCK" }), vehicle("Não informado")]), { SNQ1J62: { supervisor: "EDIVAN" } });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    plate: "SNQ1J62",
    values: { prefixo: "MA-BCB-O001M", supervisor: "EDIVAN", setor: "OPERACIONAL", tipo: "MUNCK" },
    original: { supervisor: "RAIMUNDO ALMEIDA" },
    edited: ["supervisor"]
  });
});

test("salvar normaliza (maiúsculas, sem espaços nas pontas) e guarda só o campo enviado", async () => {
  const store = memoryStore();
  await saveChanges("snq-1j62", { supervisor: "  edivan lima " }, { store });
  expect(await loadOverrides({ store, fresh: true })).toEqual({ SNQ1J62: { supervisor: "EDIVAN LIMA" } });
  await saveChanges("SNQ1J62", { base: "sti" }, { store });
  expect(await loadOverrides({ store, fresh: true })).toEqual({ SNQ1J62: { supervisor: "EDIVAN LIMA", base: "STI" } });
});

test("null desfaz o campo; sem nenhum campo, a placa sai do arquivo", async () => {
  const store = memoryStore();
  await saveChanges("SNQ1J62", { supervisor: "EDIVAN" }, { store });
  await saveChanges("SNQ1J62", { supervisor: null }, { store });
  expect(await loadOverrides({ store, fresh: true })).toEqual({});
});

test("campo desconhecido, valor grande demais ou placa vazia são recusados", async () => {
  const store = memoryStore();
  expect(saveChanges("SNQ1J62", { senha: "x" } as never, { store })).rejects.toThrow(/senha/);
  expect(saveChanges("SNQ1J62", { supervisor: "x".repeat(200) }, { store })).rejects.toThrow(/120/);
  expect(saveChanges("  ", { supervisor: "x" }, { store })).rejects.toThrow(/placa/i);
});

test("a mesma mudança em várias placas é gravada de uma vez, sem mexer no resto", async () => {
  const store = memoryStore();
  await saveChanges("AAA1A11", { base: "STI" }, { store });
  const out = await saveManyChanges(["AAA1A11", "bbb-2b22"], { gerencia: "jamerson" }, { store });
  expect(out).toEqual({ AAA1A11: { base: "STI", gerencia: "JAMERSON" }, BBB2B22: { gerencia: "JAMERSON" } });
  expect(await loadOverrides({ store })).toEqual(out);
});

test("uma placa inválida no lote não grava nenhuma", async () => {
  const store = memoryStore();
  await expect(saveManyChanges(["AAA1A11", ""], { gerencia: "X" }, { store })).rejects.toThrow("placa");
  await expect(saveManyChanges([], { gerencia: "X" }, { store })).rejects.toThrow("placa");
  expect(await loadOverrides({ store })).toEqual({});
});
