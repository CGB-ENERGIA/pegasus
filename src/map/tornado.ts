import type { ExpressionSpecification, StyleImageInterface } from "maplibre-gl";

/**
 * O redemoinho da região de uma obra programada: um tornado visto de cima. Braços em espiral giram
 * devagar e fios de vento entram pelo contorno, acelerando até o centro. É uma imagem só, animada e
 * usada por todas as obras; o tamanho no mapa acompanha o raio real de cada uma.
 */

/** Lado da imagem, em pixels. */
export const TORNADO_PX = 384;
const ARMS = 5;
const ARM_STEPS = 40;
/** Raio livre no centro (0 a 1), para o número da obra. */
const EYE = 0.12;
/** Quanto cada braço enrola do contorno ao centro. */
const ARM_TWIST = 1.55 * Math.PI;
const SECONDS_PER_TURN = 9;
const STREAKS = 34;
const FRAME_MS = 33;

const EARTH_AROUND_M = 40_075_016.686;
const TILE_PX = 512;
/** `icon-size` no zoom 0; dobra a cada nível, como o próprio mapa. */
export const iconScale = (reachM: number, latitude: number) =>
  (2 * reachM * TILE_PX) / (EARTH_AROUND_M * Math.cos((latitude * Math.PI) / 180)) / TORNADO_PX;

/**
 * `icon-size` a partir da propriedade `scale`. Um valor por nível de zoom: o MapLibre guarda o tamanho
 * com pouca precisão e só entre dois níveis vizinhos ele acompanha o círculo.
 */
export const ICON_SIZE = [
  "interpolate",
  ["exponential", 2],
  ["zoom"],
  ...Array.from({ length: 17 }, (_, index) => [index + 5, ["*", ["get", "scale"], 2 ** (index + 5)]]).flat()
] as unknown as ExpressionSpecification;

interface Polar {
  /** 1 no contorno, 0 no centro. */
  r: number;
  angle: number;
}

export function armPath(arm: number, arms: number, turns: number): Polar[] {
  const start = 2 * Math.PI * (arm / arms + turns);
  return Array.from({ length: ARM_STEPS }, (_, step) => {
    const u = step / (ARM_STEPS - 1);
    return { r: 1 - (1 - EYE) * u ** 0.85, angle: start + ARM_TWIST * u ** 1.5 };
  });
}

/** Sorteio fixo: cada fio tem sempre o mesmo caminho, sem guardar estado entre os quadros. */
const seeded = (index: number, salt: number) => {
  const value = Math.sin(index * 127.1 + salt * 311.7) * 43_758.5453;
  return value - Math.floor(value);
};

export function streaksAt(seconds: number): Array<Polar & { alpha: number; length: number }> {
  return Array.from({ length: STREAKS }, (_, index) => {
    const life = 3 + seeded(index, 1) * 2;
    const phase = (seconds / life + seeded(index, 2)) % 1;
    return {
      r: 1 - (1 - EYE) * phase ** 1.2,
      angle: 2 * Math.PI * (seeded(index, 3) + seconds / SECONDS_PER_TURN) + 2.6 * Math.PI * phase ** 2,
      alpha: Math.sin(Math.PI * phase),
      length: 0.16 + 0.42 * phase
    };
  });
}

function draw(context: CanvasRenderingContext2D, seconds: number, dark: boolean) {
  const center = TORNADO_PX / 2;
  const radius = center - 3;
  const arm = dark ? "240, 122, 150" : "160, 24, 60";
  const wind = dark ? "255, 226, 233" : "184, 32, 84";
  const at = ({ r, angle }: Polar): [number, number] => [center + radius * r * Math.cos(angle), center + radius * r * Math.sin(angle)];
  context.clearRect(0, 0, TORNADO_PX, TORNADO_PX);
  context.lineCap = "round";

  // Cada braço é uma fita só: nasce fina no contorno, engrossa no meio e afina no olho.
  const fade = context.createRadialGradient(center, center, radius * EYE, center, center, radius);
  fade.addColorStop(0, `rgba(${arm}, 0.5)`);
  fade.addColorStop(0.55, `rgba(${arm}, 0.3)`);
  fade.addColorStop(1, `rgba(${arm}, 0.04)`);
  context.fillStyle = fade;
  for (let index = 0; index < ARMS; index += 1) {
    const path = armPath(index, ARMS, seconds / SECONDS_PER_TURN);
    const middle = path.map(at);
    const edges = middle.map(([x, y], step) => {
      const [fromX, fromY] = middle[Math.max(0, step - 1)];
      const [toX, toY] = middle[Math.min(middle.length - 1, step + 1)];
      const size = Math.hypot(toX - fromX, toY - fromY) || 1;
      const half = 11 * Math.sin(Math.PI * (step / (middle.length - 1)) ** 0.8);
      const [acrossX, acrossY] = [(-(toY - fromY) / size) * half, ((toX - fromX) / size) * half];
      return { outer: [x + acrossX, y + acrossY] as const, inner: [x - acrossX, y - acrossY] as const };
    });
    context.beginPath();
    edges.forEach(({ outer }, step) => (step ? context.lineTo(...outer) : context.moveTo(...outer)));
    [...edges].reverse().forEach(({ inner }) => context.lineTo(...inner));
    context.closePath();
    context.fill();
  }
  for (const streak of streaksAt(seconds)) {
    if (streak.alpha < 0.05) continue;
    context.lineWidth = 2.4;
    context.strokeStyle = `rgba(${wind}, ${(0.75 * streak.alpha).toFixed(3)})`;
    context.beginPath();
    context.arc(center, center, radius * streak.r, streak.angle - streak.length, streak.angle);
    context.stroke();
  }
}

/** Imagem animada do MapLibre. `isDark`: o fundo do mapa agora; `still`: quem pediu menos movimento vê o desenho parado. */
export function tornadoImage(isDark: () => boolean, still: () => boolean): StyleImageInterface | null {
  const canvas = document.createElement("canvas");
  canvas.width = TORNADO_PX;
  canvas.height = TORNADO_PX;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  let drawnAt = -Infinity;
  let drawnDark: boolean | null = null;
  const image = {
    width: TORNADO_PX,
    height: TORNADO_PX,
    data: new Uint8ClampedArray(TORNADO_PX * TORNADO_PX * 4),
    render() {
      const now = performance.now();
      const dark = isDark();
      if (dark === drawnDark && (still() || now - drawnAt < FRAME_MS)) return false;
      drawnAt = now;
      drawnDark = dark;
      draw(context, still() ? 0 : now / 1000, dark);
      image.data = context.getImageData(0, 0, TORNADO_PX, TORNADO_PX).data;
      return true;
    }
  };
  return image;
}

export const TORNADO_FRAME_MS = FRAME_MS;
