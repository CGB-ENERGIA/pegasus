/** Andar pelo lugar: posição dos olhos e para onde olham. */

export interface Eye {
  longitude: number;
  latitude: number;
  /** Metros acima do chão. */
  height: number;
  bearing: number;
  /** 0 olha para o chão; 90, para o horizonte. */
  pitch: number;
}

export interface Stride {
  /** 1 para a frente, -1 para trás. */
  forward: number;
  /** 1 para a direita, -1 para a esquerda. */
  side: number;
  fast: boolean;
}

export const EYE_HEIGHT = 7;
const HEIGHTS = [1.7, 200] as const;
const PITCHES = [20, 85] as const;
const DEGREE_M = 111_195;

const clamp = (value: number, [min, max]: readonly [number, number]) => Math.min(max, Math.max(min, value));

export function step(eye: Eye, { forward, side, fast }: Stride, passedMs: number): Eye {
  const size = Math.hypot(forward, side);
  if (!size) return eye;
  // Do alto, o mesmo passo parece lento: a velocidade cresce com a altura.
  const meters = ((9 + eye.height * 0.7) * (fast ? 3 : 1) * passedMs) / 1000;
  const angle = ((eye.bearing * Math.PI) / 180) + Math.atan2(side, forward);
  return {
    ...eye,
    latitude: eye.latitude + (Math.cos(angle) * meters) / DEGREE_M,
    longitude: eye.longitude + (Math.sin(angle) * meters) / (DEGREE_M * Math.cos((eye.latitude * Math.PI) / 180))
  };
}

/** `lift` multiplica a altura. */
export function look(eye: Eye, { turn, tilt, lift = 1 }: { turn: number; tilt: number; lift?: number }): Eye {
  return {
    ...eye,
    bearing: (eye.bearing + turn + 360) % 360,
    pitch: clamp(eye.pitch + tilt, PITCHES),
    height: clamp(eye.height * lift, HEIGHTS)
  };
}

/** Graus que a vista gira e inclina a cada pixel arrastado. A vista vai para onde o mouse vai, nos dois modos. */
export const dragView = (mode: "orbit" | "walk", dx: number, dy: number) =>
  // Em volta do lugar, subir o mouse sobe a câmera: ela passa a ver mais de cima, com menos inclinação.
  mode === "walk" ? { turn: dx * 0.2, tilt: -dy * 0.16 } : { turn: dx * 0.3, tilt: dy * 0.22 };

/** Abertura vertical da câmera do MapLibre, em graus. */
const FIELD_OF_VIEW = 36.87;
const EARTH_M = DEGREE_M * 360;
/** Distância do centro da vista. Perto demais o MapLibre corta o fundo; longe demais, perde a nitidez do chão. */
const AHEAD = [50, 500] as const;

/** Câmera livre (posição e altitude dos olhos) nos termos do MapLibre: centro da vista, altitude dele e zoom. */
export function cameraFor(
  { longitude, latitude, altitude, bearing, pitch }: { longitude: number; latitude: number; altitude: number; bearing: number; pitch: number },
  viewHeight: number,
  aboveGround = 0
) {
  const [turn, tilt] = [(bearing * Math.PI) / 180, (pitch * Math.PI) / 180];
  const ahead = clamp(aboveGround / Math.max(0.05, Math.cos(tilt)), AHEAD);
  const flat = ahead * Math.sin(tilt);
  const lat = latitude + (Math.cos(turn) * flat) / DEGREE_M;
  const lng = longitude + (Math.sin(turn) * flat) / (DEGREE_M * Math.cos((latitude * Math.PI) / 180));
  const focal = viewHeight / 2 / Math.tan(((FIELD_OF_VIEW / 2) * Math.PI) / 180);
  return {
    center: [lng, lat] as [number, number],
    elevation: altitude - ahead * Math.cos(tilt),
    zoom: Math.log2(((focal / ahead) * EARTH_M * Math.cos((lat * Math.PI) / 180)) / 512),
    bearing,
    pitch
  };
}
