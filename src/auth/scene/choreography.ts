/** Tempos, qualidade e encaixe da cena do login. Sem Three.js, para poder ser testado. */

export type IntroMode = "full" | "short" | "static";

export function introMode(input: { seen: boolean; reducedMotion: boolean; webgl: boolean }): IntroMode {
  if (input.reducedMotion || !input.webgl) return "static";
  return input.seen ? "short" : "full";
}

/** Segundos até o Pegasus estar montado. */
export function introDuration(mode: IntroMode) {
  if (mode === "full") return 3.2;
  return mode === "short" ? 1.1 : 0;
}

/** Segundos entre a senha aceita e o sistema em tela cheia. */
export const LAUNCH_SECONDS = 1.7;

export const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
/** Avanço de `value` dentro do trecho [from, to], de 0 a 1. */
export const span = (value: number, from: number, to: number) => clamp01((value - from) / (to - from));
export const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);
export const easeIn = (t: number) => t * t * t;
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export type Point = readonly [number, number];

/**
 * As oito facetas do losango da marca, em sentido horário a partir do topo.
 * Unidade: metade da largura do vão central (o losango inteiro mede 4 × 6).
 */
export const GATE_FACETS: ReadonlyArray<{ color: string; points: readonly Point[] }> = [
  { color: "#701420", points: [[0, 3], [1, 2], [0, 1], [-1, 2]] },
  { color: "#7c1428", points: [[1, 2], [2, 1], [1, 0], [0, 1]] },
  { color: "#a0183c", points: [[2, 1], [2, -1], [1, 0]] },
  { color: "#7c1428", points: [[1, 0], [2, -1], [1, -2], [0, -1]] },
  { color: "#701420", points: [[0, -1], [1, -2], [0, -3], [-1, -2]] },
  { color: "#a0183c", points: [[-1, 0], [0, -1], [-1, -2], [-2, -1]] },
  { color: "#b82054", points: [[-2, 1], [-1, 0], [-2, -1]] },
  { color: "#a0183c", points: [[-1, 2], [0, 1], [-1, 0], [-2, 1]] }
];
export const GATE_UNITS_HIGH = 6;

export const litFacets = (characters: number) => Math.min(GATE_FACETS.length, Math.max(0, characters));

/** Entrada no mapa: `t` de 0 (senha aceita) a 1 (sistema em tela cheia). */
export function launchPose(t: number) {
  return {
    /** O Pegasus recua antes de disparar. */
    crouch: Math.sin(span(t, 0, 0.3) * Math.PI),
    open: easeOut(span(t, 0.06, 0.55)),
    flight: easeInOut(span(t, 0.12, 0.7)),
    /** Até a frente do vão, ainda deste lado do losango. */
    approach: easeInOut(span(t, 0.12, 0.56)),
    /** Do vão para dentro do sistema. */
    plunge: easeIn(span(t, 0.46, 0.74)),
    dolly: easeInOut(span(t, 0.36, 1))
  };
}

/** Teto da espera pelo sistema montar atrás do login. */
export const CALM_LIMIT_MS = 1700;
const CALM_START_MS = 350;
const CALM_FRAMES = 7;

/** Recebe o instante de cada quadro e devolve true quando a página parou de travar. */
export function calmDetector() {
  let first = -1;
  let last = 0;
  let streak = 0;
  return (now: number) => {
    if (first < 0) {
      first = last = now;
      return false;
    }
    streak = now - last < 45 ? streak + 1 : 0;
    last = now;
    const waited = now - first;
    return waited >= CALM_LIMIT_MS || (waited >= CALM_START_MS && streak >= CALM_FRAMES);
  };
}

export interface Quality {
  level: "full" | "light";
  maxPixelRatio: number;
  samples: number;
  buildings: number;
  sparks: number;
}

export function pickQuality(device: { width: number; cores: number }): Quality {
  if (device.width < 760 || device.cores <= 4)
    return { level: "light", maxPixelRatio: 1.25, samples: 2, buildings: 500, sparks: 450 };
  return { level: "full", maxPixelRatio: 1.75, samples: 4, buildings: 1300, sparks: 1300 };
}

const MIN_RATIO = 0.7;
const SLOW_MS = 21;
const SMOOTH_MS = 17.6;

export interface Resolution {
  ratio: number;
  /** Teto: o da tela, ou o maior valor que ainda não travou. */
  ceiling: number;
  /** Como estava na primeira vez que travou, para saber se reduzir ajudou. */
  before: { ratio: number; frameMs: number } | null;
  settled: boolean;
}

export const startResolution = (ratio: number, ceiling: number): Resolution => ({
  ratio: Math.min(ratio, ceiling),
  ceiling,
  before: null,
  settled: false
});

/** Próxima resolução a partir do tempo médio de quadro. Devolve o mesmo objeto se nada muda. */
export function adaptResolution(state: Resolution, frameMs: number): Resolution {
  if (state.settled) return state;
  if (frameMs > SLOW_MS) {
    const before = state.before ?? { ratio: state.ratio, frameMs };
    if (state.ratio <= MIN_RATIO) {
      const helped = frameMs < before.frameMs * 0.85;
      return helped ? state : { ...state, ratio: before.ratio, settled: true };
    }
    const ratio = Math.max(MIN_RATIO, state.ratio * 0.8);
    return { ratio, ceiling: ratio, before, settled: false };
  }
  if (frameMs < SMOOTH_MS && state.ratio < state.ceiling)
    return { ...state, ratio: Math.min(state.ceiling, state.ratio * 1.2) };
  return state;
}

export interface PlaneCamera {
  distance: number;
  fov: number;
  width: number;
  height: number;
}

/** Converte um retângulo da página para o plano 3D paralelo à tela, à distância dada da câmera. */
export function placeOnPlane(
  rect: { left: number; top: number; width: number; height: number },
  camera: PlaneCamera
) {
  const unitsPerPixel = (2 * camera.distance * Math.tan((camera.fov * Math.PI) / 360)) / camera.height;
  return {
    x: (rect.left + rect.width / 2 - camera.width / 2) * unitsPerPixel,
    y: (camera.height / 2 - rect.top - rect.height / 2) * unitsPerPixel,
    width: rect.width * unitsPerPixel,
    height: rect.height * unitsPerPixel
  };
}
