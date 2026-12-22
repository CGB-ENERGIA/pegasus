import type { ExpressionSpecification, Map } from "maplibre-gl";
import type { Theme } from "../theme/theme";
import { STATE_COLORS, type FleetState } from "./vehicle-groups";
import { VEHICLE_SHAPES, type VehicleShape } from "./vehicle-shape";

/**
 * Os veículos vistos de cima, com a frente para o norte. A carroceria tem a cor da situação; o resto (vidro, carga,
 * lança, cesto) é neutro, para o tipo ser lido pela forma e a situação pela cor.
 */

const PREFIX = "carro:";
/** Sem sinal no dia mostrado: o lugar é antigo, então o veículo aparece só no contorno. */
const OLD = "vazado";
/** Lado da imagem em pixels de tela; sobra espaço à frente para a luz dos faróis. */
const SIDE = 72;
const RATIO = 3;

const GLASS = "#1b2429";
const TYRE = "#121010";
const PALE = "#f1eeee";
const STEEL = "#c9c3c4";
const DECK = "#3a3335";
const TONES: Record<Theme, { edge: string; shadow: string }> = {
  dark: { edge: "#f5f4f4", shadow: "rgb(0 0 0 / 0.75)" },
  light: { edge: "#2a2124", shadow: "rgb(42 24 30 / 0.45)" }
};

type Pen = CanvasRenderingContext2D;

/** Retângulo de cantos arredondados pelo centro. */
function plate(pen: Pen, x: number, y: number, width: number, height: number, radius: number | number[], fill: string | CanvasGradient) {
  pen.beginPath();
  pen.roundRect(x - width / 2, y - height / 2, width, height, radius);
  pen.fillStyle = fill;
  pen.fill();
}

/** Mais claro no meio e mais escuro nas laterais: dá volume sem escolher um lado para o sol, já que o carro gira. */
function paintwork(pen: Pen, width: number, color: string) {
  const gradient = pen.createLinearGradient(-width / 2, 0, width / 2, 0);
  const mix = (amount: string) => `color-mix(in srgb, ${color}, ${amount})`;
  gradient.addColorStop(0, mix("#000 30%"));
  gradient.addColorStop(0.24, color);
  gradient.addColorStop(0.5, mix("#fff 30%"));
  gradient.addColorStop(0.76, color);
  gradient.addColorStop(1, mix("#000 30%"));
  return gradient;
}

const wheels = (pen: Pen, half: number, rows: number[]) => {
  for (const y of rows) for (const side of [-1, 1]) plate(pen, side * half, y, 3, 6, 1.2, TYRE);
};

const lamps = (pen: Pen, front: number, back: number, half: number) => {
  for (const side of [-1, 1]) {
    plate(pen, side * half, front, 3.2, 1.6, 0.7, "#fff6d8");
    plate(pen, side * half, back, 3, 1.4, 0.6, "#c8283a");
  }
};

/** Cabine avançada de caminhão: teto, para-brisa e retrovisores. */
function truckCab(pen: Pen, y: number, width: number, color: string) {
  for (const side of [-1, 1]) plate(pen, side * (width / 2 + 1.4), y - 3, 1.8, 3.4, 0.7, TYRE);
  plate(pen, 0, y, width, 11, [4, 4, 1.5, 1.5], paintwork(pen, width, color));
  plate(pen, 0, y - 2.6, width - 3.4, 3.2, [2, 2, 0.8, 0.8], GLASS);
  for (const side of [-1, 1]) plate(pen, side * (width / 2 - 2.6), y - 5, 2.8, 1.2, 0.5, "#fff6d8");
}

/** `outline` desenha só o contorno externo de cada forma: serve à sombra e ao filete. */
const OUTLINES: Record<VehicleShape, Array<[number, number, number, number, number]>> = {
  moto: [[0, 0, 5, 24, 2.5], [0, -5, 12, 2.4, 1.2]],
  leve: [[0, 0, 15, 30, 5.5]],
  picape: [[0, 0, 16, 36, 4.5]],
  caminhao: [[0, -17, 16, 11, 3.5], [0, 6, 18, 33, 1.8]],
  munck: [[0, -17, 16, 11, 3.5], [0, 6, 17, 33, 1.8]],
  sky: [[0, -14, 16, 11, 3.5], [0, 5, 16, 27, 1.8], [0, 20, 8, 8, 1.5]],
  oficina: [[0, 0, 17, 36, 4]]
};

