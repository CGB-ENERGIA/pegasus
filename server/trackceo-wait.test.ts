import { expect, test } from "bun:test";
import { retryWait } from "./trackceo";

test("a rotina insiste algumas vezes; quem abriu um veículo desiste no prazo", () => {
  expect([0, 1, 2, 3, 4].map((attempt) => retryWait(attempt, 0))).toEqual([1000, 2000, 3000, 4000, null]);
  expect(retryWait(0, 0, 12_000)).toBe(1000);
  expect(retryWait(2, 10_000, 12_000)).toBeNull();
});
