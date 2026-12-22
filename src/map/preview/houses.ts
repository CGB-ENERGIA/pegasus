import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, MeshLambertMaterial, ShapeUtils, Vector2 } from "three";
import { houseShape, type Ring } from "./house-shape";
import type { Building } from "./open-tiles";
import type { Rgb } from "./satellite";

/** Um pedaço da cidade numa malha só: paredes, telhados, portas e janelas. */

const TILES = ["#a5644a", "#99583f", "#ad7156", "#8f5a47"].map((color) => new Color(color));
const WALLS = ["#e9e2d8", "#dfd3c3", "#e6dccf", "#d8c6b4", "#cfd6d4", "#ead9b8", "#dcc3b4"].map((color) => new Color(color));
const CONCRETE = new Color("#aaa39e");
const DOOR = new Color("#5a4234");
const WINDOW = new Color("#33434c");
/** O chão é inclinado e a casa não: a parede desce além dele. */
const FOOTING = 3;
const EAVES = 0.4;

export const houseMaterial = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });

/** Sorteio que dá sempre o mesmo resultado para a mesma casa. */
const chance = (x: number, y: number) => {
  const value = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return value - Math.floor(value);
};

/** A cor do telhado vem da foto; copa de árvore ou sombra em cima dele não serve. */
export function roofColor(photo: Rgb | null, luck: number): Color {
  const fallback = TILES[Math.floor(luck * TILES.length) % TILES.length];
  if (!photo) return fallback;
  const [r, g, b] = photo;
  const light = (r + g + b) / 3;
  if (g > r * 1.02 || light < 0.16) return fallback;
  // A luz da cena já aquece a cor: segura um pouco a saturação da foto.
  const lift = (value: number) => Math.min(0.94, Math.max(0.04, (light + (value - light) * 0.92) * 0.98));
  return new Color().setRGB(lift(r), lift(g), lift(b), "srgb");
}

export interface PlacedHouse {
  building: Building;
  /** Contorno em metros, a partir do canto do pedaço. */
  ring: Ring;
  ground: number;
  photo: Rgb | null;
}

type P3 = [number, number, number];

export function buildHouses(houses: readonly PlacedHouse[]): Mesh | null {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];

  const triangle = (a: P3, b: P3, c: P3, tints: [Color, Color, Color]) => {
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n: P3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const size = Math.hypot(...n) || 1;
    [a, b, c].forEach((point, index) => {
      positions.push(...point);
      normals.push(n[0] / size, n[1] / size, n[2] / size);
      colors.push(tints[index].r, tints[index].g, tints[index].b);
    });
  };
  /** Quatro cantos: os dois de baixo e os dois de cima. */
  const quad = (a: P3, b: P3, c: P3, d: P3, low: Color, high = low) => {
    triangle(a, b, c, [low, low, high]);
    triangle(a, c, d, [low, high, high]);
  };

  for (const { building, ring: given, ground, photo } of houses) {
    const clockwise = given.reduce((sum, [x, y], index) => {
      const [nx, ny] = given[(index + 1) % given.length];
      return sum + x * ny - nx * y;
    }, 0) < 0;
    const ring = clockwise ? [...given].reverse() : given;
    const shape = houseShape(ring, building.height);
    if (shape.area < 9) continue;
    const luck = chance(shape.x, shape.y);
    const roof = roofColor(photo, luck);
    const wall = WALLS[Math.floor(chance(shape.y, shape.x) * WALLS.length) % WALLS.length];
    // Mais escura junto ao chão: assenta a casa no terreno.
    const foot = wall.clone().multiplyScalar(0.72);
    const top = ground + shape.wall;

    if (!shape.gable) {
      ring.forEach(([x, y], index) => {
        const [nx, ny] = ring[(index + 1) % ring.length];
        quad([x, y, ground - FOOTING], [nx, ny, ground - FOOTING], [nx, ny, top], [x, y, top], foot, wall);
      });
      const flat = photo ? roof : CONCRETE;
      const contour = ring.map(([x, y]) => new Vector2(x, y));
      for (const [a, b, c] of ShapeUtils.triangulateShape(contour, [])) {
        const at = (index: number): P3 => [ring[index][0], ring[index][1], top];
        triangle(at(a), at(b), at(c), [flat, flat, flat]);
      }
      continue;
    }

    const [cos, sin] = [Math.cos(shape.angle), Math.sin(shape.angle)];
    /** u ao longo da casa, v atravessado. */
    const at = (u: number, v: number, z: number): P3 => [shape.x + u * cos - v * sin, shape.y + u * sin + v * cos, z];
    const [l, w] = [shape.length / 2, shape.width / 2];
    const slope = shape.area > 320 ? 0.18 : 0.42;
    const ridge = top + Math.min(3.2, w * slope);
    const low = ground - FOOTING;
    quad(at(-l, -w, low), at(l, -w, low), at(l, -w, top), at(-l, -w, top), foot, wall);
    quad(at(l, w, low), at(-l, w, low), at(-l, w, top), at(l, w, top), foot, wall);
    for (const side of [-1, 1]) {
      quad(at(side * l, -w, low), at(side * l, w, low), at(side * l, w, top), at(side * l, -w, top), foot, wall);
      triangle(at(side * l, -w, top), at(side * l, w, top), at(side * l, 0, ridge), [wall, wall, wall]);
    }
    const drop = top - (EAVES * (ridge - top)) / w;
    const shaded = roof.clone().multiplyScalar(0.86);
    quad(at(-l - EAVES, -w - EAVES, drop), at(l + EAVES, -w - EAVES, drop), at(l + EAVES, 0, ridge), at(-l - EAVES, 0, ridge), shaded, roof);
    quad(at(l + EAVES, w + EAVES, drop), at(-l - EAVES, w + EAVES, drop), at(-l - EAVES, 0, ridge), at(l + EAVES, 0, ridge), shaded, roof);

    if (shape.area > 320 || shape.length < 5) continue;
    for (const side of [-1, 1]) {
      const face = side * (w + 0.07);
      const panel = (u: number, half: number, from: number, to: number, color: Color) =>
        quad(at(u - half, face, ground + from), at(u + half, face, ground + from), at(u + half, face, ground + to), at(u - half, face, ground + to), color);
      const shift = (luck - 0.5) * l * 0.5;
      panel(shift, 0.45, -0.4, 2.05, DOOR);
      for (const u of [shift - l * 0.5, shift + l * 0.5]) if (Math.abs(u) + 0.6 < l) panel(u, 0.55, 1, 2, WINDOW);
    }
  }
  if (!positions.length) return null;
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
  return new Mesh(geometry, houseMaterial);
}
