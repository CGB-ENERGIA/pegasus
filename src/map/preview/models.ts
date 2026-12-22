import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshLambertMaterial,
  type Material
} from "three";
import type { VehicleShape } from "../vehicle-shape";

/** Os veículos em volume, em metros: frente para +y, altura em +z. Facetados, como a marca. */

/** Comprimento de cada um, para dar o tamanho certo na tela. */
export const MODEL_LENGTH: Record<VehicleShape, number> = {
  moto: 2.2,
  leve: 4.1,
  picape: 5.3,
  caminhao: 8.6,
  munck: 8.6,
  sky: 7.4,
  oficina: 5.6
};

const shared = new Map<string, MeshLambertMaterial>();
const paint = (color: string) => {
  let material = shared.get(color);
  if (!material) {
    material = new MeshLambertMaterial({ color: new Color(color), flatShading: true });
    shared.set(color, material);
  }
  return material;
};
const GLASS = "#2b3a42";
const TYRE = "#171414";
const PALE = "#f3f0f0";
const STEEL = "#b9b2b4";
const DECK = "#453c3f";

/** Tronco de pirâmide pela base: `top` encolhe e desloca o teto. É a peça de quase tudo aqui. */
function block(
  group: Group,
  material: Material,
  [width, length, height]: [number, number, number],
  [x, y, z]: [number, number, number],
  top: { width?: number; length?: number; shift?: number } = {}
) {
  const [w, l] = [width / 2, length / 2];
  const [tw, tl] = [(top.width ?? width) / 2, (top.length ?? length) / 2];
  const s = top.shift ?? 0;
  const p = [
    [-w, -l, 0], [w, -l, 0], [w, l, 0], [-w, l, 0],
    [-tw, s - tl, height], [tw, s - tl, height], [tw, s + tl, height], [-tw, s + tl, height]
  ];
  const faces = [[4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
  const vertices = faces.flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flatMap((index) => p[index]));
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(vertices), 3));
  geometry.computeVertexNormals();
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}

function wheels(group: Group, half: number, rows: number[], radius = 0.36, width = 0.26) {
  const geometry = new CylinderGeometry(radius, radius, width, 12);
  geometry.rotateZ(Math.PI / 2);
  for (const y of rows)
    for (const side of half ? [-1, 1] : [0]) {
      const wheel = new Mesh(geometry, paint(TYRE));
      wheel.position.set(side * half, y, radius);
      group.add(wheel);
    }
}

function lamps(group: Group, half: number, front: number, back: number, height: number) {
  for (const side of [-1, 1]) {
    block(group, paint("#fff3c4"), [0.34, 0.08, 0.16], [side * half, front, height]);
    block(group, paint("#d3203a"), [0.3, 0.08, 0.16], [side * half, back, height]);
  }
}

/** Cabine de caminhão com o vidro inclinado. */
function cab(group: Group, body: Material, y: number) {
  block(group, body, [2.3, 1.9, 1.15], [0, y, 0.55]);
  block(group, paint(GLASS), [2.24, 1.84, 0.8], [0, y, 1.7], { width: 2.05, length: 1.5, shift: -0.12 });
  block(group, body, [2.08, 1.54, 0.12], [0, y - 0.12, 2.5]);
  for (const side of [-1, 1]) {
    block(group, paint(TYRE), [0.12, 0.2, 0.5], [side * 1.32, y + 0.7, 1.6]);
    block(group, paint("#fff3c4"), [0.36, 0.08, 0.2], [side * 0.78, y + 0.98, 0.75]);
  }
  block(group, paint(TYRE), [2.2, 0.1, 0.28], [0, y + 0.98, 0.42]);
}