const DRAW: Record<VehicleShape, (pen: Pen, color: string) => void> = {
  moto(pen, color) {
    plate(pen, 0, -9, 3.2, 7, 1.6, TYRE);
    plate(pen, 0, 9, 3.6, 7, 1.6, TYRE);
    plate(pen, 0, -5, 12, 1.8, 0.9, STEEL);
    plate(pen, 0, 1, 5.6, 13, 2.6, paintwork(pen, 5.6, color));
    // Piloto: ombros e capacete.
    plate(pen, 0, 2, 11, 6, 3, paintwork(pen, 11, color));
    plate(pen, 0, 0, 5.6, 5.6, 2.8, PALE);
    plate(pen, 0, -1.8, 4, 1.6, 0.8, GLASS);
  },
  leve(pen, color) {
    wheels(pen, 7.2, [-9, 9]);
    plate(pen, 0, 0, 15, 30, [6, 6, 4.5, 4.5], paintwork(pen, 15, color));
    plate(pen, 0, 1.5, 11.6, 18, 3.5, GLASS);
    plate(pen, 0, 2.2, 10.4, 9.6, 2, paintwork(pen, 10.4, color));
    lamps(pen, -13.6, 14, 5);
  },
  picape(pen, color) {
    wheels(pen, 7.8, [-11, 11]);
    plate(pen, 0, 0, 16, 36, [5.5, 5.5, 2.5, 2.5], paintwork(pen, 16, color));
    plate(pen, 0, -3.4, 12.6, 12.6, 3, GLASS);
    plate(pen, 0, -2.8, 11.2, 6.4, 1.6, paintwork(pen, 11.2, color));
    // Caçamba.
    plate(pen, 0, 10.4, 12.4, 12.4, 1.2, DECK);
    for (const x of [-3.6, 0, 3.6]) plate(pen, x, 10.4, 0.8, 11, 0.4, "#5a5053");
    lamps(pen, -16.6, 17.2, 5.4);
  },
  caminhao(pen, color) {
    wheels(pen, 8.4, [-15, 8, 16]);
    truckCab(pen, -17, 16, color);
    plate(pen, 0, 6, 18, 33, 1.8, paintwork(pen, 18, color));
    // Teto do baú, com as nervuras.
    for (const y of [-6, -1, 4, 9, 14, 19]) plate(pen, 0, y, 14.6, 1.1, 0.4, "rgb(18 16 16 / 0.32)");
    plate(pen, 0, 6, 1.6, 31, 0.6, PALE);
  },
  munck(pen, color) {
    wheels(pen, 8, [-15, 8, 16]);
    truckCab(pen, -17, 16, color);
    plate(pen, 0, 6, 17, 33, 1.8, paintwork(pen, 17, color));
    plate(pen, 0, 9.5, 13, 24, 1, DECK);
    for (const y of [4, 9, 14, 19]) plate(pen, 0, y, 13, 0.7, 0.3, "#5a5053");
    // Guindaste: pés, torre e lança dobrada sobre a carga.
    plate(pen, 0, -6.6, 21, 2.4, 1, STEEL);
    pen.save();
    pen.translate(0, -6.6);
    pen.rotate(0.2);
    plate(pen, 0, 12, 4.2, 25, 1.4, "#14100f");
    plate(pen, 0, 12, 2.8, 23.6, 0.9, PALE);
    pen.restore();
    plate(pen, 0, -6.6, 6.4, 6.4, 3.2, "#14100f");
    plate(pen, 0, -6.6, 4, 4, 2, STEEL);
  },
  sky(pen, color) {
    wheels(pen, 7.6, [-12, 8]);
    truckCab(pen, -14, 16, color);
    plate(pen, 0, 5, 16, 27, 1.8, paintwork(pen, 16, color));
    plate(pen, -5, 6, 3.2, 21, 0.8, DECK);
    plate(pen, 5, 6, 3.2, 21, 0.8, DECK);
    // Lança recolhida ao longo do carro, com o cesto para fora atrás.
    plate(pen, 0, 4, 5, 32, 1.6, "#14100f");
    plate(pen, 0, 4, 3.4, 30.4, 1, PALE);
    plate(pen, 0, -7, 6.6, 6.6, 3.3, STEEL);
    plate(pen, 0, 20, 9, 9, 1.8, "#14100f");
    plate(pen, 0, 20, 7.2, 7.2, 1.2, PALE);
    plate(pen, 0, 20, 4.8, 4.8, 0.8, DECK);
  },
  oficina(pen, color) {
    wheels(pen, 8.2, [-11, 12]);
    plate(pen, 0, 0, 17, 36, [5, 5, 2, 2], paintwork(pen, 17, color));
    plate(pen, 0, -11.4, 13.6, 4.6, [2.4, 2.4, 1, 1], GLASS);
    // Bagageiro com escada.
    plate(pen, 0, 4.6, 12.4, 23, 1.4, DECK);
    for (const x of [-3.4, 3.4]) plate(pen, x, 4.6, 1.2, 21, 0.5, PALE);
    for (const y of [-3, 1, 5, 9, 13]) plate(pen, 0, y, 7, 1, 0.4, PALE);
    lamps(pen, -16.6, 17.2, 5.8);
  }
};

