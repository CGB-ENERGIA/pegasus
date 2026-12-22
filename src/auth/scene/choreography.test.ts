import { describe, expect, test } from "bun:test";
import {
  CALM_LIMIT_MS,
  GATE_FACETS,
  adaptResolution,
  calmDetector,
  introDuration,
  introMode,
  launchPose,
  litFacets,
  pickQuality,
  placeOnPlane,
  span,
  startResolution
} from "./choreography";
import { PEGASUS_FACETS, PEGASUS_VERTICES } from "./pegasus-mesh";

describe("abertura", () => {
  test("a primeira visita vê a abertura completa e as seguintes a curta", () => {
    expect(introMode({ seen: false, reducedMotion: false, webgl: true })).toBe("full");
    expect(introMode({ seen: true, reducedMotion: false, webgl: true })).toBe("short");
    expect(introDuration("short")).toBeLessThan(introDuration("full"));
  });

  test("movimento reduzido ou aparelho sem 3D recebem a versão parada", () => {
    expect(introMode({ seen: false, reducedMotion: true, webgl: true })).toBe("static");
    expect(introMode({ seen: false, reducedMotion: false, webgl: false })).toBe("static");
  });
});

describe("losango", () => {
  test("acende uma faceta por caractere, até as oito", () => {
    expect(litFacets(0)).toBe(0);
    expect(litFacets(3)).toBe(3);
    expect(litFacets(8)).toBe(8);
    expect(litFacets(40)).toBe(8);
    expect(GATE_FACETS).toHaveLength(8);
  });

  test("as facetas deixam o centro livre e são simétricas em volta dele", () => {
    const corners = GATE_FACETS.flatMap((facet) => facet.points);
    expect(Math.min(...corners.map(([x, y]) => Math.abs(x) + Math.abs(y)))).toBeCloseTo(1);
    const sum = corners.reduce(([a, b], [x, y]) => [a + x, b + y], [0, 0]);
    expect(sum[0]).toBeCloseTo(0);
    expect(sum[1]).toBeCloseTo(0);
  });
});

test("span vai de 0 a 1 dentro do trecho e satura fora dele", () => {
  expect(span(0.5, 1, 2)).toBe(0);
  expect(span(1.5, 1, 2)).toBe(0.5);
  expect(span(9, 1, 2)).toBe(1);
});

describe("entrada no mapa", () => {
  test("começa parada e termina com a câmera no centro do losango e tudo aberto", () => {
    expect(launchPose(0)).toMatchObject({ dolly: 0, open: 0, flight: 0 });
    expect(launchPose(1)).toMatchObject({ dolly: 1, open: 1, flight: 1 });
  });

  test("o Pegasus atravessa antes da câmera e o losango abre antes dele", () => {
    for (const t of [0.4, 0.5, 0.6, 0.7]) {
      const pose = launchPose(t);
      expect(pose.flight).toBeGreaterThan(pose.dolly);
      expect(pose.open).toBeGreaterThan(pose.dolly);
    }
  });
});

test("o Pegasus só mergulha depois de estar no centro do vão", () => {
  for (let t = 0; t <= 1; t += 0.02) {
    const pose = launchPose(t);
    if (pose.plunge > 0) expect(pose.approach).toBeGreaterThan(0.9);
  }
  expect(launchPose(1)).toMatchObject({ approach: 1, plunge: 1 });
});

describe("espera pelo sistema", () => {
  const run = (frames: number[]) => {
    const calm = calmDetector();
    let now = 0;
    calm(now);
    for (const ms of frames) {
      now += ms;
      if (calm(now)) return now;
    }
    return null;
  };

  test("só decola depois que os quadros estabilizam", () => {
    const smooth = Array<number>(60).fill(16);
    expect(run([180, 190, 230, 16, 16, 250, ...smooth])).toBeGreaterThan(882);
    expect(run([180, 190, 230, 200])).toBeNull();
  });

  test("nunca espera mais que o limite, mesmo travando", () => {
    expect(run(Array<number>(40).fill(200))).toBeLessThanOrEqual(CALM_LIMIT_MS + 200);
  });
});

describe("qualidade", () => {
  test("celular e máquina fraca recebem a versão leve", () => {
    expect(pickQuality({ width: 390, cores: 8 }).level).toBe("light");
    expect(pickQuality({ width: 1920, cores: 2 }).level).toBe("light");
    expect(pickQuality({ width: 1920, cores: 8 }).level).toBe("full");
  });

  test("baixa a resolução quando os quadros atrasam, sem passar do piso", () => {
    const start = startResolution(1.5, 1.5);
    expect(adaptResolution(start, 16.7)).toBe(start);
    const slower = adaptResolution(start, 34);
    expect(slower.ratio).toBeLessThan(1.5);
    let state = start;
    for (let i = 1; i < 20; i += 1) state = adaptResolution(state, 34 + 200 / i);
    expect(state.ratio).toBeGreaterThanOrEqual(0.7);
  });

  test("sobe até o limite quando sobra folga, mas não volta ao que já travou", () => {
    const climbed = adaptResolution(startResolution(1, 1.75), 16.7);
    expect(climbed.ratio).toBeGreaterThan(1);
    const back = adaptResolution(climbed, 30);
    expect(back.ratio).toBeLessThan(climbed.ratio);
    expect(adaptResolution(back, 16.7).ratio).toBe(back.ratio);
  });

  test("se nem no piso acelerou, o limite é da tela: devolve a nitidez e para de mexer", () => {
    let state = startResolution(1.2, 1.2);
    const seen: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      state = adaptResolution(state, 33.3);
      seen.push(state.ratio);
    }
    expect(Math.min(...seen)).toBe(0.7);
    expect(state.ratio).toBe(1.2);
  });

  test("se no piso melhorou, fica no piso", () => {
    let state = startResolution(1.2, 1.2);
    for (const ms of [60, 50, 40, 30, 26, 25, 24]) state = adaptResolution(state, ms);
    expect(state.ratio).toBe(0.7);
  });
});

test("um retângulo da página vira posição e escala no plano 3D", () => {
  const camera = { distance: 10, fov: 90, width: 1000, height: 500 };
  const centered = placeOnPlane({ left: 400, top: 150, width: 200, height: 200 }, camera);
  expect(centered.x).toBeCloseTo(0);
  expect(centered.y).toBeCloseTo(0);
  expect(centered.height).toBeCloseTo(8);
  const corner = placeOnPlane({ left: 0, top: 0, width: 0, height: 0 }, camera);
  expect(corner.x).toBeCloseTo(-20);
  expect(corner.y).toBeCloseTo(10);
});

test("toda faceta do Pegasus aponta para vértices existentes e tem um tom por canto", () => {
  expect(PEGASUS_FACETS.length).toBeGreaterThan(50);
  for (const facet of PEGASUS_FACETS) {
    expect(facet.corners.length).toBeGreaterThanOrEqual(3);
    expect(facet.tones).toHaveLength(facet.corners.length);
    for (const corner of facet.corners) expect(PEGASUS_VERTICES[corner]).toBeDefined();
  }
});
