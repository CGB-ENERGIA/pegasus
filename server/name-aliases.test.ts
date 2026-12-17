import { expect, test } from "bun:test";
import type { DashboardData, Vehicle, VehicleTeam } from "../src/types";
import { applyAliases, loadAliases, saveAliases } from "./name-aliases";
import type { Store } from "./storage";

const team = (over: Partial<VehicleTeam>): VehicleTeam => ({
  prefix: "XX-AAA-O001M", name: "XX-AAA-O001M", responsavel: "", supervisor: "", coordenador: "", gerencia: "", base: "AAA", processo: "PODA", ...over
});
const dash = (teams: Array<VehicleTeam | undefined>) => ({ vehicles: teams.map((t, i) => ({ id: String(i), team: t }) as Vehicle) }) as unknown as DashboardData;
const aliases = { FULANO: "FULANO SILVA", "FULANO DE SILVA": "FULANO SILVA", "JOSÉ BELTRANO": "JOSE BELTRAO" };

test("as grafias da lista viram o nome oficial em responsável, supervisor, coordenador e gerência", () => {
  const out = applyAliases(dash([team({ responsavel: "FULANO", supervisor: "FULANO DE SILVA", coordenador: "FULANO", gerencia: "FULANO SILVA" })]), aliases);
  expect(out.vehicles[0].team).toMatchObject({ responsavel: "FULANO SILVA", supervisor: "FULANO SILVA", coordenador: "FULANO SILVA", gerencia: "FULANO SILVA" });
});

test("só troca o nome inteiro: quem tem outro sobrenome continua como está", () => {
  const out = applyAliases(dash([team({ supervisor: "FULANO SOUZA" })]), aliases);
  expect(out.vehicles[0].team?.supervisor).toBe("FULANO SOUZA");
});

test("casa sem diferenciar acento, caixa ou espaço sobrando", () => {
  const out = applyAliases(dash([team({ supervisor: "  jose   beltrano " })]), aliases);
  expect(out.vehicles[0].team?.supervisor).toBe("JOSE BELTRAO");
});

test("outros campos e veículo sem equipe não mudam", () => {
  const out = applyAliases(dash([team({ base: "FULANO" }), undefined]), aliases);
  expect(out.vehicles[0].team?.base).toBe("FULANO");
  expect(out.vehicles[1].team).toBeUndefined();
});

test("a lista é guardada e lida de volta; sem arquivo, lista vazia", async () => {
  const data = new Map<string, Uint8Array>();
  const store: Store = {
    kind: "fs",
    getBytes: async (key) => data.get(key) ?? null,
    putBytes: async (key, bytes) => void data.set(key, bytes),
    list: async () => [],
    stat: async () => null,
    del: async (key) => void data.delete(key)
  };
  expect(await loadAliases({ store })).toEqual({});
  await saveAliases(aliases, { store });
  expect(await loadAliases({ store })).toEqual(aliases);
});
