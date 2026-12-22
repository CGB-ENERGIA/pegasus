/** Do contorno visto de cima ao volume: a planta existe nos mapas abertos, a altura quase nunca, então é estimada. */

export type Ring = ReadonlyArray<readonly [number, number]>;

export interface HouseShape {
  /** Centro, em metros. */
  x: number;
  y: number;
  /** Direção do lado maior, em radianos. */
  angle: number;
  length: number;
  width: number;
  area: number;
  /** Altura da parede. */
  wall: number;
  /** Telhado de duas águas; senão, laje no próprio contorno. */
  gable: boolean;
}

/** Quanto do retângulo o contorno precisa preencher para contar como retangular. */
const RECTANGULAR = 0.8;

export function houseShape(ring: Ring, height?: number): HouseShape {
  let area = 0;
  for (let index = 0; index < ring.length; index += 1) {
    const [a, b] = [ring[index], ring[(index + 1) % ring.length]];
    area += a[0] * b[1] - b[0] * a[1];
  }
  area = Math.abs(area) / 2;

  // Menor retângulo em volta, testando a direção de cada lado.
  let best: Omit<HouseShape, "area" | "wall" | "gable"> | null = null;
  for (let index = 0; index < ring.length; index += 1) {
    const [a, b] = [ring[index], ring[(index + 1) % ring.length]];
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y] of ring) {
      const [u, v] = [x * cos + y * sin, y * cos - x * sin];
      [u0, u1, v0, v1] = [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
    }
    const [long, short] = [u1 - u0, v1 - v0];
    if (best && long * short >= best.length * best.width - 1e-6) continue;
    const [u, v] = [(u0 + u1) / 2, (v0 + v1) / 2];
    const turned = short > long;
    best = {
      x: u * cos - v * sin,
      y: u * sin + v * cos,
      angle: turned ? angle + Math.PI / 2 : angle,
      length: turned ? short : long,
      width: turned ? long : short
    };
  }
  const box = best ?? { x: 0, y: 0, angle: 0, length: 0, width: 0 };
  const estimated = area > 900 ? 6 : area > 320 ? 4.2 : 2.9;
  return { ...box, area, wall: height && height > 2 ? height : estimated, gable: area / (box.length * box.width || 1) >= RECTANGULAR };
}
