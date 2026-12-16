import { expect, test } from "bun:test";
import { ALL_STATUS_IDS, filterByStatus, isAllStatusSelected } from "./status-filter";

const v = (id: string, status: string) => ({ id, status });
const frota = [v("1", "moving"), v("2", "stopped"), v("3", "service"), v("4", "offline"), v("5", "moving")];

test("todos marcados mostra todos os veículos", () => {
  expect(filterByStatus(frota, ALL_STATUS_IDS).map((x) => x.id)).toEqual(["1", "2", "3", "4", "5"]);
  expect(isAllStatusSelected(ALL_STATUS_IDS)).toBe(true);
});

test("só os status marcados aparecem", () => {
  expect(filterByStatus(frota, ["moving"]).map((x) => x.id)).toEqual(["1", "5"]);
  expect(filterByStatus(frota, ["stopped", "offline"]).map((x) => x.id)).toEqual(["2", "4"]);
  expect(isAllStatusSelected(["moving"])).toBe(false);
});

test("nenhum marcado não mostra veículos", () => {
  expect(filterByStatus(frota, [])).toEqual([]);
});
