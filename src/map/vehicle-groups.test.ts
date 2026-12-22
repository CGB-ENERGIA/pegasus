import { describe, expect, test } from "bun:test";
import { BASES } from "./bases";
import { BASE_COUNT_OFFSET, GROUP_MAX_ZOOM, facetShares, groupVehicles, splitZoom, toPixels, type FleetSpot } from "./vehicle-groups";

const spot = (id: string, longitude: number, latitude: number, extra: Partial<FleetSpot> = {}): FleetSpot => ({
  id, longitude, latitude, state: "stopped", alert: false, dim: false, ...extra
});
const ids = (list: Array<{ id: string }>) => list.map((item) => item.id).sort();
const far = { longitude: -46.5, latitude: -5.2 };
const pile = [0, 1, 2].map((i) => spot(`p${i}`, far.longitude + i * 0.002, far.latitude));

describe("agrupamento", () => {
  test("quem está encoberto vira grupo; quem está sozinho continua como veículo", () => {
    const { groups, singles } = groupVehicles([...pile, spot("longe", -44, -3)], [], 8);
    expect(groups).toHaveLength(1);
    expect(ids(groups[0].members)).toEqual(["p0", "p1", "p2"]);
    expect(ids(singles)).toEqual(["longe"]);
  });

  test("nenhum veículo se perde nem aparece duas vezes, em qualquer zoom", () => {
    const fleet = Array.from({ length: 250 }, (_, i) => spot(`v${i}`, -46 + ((i * 37) % 100) / 60, -6 + ((i * 53) % 100) / 40));
    for (let zoom = 5; zoom <= 18; zoom += 0.5) {
      const { groups, singles } = groupVehicles(fleet, BASES, zoom);
      expect(ids([...groups.flatMap((group) => group.members), ...singles])).toEqual(ids(fleet));
    }
  });

  test("ao aproximar o grupo se abre, e bem de perto não há mais grupo", () => {
    expect(groupVehicles(pile, [], 14).groups).toHaveLength(0);
    expect(groupVehicles([spot("a", -45, -4), spot("b", -45, -4)], [], GROUP_MAX_ZOOM + 0.1).groups).toHaveLength(0);
  });

  test("grupos prontos não ficam encavalados", () => {
    const line = Array.from({ length: 40 }, (_, i) => spot(`l${i}`, -46 + i * 0.05, -5));
    const { groups } = groupVehicles(line, [], 8);
    const px = (longitude: number) => (longitude / 360) * 512 * 2 ** 8;
    const at = groups.map((group) => px(group.longitude)).sort((a, b) => a - b);
    for (let i = 1; i < at.length; i += 1) expect(at[i] - at[i - 1]).toBeGreaterThan(33);
  });

  test("quem está junto de uma base entra na conta do pino dela", () => {
    const base = BASES[0];
    const { groups, singles } = groupVehicles([spot("b1", base.longitude, base.latitude + 0.001)], BASES, 8);
    expect(singles).toHaveLength(0);
    expect(groups[0]).toMatchObject({ base: base.name, longitude: base.longitude, latitude: base.latitude });
  });

  test("na conta da base só entra quem está nela; quem está por perto fica numa conta à parte", () => {
    const base = BASES[0];
    const { groups, singles } = groupVehicles(
      [spot("perto", base.longitude + 0.05, base.latitude), spot("dentro", base.longitude, base.latitude)], BASES, 8
    );
    expect(singles).toHaveLength(0);
    expect(ids(groups.find((group) => group.base)!.members)).toEqual(["dentro"]);
    const near = groups.find((group) => group.near)!;
    expect(near).toMatchObject({ base: null, near: base.name, longitude: base.longitude, latitude: base.latitude });
    expect(ids(near.members)).toEqual(["perto"]);
  });

  test("a contagem ao lado do pino também guarda o seu espaço, em qualquer ordem", () => {
    const base = BASES[0];
    const [x, y] = toPixels(base.longitude, base.latitude, 8);
    const world = 512 * 2 ** 8;
    const beside = { longitude: ((x + BASE_COUNT_OFFSET.x + 20) / world - 0.5) * 360, latitude: base.latitude + 0.1 };
    expect(toPixels(beside.longitude, beside.latitude, 8)[1]).toBeLessThan(y);
    const fleet = [spot("v1", beside.longitude, beside.latitude), spot("b1", base.longitude, base.latitude)];
    for (const list of [fleet, [...fleet].reverse()]) {
      const { groups, singles } = groupVehicles(list, BASES, 8);
      expect(singles).toHaveLength(0);
      expect(groups.map((group) => [group.base, group.near, group.members.length])).toEqual([[base.name, null, 1], [null, base.name, 1]]);
    }
    // Sem ninguém na base não há contagem ali: o veículo fica no lugar dele.
    expect(ids(groupVehicles([fleet[0]], BASES, 8).singles)).toEqual(["v1"]);
  });

  test("a conta de quem está por perto se abre quando dá para ver cada um no seu lugar", () => {
    const base = BASES[0];
    const [near] = groupVehicles([spot("perto", base.longitude + 0.01, base.latitude)], BASES, 8).groups;
    const zoom = splitZoom(near, BASES, 8)!;
    expect(zoom).toBeGreaterThan(8);
    expect(ids(groupVehicles(near.members, BASES, zoom).singles)).toEqual(["perto"]);
  });

  test("com a camada de bases desligada, vale só a regra comum", () => {
    const base = BASES[0];
    expect(groupVehicles([spot("b1", base.longitude, base.latitude)], [], 8).groups).toHaveLength(0);
  });

  test("o apagado pelo filtro fica de fora do grupo, e o alerta de dentro é contado", () => {
    const [a, b, c] = pile;
    const { groups, singles } = groupVehicles([{ ...a, alert: true }, b, { ...c, dim: true }], [], 8);
    expect(ids(groups[0].members)).toEqual(["p0", "p1"]);
    expect(groups[0].alerts).toBe(1);
    expect(ids(singles)).toEqual(["p2"]);
  });

  test("diz em que zoom o grupo se abre; veículos no mesmo ponto não abrem", () => {
    const [group] = groupVehicles(pile, [], 8).groups;
    const zoom = splitZoom(group, [], 8)!;
    expect(zoom).toBeGreaterThan(8);
    expect(groupVehicles(group.members, [], zoom).groups[0]?.members.length ?? 0).toBeLessThan(3);
    const [same] = groupVehicles([spot("a", -45, -4), spot("b", -45, -4)], [], 8).groups;
    expect(splitZoom(same, [], 8)).toBeNull();
  });
});

describe("facetas do grupo", () => {
  test("as oito facetas seguem a proporção, na ordem: rodando, serviço, parado, sem comunicação, não rodou", () => {
    expect(facetShares({ moving: 2, service: 0, stopped: 2, offline: 4, idle: 0 })).toEqual([
      "moving", "moving", "stopped", "stopped", "offline", "offline", "offline", "offline"
    ]);
  });

  test("quem é minoria nunca some das facetas", () => {
    const facets = facetShares({ moving: 1, service: 1, stopped: 60, offline: 200, idle: 1 });
    expect(facets).toHaveLength(8);
    expect(new Set(facets)).toEqual(new Set(["moving", "service", "stopped", "offline", "idle"]));
  });
});
