import { expect, test } from "bun:test";
import { dueDays, fetchFuelDay, fuelApiConfig, readFuelApi, syncFuelApi, toRefill, type FuelApiState } from "./fuel-api";
import type { Store, StoredInfo } from "./storage";

const at = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00-03:00`);
const config = { token: "dXN1YXJpbzpzZW5oYQ==", client: 1 };
const row = (id: number, stamp: string, extra: Record<string, unknown> = {}) => ({
  codigoTransacao: id, dataTransacao: stamp, placa: "ABC-1D23", litros: 36.12, valorLitro: 7.99, valorTransacao: 288.6, tipoCombustivel: "DIESEL S-10 COMUM",
  nomeReduzidoEstabelecimento: "POSTO TESTE", codigoEstabelecimento: 10, nomeCidade: "CIDADE", uf: "MA", nomeMotorista: "FULANO", quilometragem: 85571, numeroCartao: "123", ...extra
});
const answer = (rows: unknown[]) => Response.json({ sucesso: true, transacoes: rows });

function memoryStore() {
  const files = new Map<string, Uint8Array>();
  const puts: string[] = [];
  const info = (key: string): StoredInfo => ({ key, size: files.get(key)!.length, updatedAt: 0, etag: String(Bun.hash(files.get(key)!)) });
  const store: Store = {
    kind: "fs",
    getBytes: async (key) => files.get(key) ?? null,
    putBytes: async (key, data) => void (files.set(key, data), puts.push(key)),
    list: async (prefix) => [...files.keys()].filter((key) => key.startsWith(prefix)).map(info),
    stat: async (key) => (files.has(key) ? info(key) : null),
    del: async (key) => void files.delete(key)
  };
  return { store, files, puts };
}

/** A Ticket Log de mentira: devolve o que houver em `days`. */
function ticketlog(days: Record<string, unknown[] | "fora">) {
  const asked: string[] = [];
  const fetcher = async (_url: string, init: RequestInit) => {
    const day = (JSON.parse(String(init.body)) as { dataTransacaoInicial: string }).dataTransacaoInicial.slice(0, 10);
    asked.push(day);
    const found = days[day] ?? [];
    return found === "fora" ? Response.json({ sucesso: false, mensagem: "INDISPONIVEL\n1234" }) : answer(found);
  };
  return { fetcher, asked };
}

test("a transação vira um abastecimento, no horário de Brasília e sem o número do cartão", () => {
  const refill = toRefill(row(1117687031, "2026-12-10T14:30:11"))!;
  expect(refill).toEqual({
    id: "1117687031", plate: "ABC1D23", timestamp: Date.parse("2026-12-10T17:30:11Z"), day: "2026-12-10", liters: 36.12, pricePerLiter: 7.99, totalValue: 288.6,
    fuelType: "DIESEL S-10 COMUM", stationName: "POSTO TESTE", stationCode: "10", city: "CIDADE", state: "MA", address: null, driver: "FULANO", odometer: 85571
  });
  expect(toRefill(row(1, "2026-12-10T14:30:11", { nomeReduzidoEstabelecimento: "POSTO INTERNO (I)", nomeMotorista: "ND" }))).toMatchObject({ stationName: "POSTO INTERNO", driver: null });
  expect(toRefill(row(1, "sem data"))).toBeNull();
  expect(toRefill(row(1, "2026-12-10T14:30:11", { placa: "" }))).toBeNull();
});

test("o token vale com ou sem a palavra Basic; sem token ou sem cliente, não há API", () => {
  expect(fuelApiConfig({ TICKETLOG_API_TOKEN: " Basic abc= ", TICKETLOG_API_CLIENT: "7" })).toEqual({ token: "abc=", client: 7 });
  expect(fuelApiConfig({ TICKETLOG_API_TOKEN: "abc=", TICKETLOG_API_CLIENT: "7" })).toEqual({ token: "abc=", client: 7 });
  expect(fuelApiConfig({ TICKETLOG_API_TOKEN: "abc=" })).toBeNull();
  expect(fuelApiConfig({ TICKETLOG_API_CLIENT: "7" })).toBeNull();
});

test("pede um dia só, e a recusa vira uma frase sem código interno nem token", async () => {
  let sent: RequestInit = {};
  await fetchFuelDay("2026-12-10", config, async (_url, init) => ((sent = init), answer([])));
  expect(JSON.parse(String(sent.body))).toMatchObject({ codigoCliente: 1, dataTransacaoInicial: "2026-12-10T00:00:00", dataTransacaoFinal: "2026-12-10T23:59:59" });
  const refused = async () => Response.json({ sucesso: false, mensagem: "CARTAO_INVALIDO\n662e1f63" });
  expect(fetchFuelDay("2026-12-10", config, refused)).rejects.toThrow("A Ticket Log recusou a consulta: CARTAO INVALIDO.");
  const denied = async () => Response.json({ errorMessage: "CredentialNotFoundException" }, { status: 500 });
  expect(fetchFuelDay("2026-12-10", config, denied)).rejects.toThrow("A Ticket Log não aceitou o acesso. Confira o token.");
});

test("hoje e ontem sempre; o que nunca foi lido, do mais novo ao mais antigo; a semana, uma vez por dia", () => {
  const now = at("2026-12-20", "10:00");
  expect(dueDays({}, now)).toEqual(["2026-12-20", "2026-12-19", "2026-12-18", "2026-12-17", "2026-12-16", "2026-12-15", "2026-12-14"]);
  const read = Object.fromEntries(["14", "15", "16", "17", "18", "19", "20"].map((day) => [`2026-12-${day}`, at("2026-12-20", "09:50")]));
  expect(dueDays(read, now)).toEqual(["2026-12-20", "2026-12-19"]);
  expect(dueDays({ ...read, "2026-12-16": at("2026-12-19", "09:00") }, now)).toEqual(["2026-12-20", "2026-12-19", "2026-12-16"]);
});

test("dia antigo só é relido se a última leitura foi antes de ele terminar", () => {
  const now = at("2027-01-30", "10:00");
  const read: Record<string, number> = {};
  for (let time = at("2026-12-14", "12:00"); time <= now + 86_400_000; time += 86_400_000) read[new Date(time).toISOString().slice(0, 10)] = now - 3_600_000;
  read["2026-12-20"] = at("2026-12-20", "18:00");
  read["2026-12-21"] = at("2026-12-22", "00:10");
  expect(dueDays(read, now)).toEqual(["2027-01-30", "2027-01-29", "2026-12-20"]);
});

test("a primeira rodada busca os dias que faltam; a seguinte espera 10 min e só grava se algo mudou", async () => {
  const { store, puts } = memoryStore();
  const days: Record<string, unknown[]> = { "2026-12-14": [row(1, "2026-12-14T08:00:00")], "2026-12-15": [row(2, "2026-12-15T08:00:00"), row(3, "2026-12-15T09:00:00")] };
  const { fetcher, asked } = ticketlog(days);
  const first = at("2026-12-15", "10:00");
  expect(await syncFuelApi({ config, store, fetcher, now: () => first })).toMatchObject({ days: 2, changed: 2 });
  expect((await readFuelApi(store)).get("2026-12-15")?.map((item) => item.id)).toEqual(["2", "3"]);
  expect(await syncFuelApi({ config, store, fetcher, now: () => first + 60_000 })).toEqual({ skipped: "recente" });

  puts.length = 0;
  await syncFuelApi({ config, store, fetcher, now: () => first + 600_000 });
  expect(puts).toEqual(["sync/fuel-api.json"]);

  // Cancelada na Ticket Log, sai daqui também.
  days["2026-12-15"] = [row(3, "2026-12-15T09:00:00")];
  await syncFuelApi({ config, store, fetcher, now: () => first + 1_200_000 });
  expect((await readFuelApi(store)).get("2026-12-15")?.map((item) => item.id)).toEqual(["3"]);
  expect(asked.length).toBe(6);
});

test("um dia que falhou continua pendente, os outros entram, e o erro fica registrado", async () => {
  const { store } = memoryStore();
  const days: Record<string, unknown[] | "fora"> = { "2026-12-14": "fora", "2026-12-15": [row(2, "2026-12-15T08:00:00")] };
  const now = at("2026-12-15", "10:00");
  expect(await syncFuelApi({ config, store, fetcher: ticketlog(days).fetcher, now: () => now })).toMatchObject({ days: 1, error: "A Ticket Log recusou a consulta: INDISPONIVEL." });
  const saved = JSON.parse(new TextDecoder().decode((await store.getBytes("sync/fuel-api.json"))!)) as FuelApiState;
  expect(Object.keys(saved.read)).toEqual(["2026-12-15"]);
  days["2026-12-14"] = [row(1, "2026-12-14T08:00:00")];
  await syncFuelApi({ config, store, fetcher: ticketlog(days).fetcher, now: () => now + 600_000 });
  expect([...(await readFuelApi(store)).keys()].sort()).toEqual(["2026-12-14", "2026-12-15"]);
});

test("resposta vazia de um dia cheio é falha da Ticket Log, não dia sem abastecimento", async () => {
  const { store } = memoryStore();
  const full = Array.from({ length: 12 }, (_, index) => row(index + 1, "2026-12-14T08:00:00"));
  const now = at("2026-12-14", "10:00");
  await syncFuelApi({ config, store, fetcher: ticketlog({ "2026-12-14": full }).fetcher, now: () => now });
  const out = await syncFuelApi({ config, store, fetcher: ticketlog({}).fetcher, now: () => now + 600_000 });
  expect(out.error).toBe("A Ticket Log respondeu sem nenhum abastecimento num dia que já tinha.");
  expect((await readFuelApi(store)).get("2026-12-14")?.length).toBe(12);
});

test("sem configuração, não faz nada", async () => {
  const { store, puts } = memoryStore();
  expect(await syncFuelApi({ config: null, store })).toEqual({ skipped: "sem token" });
  expect(puts).toEqual([]);
});
