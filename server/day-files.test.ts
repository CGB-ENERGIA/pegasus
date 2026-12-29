import { expect, test } from "bun:test";
import { createDayFiles } from "./day-files";
import { closedDays } from "./history";

const info = (day: string, etag = "1") => ({ key: `history/${day}.json`, etag });
const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

test("baixa os dias ao mesmo tempo, sem passar do limite, e devolve na ordem pedida", async () => {
  let running = 0, peak = 0;
  const load = createDayFiles(async (key) => {
    peak = Math.max(peak, ++running);
    // O primeiro demora mais: a ordem não pode depender de quem chega antes.
    for (let i = 0; i < (key.includes("01") ? 5 : 1); i += 1) await tick();
    running -= 1;
    return key;
  }, 3);
  const infos = ["01", "02", "03", "04", "05"].map((day) => info(day));
  expect(await load(infos)).toEqual({ files: infos.map((item) => item.key), missing: [] });
  expect(peak).toBe(3);
});

test("na próxima vez só baixa o que mudou, e esquece o que saiu", async () => {
  const read: string[] = [];
  const load = createDayFiles(async (key) => (read.push(key), key));
  await load([info("01"), info("02")]);
  read.length = 0;
  await load([info("01"), info("02", "2"), info("03")]);
  expect(read).toEqual([info("02").key, info("03").key]);
  read.length = 0;
  await load([info("02", "2")]);
  await load([info("01"), info("02", "2")]);
  expect(read).toEqual([info("01").key]);
});

test("falha passageira é tentada de novo; a que persiste é avisada e só ela é relida depois", async () => {
  let failures = 1;
  const read: string[] = [];
  const load = createDayFiles(async (key) => {
    read.push(key);
    if (key.includes("02") && failures-- > 0) throw new Error("fora");
    return key;
  });
  expect((await load([info("01"), info("02")])).missing).toEqual([]);

  failures = 2;
  expect(await load([info("01"), info("02", "2")])).toEqual({ files: [info("01").key, null], missing: [info("02").key] });
  read.length = 0;
  expect((await load([info("01"), info("02", "2")])).missing).toEqual([]);
  expect(read).toEqual([info("02").key]);
});

test("arquivo de versão antiga não conta como falha nem é baixado de novo", async () => {
  let calls = 0;
  const load = createDayFiles(async () => (calls++, null));
  expect(await load([info("01")])).toEqual({ files: [null], missing: [] });
  await load([info("01")]);
  expect(calls).toBe(1);
});

test("a lista de dias traz só os completos, do mais antigo ao mais novo", () => {
  expect(closedDays({ "2026-12-28": { complete: true, builtAt: 1 }, "2026-12-29": { complete: false, builtAt: 1 }, "2026-12-27": { complete: true, builtAt: 1 } })).toEqual(["2026-12-27", "2026-12-28"]);
  expect(closedDays(null)).toEqual([]);
});
