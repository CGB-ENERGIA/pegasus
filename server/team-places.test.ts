import { expect, test } from "bun:test";
import { createTeamPlaces, parsePlaces } from "./team-places";

const good = { name: " Hotel A ", kind: "hotel", latitude: -4.5, longitude: -45.1 };

test("lê só o que serve: nome, tipo e coordenada", () => {
  expect(parsePlaces({ places: [good, { ...good, name: "" }, { ...good, kind: "bar" }, { ...good, latitude: 0, longitude: 0 }, { ...good, latitude: "x" }, null, { ...good, gasto: 100 }] })).toEqual([
    { name: "Hotel A", kind: "hotel", latitude: -4.5, longitude: -45.1 },
    { name: "Hotel A", kind: "hotel", latitude: -4.5, longitude: -45.1 }
  ]);
  expect(parsePlaces(null)).toEqual([]);
});

test("sem lista ou fora do ar não derruba nada; a mesma lista relida é o mesmo objeto", async () => {
  let clock = 0, answer: () => Promise<unknown> = async () => null;
  const load = createTeamPlaces(() => answer(), () => clock);
  expect(await load()).toEqual([]);
  clock += 11 * 60_000;
  answer = async () => ({ places: [good] });
  const first = await load();
  expect(first).toHaveLength(1);
  clock += 11 * 60_000;
  expect(await load()).toBe(first);
  clock += 11 * 60_000;
  answer = async () => { throw new Error("fora"); };
  expect(await load()).toBe(first);
});