const FRONT: Record<VehicleShape, { y: number; half: number }> = {
  moto: { y: -12, half: 0 },
  leve: { y: -14, half: 5 },
  picape: { y: -17, half: 5.4 },
  caminhao: { y: -22, half: 5.4 },
  munck: { y: -22, half: 5.4 },
  sky: { y: -19, half: 5.4 },
  oficina: { y: -17, half: 5.8 }
};

/** Luz dos faróis no chão: só de noite e só em quem está andando. */
function beams(pen: Pen, shape: VehicleShape) {
  const { y, half } = FRONT[shape];
  const reach = SIDE / 2 + y;
  for (const side of half ? [-1, 1] : [0]) {
    const x = side * half;
    const light = pen.createLinearGradient(0, y, 0, y - reach);
    light.addColorStop(0, "rgb(255 240 200 / 0.6)");
    light.addColorStop(1, "rgb(255 240 200 / 0)");
    pen.beginPath();
    pen.moveTo(x - 1.4, y);
    pen.lineTo(x + side * 2 - 5, y - reach);
    pen.lineTo(x + side * 2 + 5, y - reach);
    pen.lineTo(x + 1.4, y);
    pen.closePath();
    pen.fillStyle = light;
    pen.fill();
  }
}

/** Só o contorno, num traço contínuo: as peças da silhueta viram uma forma única. */
function hollow(pen: Pen, shape: VehicleShape, state: FleetState, tone: Theme) {
  const trace = (grow: number) => {
    pen.beginPath();
    for (const [x, y, width, height, radius] of OUTLINES[shape])
      pen.roundRect(x - (width + grow) / 2, y - (height + grow) / 2, width + grow, height + grow, radius + grow / 2);
  };
  const layer = (grow: number, fill: string) => {
    trace(grow);
    pen.fillStyle = fill;
    pen.fill();
  };
  layer(4.4, tone === "dark" ? "#0c090a" : "#ffffff");
  layer(2.4, tone === "dark" ? "#c9bfc2" : STATE_COLORS[state === "idle" ? "offline" : state]);
  pen.globalCompositeOperation = "destination-out";
  layer(-1.4, "#000");
  pen.globalCompositeOperation = "source-over";
  layer(-1.4, tone === "dark" ? "rgb(12 9 10 / 0.4)" : "rgb(255 255 255 / 0.55)");
}

export function drawVehicle(shape: VehicleShape, state: FleetState, tone: Theme, old = false): ImageData | null {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE * RATIO;
  const pen = canvas.getContext("2d");
  if (!pen) return null;
  pen.scale(RATIO, RATIO);
  pen.translate(SIDE / 2, SIDE / 2);
  if (old) {
    hollow(pen, shape, state, tone);
    return pen.getImageData(0, 0, canvas.width, canvas.height);
  }
  if (tone === "dark" && state === "moving") beams(pen, shape);

  const { edge, shadow } = TONES[tone];
  pen.save();
  pen.shadowColor = shadow;
  pen.shadowBlur = 7 * RATIO;
  for (const [x, y, width, height, radius] of OUTLINES[shape]) plate(pen, x, y, width + 2.2, height + 2.2, radius + 1, edge);
  pen.restore();
  DRAW[shape](pen, STATE_COLORS[state]);
  return pen.getImageData(0, 0, canvas.width, canvas.height);
}

/** Cria sob demanda os veículos que o mapa pede. */
export function serveVehicleIcons(map: Map) {
  map.on("styleimagemissing", ({ id }) => {
    if (!id.startsWith(PREFIX) || map.hasImage(id)) return;
    const [shape, state, tone, old] = id.slice(PREFIX.length).split(":");
    const known = VEHICLE_SHAPES.find((item) => item === shape) ?? "leve";
    const image = drawVehicle(known, state in STATE_COLORS ? (state as FleetState) : "offline", tone === "light" ? "light" : "dark", old === OLD);
    if (image) map.addImage(id, image, { pixelRatio: RATIO });
  });
}

/** Nome da imagem a partir das propriedades `shape`, `icon` e `old` da feição. */
export const vehicleIcon = (tone: Theme) =>
  ["concat", PREFIX, ["coalesce", ["get", "shape"], "leve"], ":", ["coalesce", ["get", "icon"], "offline"], `:${tone}`, ["case", ["==", ["get", "old"], true], `:${OLD}`, ""]] as unknown as ExpressionSpecification;

/** Cresce com a aproximação: de longe é uma marca, de perto dá para reconhecer o tipo. */
export const vehicleSize = (scale: ExpressionSpecification | number) =>
  ["interpolate", ["linear"], ["zoom"], 7, ["*", 0.74, scale], 12, ["*", 0.86, scale], 16, ["*", 1.2, scale], 19, ["*", 1.7, scale]] as unknown as ExpressionSpecification;
