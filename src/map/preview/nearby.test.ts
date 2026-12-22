import { expect, test } from "bun:test";
import type { Vehicle } from "../../types";
import { BASES } from "../bases";
import { describePlace, freeLabels, nearbyVehicles, streetViewUrl } from "./nearby";

const vehicle = (id: string, latitude: number, longitude: number) =>
  ({ id, plate: id.toUpperCase(), latitude, longitude, team: { prefix: `MA-${id}` } }) as unknown as Vehicle;

test("por perto: do mais próximo ao mais distante, sem quem está longe ou sem posição", () => {
  const list = [vehicle("longe", -4.3, -44.8), vehicle("b", -4.205, -44.8), vehicle("a", -4.2, -44.8), vehicle("zero", 0, 0)];
  expect(nearbyVehicles(list, -4.2, -44.8).map(({ vehicle: { id } }) => id)).toEqual(["a", "b"]);
});

test("o lugar recebe o nome do veículo, da base ou só a coordenada", () => {
  expect(describePlace(-4.2, -44.8, vehicle("a", -4.2, -44.8))).toEqual({ title: "MA-a · A", coordinates: "-4,20000, -44,80000" });
  const [base] = BASES;
  expect(describePlace(base.latitude, base.longitude, null).title).toBe(`Base ${base.name}`);
  expect(describePlace(-1, -30, null).title).toBe("Ponto no mapa");
});

test("endereço do Street View leva só a coordenada", () => {
  expect(streetViewUrl(-4.224912345, -44.78)).toBe("https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=-4.224912,-44.780000");
});

test("etiquetas que se encostam: fica a mais importante; quem está livre aparece", () => {
  const box = (x: number, y: number, width = 70) => ({ x, y, width, height: 24 });
  expect(freeLabels([box(100, 100), box(120, 110), box(400, 100), box(165, 100, 90)])).toEqual([true, false, true, false]);
  expect(freeLabels([])).toEqual([]);
});
