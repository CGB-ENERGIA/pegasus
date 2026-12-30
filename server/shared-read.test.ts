import { expect, test } from "bun:test";
import { createSharedRead } from "./shared-read";

test("quem chega junto divide a mesma leitura, e ela vale até o prazo", async () => {
  let calls = 0, clock = 1_000;
  const read = createSharedRead(async (key) => `${key}${++calls}`, 100, () => clock);
  expect(await Promise.all([read.get("a"), read.get("a"), read.get("b")])).toEqual(["a1", "a1", "b2"]);
  clock += 99;
  expect(await read.get("a")).toBe("a1");
  clock += 1;
  expect(await read.get("a")).toBe("a3");
});

test("falha não fica guardada", async () => {
  let calls = 0;
  const read = createSharedRead(async () => { if (++calls === 1) throw new Error("fora"); return "ok"; }, 100);
  await expect(read.get("a")).rejects.toThrow("fora");
  expect(await read.get("a")).toBe("ok");
});

test("depois de gravar, a leitura guardada é descartada", async () => {
  let calls = 0;
  const read = createSharedRead(async () => ++calls, 60_000);
  await read.get("a");
  read.clear();
  expect(await read.get("a")).toBe(2);
});

test("o prazo pode depender de quem lê, e é visto na hora do pedido", async () => {
  let calls = 0, clock = 1_000, ttl = Infinity;
  const read = createSharedRead(async () => ++calls, () => ttl, () => clock);
  await read.get("a");
  clock += 1_000_000;
  expect(await read.get("a")).toBe(1);
  ttl = 100;
  expect(await read.get("a")).toBe(2);
});
