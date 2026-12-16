import { expect, test } from "bun:test";
import { parseGeofence } from "./geofence";

test("cerca circular: lon,lat,raio em metros", () => {
  expect(parseGeofence({ id: 7, name: "Posto Bacabal", type: 2, parameter: "-44.78,-4.22,300" })).toEqual({
    id: "7",
    name: "Posto Bacabal",
    kind: "circle",
    lon: -44.78,
    lat: -4.22,
    radiusM: 300
  });
});

test("cerca poligonal: lista lon,lat separada por ;", () => {
  const g = parseGeofence({ id: "9", name: "Base", type: 3, parameter: "-45.1,-3.5;-45.2,-3.5;-45.2,-3.6" });
  expect(g).toEqual({ id: "9", name: "Base", kind: "polygon", points: [[-45.1, -3.5], [-45.2, -3.5], [-45.2, -3.6]] });
});

test("tipo desconhecido ou parâmetro inválido não derruba: vira 'unknown'", () => {
  expect(parseGeofence({ id: 1, name: "X", type: 9, parameter: "1,2,3" }).kind).toBe("unknown");
  expect(parseGeofence({ id: 2, name: "Y", type: 2, parameter: "abc" }).kind).toBe("unknown");
  expect(parseGeofence({ id: 3, name: "Z", type: 2, parameter: "-44.7,-4.2,50000" }).kind).toBe("unknown");
});
