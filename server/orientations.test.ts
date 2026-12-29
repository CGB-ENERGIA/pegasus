import { expect, test } from "bun:test";
import { addOrientation, importOrientations, listOrientations, removeOrientation } from "./orientations";
import type { Store } from "./storage";

function memoryStore(): Store & { keys: () => string[] } {
  const data = new Map<string, Uint8Array>();
  return {
    kind: "fs",
    getBytes: async (key) => data.get(key) ?? null,
    putBytes: async (key, bytes) => void data.set(key, bytes),
    list: async (prefix) => [...data.keys()].filter((key) => key.startsWith(prefix)).sort().map((key) => ({ key, size: 1, updatedAt: 0, etag: "" })),
    stat: async () => null,
    del: async (key) => void data.delete(key),
    keys: () => [...data.keys()]
  };
}
const NOW = Date.parse("2026-12-29T12:00:00-03:00");

test("a orientação fica na placa, da mais nova à mais antiga, com ou sem traço", async () => {
  const store = memoryStore();
  await addOrientation({ plate: "uhy-2c41", note: "  Ligar para o supervisor ", slice: "todos" }, { store, now: NOW });
  await addOrientation({ plate: "UHY2C41", note: "Resolvido", slice: "todos" }, { store, now: NOW + 60_000 });
  await addOrientation({ plate: "AAA1A11", note: "Outra", slice: "postos" }, { store, now: NOW });
  const notes = await listOrientations("UHY2C41", { store });
  expect(notes.map(({ note, createdAt, slice }) => [note, createdAt, slice])).toEqual([["Resolvido", NOW + 60_000, "todos"], ["Ligar para o supervisor", NOW, "todos"]]);
});

test("duas pessoas escrevendo ao mesmo tempo não apagam a nota uma da outra", async () => {
  const store = memoryStore();
  await Promise.all(["A", "B", "C"].map((note) => addOrientation({ plate: "UHY2C41", note, slice: "todos" }, { store, now: NOW })));
  expect((await listOrientations("UHY2C41", { store })).map((item) => item.note).sort()).toEqual(["A", "B", "C"]);
});

test("nota vazia, comprida demais ou placa estranha é recusada", async () => {
  const store = memoryStore();
  for (const bad of [{ plate: "UHY2C41", note: "  " }, { plate: "UHY2C41", note: "x".repeat(1001) }, { plate: "../x", note: "oi" }, { plate: "", note: "oi" }]) {
    await expect(addOrientation({ slice: "todos", ...bad }, { store, now: NOW })).rejects.toThrow();
  }
  expect(store.keys()).toEqual([]);
});

test("trazer as notas do navegador guarda a data delas, e repetir não duplica", async () => {
  const store = memoryStore();
  const old = [
    { plate: "UHY2C41", note: "Antiga", slice: "todos", createdAt: NOW - 86_400_000 },
    { plate: "UHY2C41", note: "Do futuro", slice: "todos", createdAt: NOW + 86_400_000 },
    { plate: "", note: "sem placa", createdAt: NOW }, null, "x"
  ];
  expect(await importOrientations(old, { store, now: NOW })).toBe(2);
  await importOrientations(old, { store, now: NOW });
  expect((await listOrientations("UHY2C41", { store })).map((item) => [item.note, item.createdAt])).toEqual([["Do futuro", NOW], ["Antiga", NOW - 86_400_000]]);
});

test("apagar tira só a nota pedida, e nunca sai da pasta das orientações", async () => {
  const store = memoryStore();
  const first = await addOrientation({ plate: "UHY2C41", note: "A", slice: "todos" }, { store, now: NOW });
  await addOrientation({ plate: "UHY2C41", note: "B", slice: "todos" }, { store, now: NOW });
  await removeOrientation("UHY2C41", first.id, { store });
  expect((await listOrientations("UHY2C41", { store })).map((item) => item.note)).toEqual(["B"]);
  await expect(removeOrientation("UHY2C41", "../../teams/ajustes", { store })).rejects.toThrow();
});

test("falha ao ler é erro, e não 'sem orientação'", async () => {
  const store = { ...memoryStore(), list: async () => { throw new Error("fora"); } } as Store;
  await expect(listOrientations("UHY2C41", { store })).rejects.toThrow();
});