const BUILD: Record<VehicleShape, (group: Group, body: Material) => void> = {
  moto(group, body) {
    wheels(group, 0, [-0.7, 0.7], 0.32, 0.14);
    block(group, body, [0.34, 1.15, 0.32], [0, 0.02, 0.5], { width: 0.24, length: 0.85 });
    block(group, paint(STEEL), [0.78, 0.08, 0.08], [0, 0.52, 1.02]);
    block(group, body, [0.5, 0.34, 0.62], [0, -0.16, 0.84], { width: 0.42, length: 0.26, shift: 0.08 });
    block(group, paint(PALE), [0.28, 0.32, 0.3], [0, -0.04, 1.46], { width: 0.2, length: 0.22 });
  },
  leve(group, body) {
    wheels(group, 0.76, [-1.25, 1.28], 0.32);
    block(group, body, [1.72, 4.1, 0.6], [0, 0, 0.28], { width: 1.62, length: 3.95 });
    block(group, paint(GLASS), [1.56, 2.5, 0.52], [0, -0.3, 0.88], { width: 1.24, length: 1.45, shift: -0.1 });
    block(group, body, [1.26, 1.48, 0.07], [0, -0.4, 1.4]);
    lamps(group, 0.6, 2.0, -2.0, 0.56);
  },
  picape(group, body) {
    wheels(group, 0.86, [-1.6, 1.62], 0.4);
    block(group, body, [1.9, 5.3, 0.62], [0, 0, 0.42], { width: 1.82, length: 5.15 });
    block(group, paint(GLASS), [1.74, 2.15, 0.62], [0, 0.42, 1.04], { width: 1.44, length: 1.4, shift: -0.12 });
    block(group, body, [1.46, 1.43, 0.08], [0, 0.3, 1.66]);
    // Caçamba: fundo escuro e laterais.
    block(group, paint(DECK), [1.5, 1.72, 0.03], [0, -1.66, 1.04]);
    for (const side of [-1, 1]) block(group, body, [0.12, 1.95, 0.32], [side * 0.83, -1.62, 1.04]);
    block(group, body, [1.78, 0.12, 0.32], [0, -2.54, 1.04]);
    lamps(group, 0.66, 2.6, -2.62, 0.76);
  },
  caminhao(group, body) {
    wheels(group, 1.02, [-2.9, -1.8, 3], 0.48, 0.34);
    cab(group, body, 3.2);
    block(group, paint(DECK), [1.2, 6.2, 0.22], [0, -1.1, 0.7]);
    block(group, body, [2.42, 6.2, 2.25], [0, -1.15, 0.92]);
    for (const y of [-3.4, -1.9, -0.4, 1.1]) block(group, paint(DECK), [2.46, 0.07, 2.27], [0, y, 0.92]);
  },
  munck(group, body) {
    wheels(group, 1.02, [-2.9, -1.8, 3], 0.48, 0.34);
    cab(group, body, 3.2);
    block(group, paint(DECK), [1, 6.6, 0.3], [0, -0.9, 0.54]);
    block(group, paint(DECK), [2.3, 5.1, 0.24], [0, -1.7, 0.84]);
    for (const side of [-1, 1]) block(group, body, [0.1, 5.1, 0.5], [side * 1.16, -1.7, 0.9]);
    block(group, body, [2.4, 0.1, 0.5], [0, -4.2, 0.9]);
    // Guindaste: pés, torre e lança dobrada sobre a carga.
    block(group, paint(STEEL), [2.7, 0.5, 0.36], [0, 1.45, 0.62]);
    block(group, paint(PALE), [0.62, 0.62, 1.9], [0, 1.45, 0.98], { width: 0.46, length: 0.46 });
    const arm = block(group, paint(PALE), [0.4, 4.6, 0.4], [0, -0.7, 2.66], { width: 0.3, length: 4.4 });
    arm.rotation.x = 0.16;
    const jib = block(group, paint(STEEL), [0.26, 3.2, 0.26], [0, -1.2, 2.15]);
    jib.rotation.x = -0.12;
  },
  sky(group, body) {
    wheels(group, 1, [-2, 2.4], 0.46, 0.32);
    cab(group, body, 2.7);
    block(group, body, [2.25, 5, 0.75], [0, -1, 0.62]);
    for (const side of [-1, 1]) block(group, paint(DECK), [0.5, 4.2, 0.06], [side * 0.82, -1, 1.37]);
    block(group, paint(STEEL), [0.9, 0.9, 0.75], [0, 0.8, 1.37], { width: 0.7, length: 0.7 });
    const arm = block(group, paint(PALE), [0.42, 5.6, 0.42], [0, -1.6, 2.2], { width: 0.34, length: 5.4 });
    arm.rotation.x = -0.09;
    // Cesto, aberto em cima.
    block(group, paint(PALE), [1, 0.9, 1], [0, -4.3, 2.1], { width: 1.1, length: 1 });
    block(group, paint(DECK), [0.92, 0.82, 0.02], [0, -4.3, 3.09]);
  },
  oficina(group, body) {
    wheels(group, 0.92, [-1.75, 1.75], 0.38);
    block(group, body, [2, 5.6, 1], [0, 0, 0.4]);
    block(group, paint(GLASS), [1.96, 1.5, 0.75], [0, 1.75, 1.4], { width: 1.7, length: 0.7, shift: -0.4 });
    block(group, body, [1.98, 4.3, 0.95], [0, -0.62, 1.4], { width: 1.8, length: 4.2 });
    for (const x of [-0.42, 0.42]) block(group, paint(PALE), [0.09, 3.4, 0.09], [x, -0.7, 2.5]);
    for (const y of [-2.2, -1.5, -0.8, -0.1, 0.6]) block(group, paint(PALE), [0.84, 0.09, 0.09], [0, y, 2.5]);
    lamps(group, 0.72, 2.81, -2.81, 0.7);
  }
};

export function buildVehicle(shape: VehicleShape, color: string) {
  const group = new Group();
  BUILD[shape](group, paint(color));
  return group;
}
