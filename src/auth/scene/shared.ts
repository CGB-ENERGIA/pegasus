import { Color, Vector2 } from "three";

export const IVORY = new Color("#f7f2f1");
export const WINE = new Color("#ad1a40");
export const WINE_LIGHT = new Color("#f2496a");
export const WINE_DEEP = new Color("#7c1428");

/** Valores que todas as partes da cena leem. */
export const createShared = () => ({
  uTime: { value: 0 },
  uResolution: { value: new Vector2(1, 1) },
  /** 0 = parado, 1 = câmera em plena arrancada. */
  uRush: { value: 0 }
});
export type Shared = ReturnType<typeof createShared>;

/** Fundo noturno em função da posição na tela; a névoa da cidade some exatamente nele. */
export const SKY_GLSL = /* glsl */ `
  uniform vec2 uResolution;
  vec3 skyColor() {
    vec2 uv = gl_FragCoord.xy / uResolution;
    float horizon = exp(-pow((uv.y - 0.72) * 3.4, 2.0));
    float side = 0.55 + 0.45 * smoothstep(0.0, 1.0, uv.x);
    return vec3(0.0050, 0.0040, 0.0044) + vec3(0.026, 0.0022, 0.0075) * horizon * side;
  }
`;

export const HASH_GLSL = /* glsl */ `
  float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`;

/** Gerador com semente: a cidade é sempre a mesma. */
export function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}
