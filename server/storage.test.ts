import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFsStore } from "./storage";

const root = mkdtempSync(join(tmpdir(), "pegasus-store-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const store = createFsStore(root);
const bytes = (text: string) => new TextEncoder().encode(text);
const text = (data: Uint8Array | null) => (data ? new TextDecoder().decode(data) : null);

test("grava e lê bytes, criando pastas", async () => {
  await store.putBytes("history/2026-12-14.json", bytes('{"a":1}'));
  expect(text(await store.getBytes("history/2026-12-14.json"))).toBe('{"a":1}');
});

test("chave inexistente devolve null", async () => {
  expect(await store.getBytes("nada/aqui.json")).toBeNull();
  expect(await store.stat("nada/aqui.json")).toBeNull();
});

test("sobrescreve e o etag muda", async () => {
  await store.putBytes("cache/x.json", bytes("1"));
  const before = await store.stat("cache/x.json");
  await Bun.sleep(5);
  await store.putBytes("cache/x.json", bytes("22"));
  const after = await store.stat("cache/x.json");
  expect(text(await store.getBytes("cache/x.json"))).toBe("22");
  expect(after?.size).toBe(2);
  expect(after?.etag).not.toBe(before?.etag);
});

test("list filtra por prefixo e ordena", async () => {
  await store.putBytes("history/2026-12-13.json", bytes("x"));
  await store.putBytes("cache/outro.json", bytes("x"));
  const keys = (await store.list("history/")).map((item) => item.key);
  expect(keys).toEqual(["history/2026-12-13.json", "history/2026-12-14.json"]);
});

test("list com prefixo parcial de arquivo", async () => {
  const keys = (await store.list("history/2026-12-14")).map((item) => item.key);
  expect(keys).toEqual(["history/2026-12-14.json"]);
});

test("del remove e não falha se não existir", async () => {
  await store.del("cache/outro.json");
  await store.del("cache/outro.json");
  expect(await store.stat("cache/outro.json")).toBeNull();
});

test("rejeita chave com .. ou barra no começo", async () => {
  await expect(store.getBytes("../fora.json")).rejects.toThrow("inválida");
  await expect(store.putBytes("/abs.json", bytes("x"))).rejects.toThrow("inválida");
});
