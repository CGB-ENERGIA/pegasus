import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3
} from "three";
import { HASH_GLSL, SKY_GLSL, WINE, WINE_LIGHT, seeded, type Shared } from "./shared";

const CELL = 3.3;
const COLUMNS = 38;
const ROWS = 27;
const FRONT = 9;

/** Entorta a malha das ruas para não parecer papel quadriculado. */
function bend(x: number, z: number): [number, number] {
  return [
    x + 1.5 * Math.sin(z * 0.12 + 1) + 0.8 * Math.sin(z * 0.31 + x * 0.1),
    z + 1.3 * Math.sin(x * 0.1 + 2) + 0.7 * Math.sin(x * 0.26 + z * 0.09)
  ];
}

function buildRoads() {
  const position: number[] = [];
  const data: number[] = [];
  const index: number[] = [];
  let seed = 0;
  const ribbon = (points: Array<[number, number]>, width: number) => {
    seed += 1;
    let along = 0;
    const base = position.length / 3;
    points.forEach(([x, z], i) => {
      const [ax, az] = points[Math.max(0, i - 1)];
      const [bx, bz] = points[Math.min(points.length - 1, i + 1)];
      const length = Math.hypot(bx - ax, bz - az) || 1;
      const nx = (-(bz - az) / length) * width;
      const nz = ((bx - ax) / length) * width;
      if (i) along += Math.hypot(x - points[i - 1][0], z - points[i - 1][1]);
      position.push(x + nx, 0, z + nz, x - nx, 0, z - nz);
      data.push(along, 1, seed, width, along, -1, seed, width);
      if (i) index.push(base + i * 2 - 2, base + i * 2 - 1, base + i * 2, base + i * 2, base + i * 2 - 1, base + i * 2 + 1);
    });
  };
  const steps = 90;
  for (let c = 0; c <= COLUMNS; c += 1) {
    const x = (c - COLUMNS / 2) * CELL;
    ribbon(
      Array.from({ length: steps + 1 }, (_, i) => bend(x, FRONT - (i / steps) * ROWS * CELL)),
      c % 5 === 2 ? 0.34 : 0.17
    );
  }
  for (let r = 0; r <= ROWS; r += 1) {
    const z = FRONT - r * CELL;
    ribbon(
      Array.from({ length: steps + 1 }, (_, i) => bend((i / steps - 0.5) * COLUMNS * CELL, z)),
      r % 4 === 1 ? 0.34 : 0.17
    );
  }
  // Três avenidas que cortam a malha, para a cidade ter direção.
  for (const [x0, x1, wave] of [[-46, 30, 5], [34, -22, 7], [-8, 52, 4]]) {
    ribbon(
      Array.from({ length: steps + 1 }, (_, i) => {
        const t = i / steps;
        return [x0 + (x1 - x0) * t + Math.sin(t * 7) * wave, FRONT - t * ROWS * CELL] as [number, number];
      }),
      0.48
    );
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("aRoad", new Float32BufferAttribute(data, 4));
  geometry.setIndex(index);
  return geometry;
}

export function createCity(shared: Shared, buildings: number) {
  const group = new Group();
  group.position.y = -6.3;
  group.rotation.x = 0.3;
  const random = seeded(7);
  const reveal = { value: 0 };

  const sky = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      uniforms: { uResolution: shared.uResolution },
      vertexShader: "void main() { gl_Position = vec4(position.xy, 1.0, 1.0); }",
      fragmentShader: `${SKY_GLSL} void main() { gl_FragColor = vec4(skyColor(), 1.0); }`,
      depthTest: false,
      depthWrite: false
    })
  );
  sky.frustumCulled = false;
  sky.renderOrder = -10;

  const roads = new Mesh(
    buildRoads(),
    new ShaderMaterial({
      uniforms: { ...shared, uReveal: reveal, uWine: { value: WINE }, uHead: { value: WINE_LIGHT } },
      vertexShader: /* glsl */ `
        attribute vec4 aRoad;
        varying vec4 vRoad;
        varying float vDepth;
        varying float vFromCenter;
        void main() {
          vRoad = aRoad;
          vFromCenter = length(position.xz * vec2(0.8, 1.0));
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          vDepth = -view.z;
          gl_Position = projectionMatrix * view;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime, uReveal, uRush;
        uniform vec3 uWine, uHead;
        varying vec4 vRoad;
        varying float vDepth;
        varying float vFromCenter;
        ${HASH_GLSL}
        void main() {
          float major = step(0.3, vRoad.w);
          float core = exp(-vRoad.y * vRoad.y * 22.0);
          float halo = exp(-vRoad.y * vRoad.y * 4.0);
          vec3 color = vec3(0.10, 0.052, 0.062) * core * (0.32 + 0.5 * major);
          for (int i = 0; i < 3; i++) {
            float id = vRoad.z * 3.0 + float(i);
            float spacing = mix(30.0, 74.0, hash(id));
            float speed = mix(2.2, 6.0, hash(id + 9.0)) * (1.0 + 0.6 * major);
            float way = hash(id + 4.0) > 0.5 ? 1.0 : -1.0;
            float s = fract((vRoad.x * way - uTime * speed) / spacing + hash(id + 2.0));
            float tail = pow(s, 9.0 - 5.0 * uRush);
            float head = smoothstep(0.978, 0.996, s);
            color += uWine * tail * (core * 1.35 + halo * 0.12) * (0.6 + major);
            color += mix(uHead, vec3(1.0, 0.86, 0.84), 0.6) * head * (core * 3.2 + halo * 0.3);
          }
          float front = uReveal * 95.0;
          float lit = smoothstep(front, front - 16.0, vFromCenter);
          color += uHead * exp(-pow((vFromCenter - front) * 0.35, 2.0)) * core * 1.6 * (1.0 - uReveal);
          float fog = exp(-pow(max(vDepth - 14.0, 0.0) * 0.0195, 2.0));
          gl_FragColor = vec4(color * lit * fog, 1.0);
        }
      `,
      side: DoubleSide,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false
    })
  );
  roads.frustumCulled = false;

  const box = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const seeds = new Float32Array(buildings);
  const blocks = new InstancedMesh(
    box,
    new ShaderMaterial({
      uniforms: { ...shared, uReveal: reveal },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uReveal;
        varying vec3 vLocal, vNormal2, vSize;
        varying float vDepth, vSeed;
        void main() {
          vSeed = aSeed;
          vNormal2 = normal;
          vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vec4 place = instanceMatrix * vec4(position, 1.0);
          float far = length(place.xz);
          float rise = smoothstep(uReveal * 95.0 - 4.0, uReveal * 95.0 - 26.0, far);
          place.y *= rise;
          vLocal = position * vSize;
          vec4 view = modelViewMatrix * place;
          vDepth = -view.z;
          gl_Position = projectionMatrix * view;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vLocal, vNormal2, vSize;
        varying float vDepth, vSeed;
        ${SKY_GLSL}
        ${HASH_GLSL}
        void main() {
          float top = step(0.5, vNormal2.y);
          float along = abs(vNormal2.x) > 0.5 ? vLocal.z : vLocal.x;
          vec3 color = mix(vec3(0.0052, 0.0042, 0.0046), vec3(0.0125, 0.0092, 0.0102), top);
          vec2 cell = vec2(along * 7.0, vLocal.y * 6.0);
          vec2 inside = abs(fract(cell) - 0.5);
          float on = step(0.86, hash2(floor(cell) + vSeed * 91.0));
          float pane = step(inside.x, 0.26) * step(inside.y, 0.2) * on * (1.0 - top);
          color += vec3(0.34, 0.20, 0.17) * pane * (0.35 + hash(vSeed + 3.0));
          float edge = smoothstep(0.05, 0.0, vSize.y - vLocal.y) * (1.0 - top);
          color += vec3(0.11, 0.018, 0.036) * edge;
          float foot = exp(-vLocal.y * 2.6) * (1.0 - top);
          color += vec3(0.05, 0.007, 0.017) * foot;
          float fog = exp(-pow(max(vDepth - 14.0, 0.0) * 0.0195, 2.0));
          gl_FragColor = vec4(mix(skyColor(), color, fog), 1.0);
        }
      `
    }),
    buildings
  );
  const matrix = new Matrix4();
  for (let i = 0; i < buildings; i += 1) {
    const column = Math.floor(random() * COLUMNS) - COLUMNS / 2;
    const row = Math.floor(random() * ROWS);
    const [x, z] = bend(
      (column + 0.28 + random() * 0.44) * CELL,
      FRONT - (row + 0.28 + random() * 0.44) * CELL
    );
    const downtown = Math.exp(-((x - 10) ** 2 + (z + 38) ** 2) / 420);
    const height = 0.25 + random() ** 3 * 1.3 + downtown * random() * 4.6;
    matrix.makeRotationY(Math.sin(z * 0.12) * 0.2);
    matrix.scale(new Vector3(0.55 + random() * 0.75, height, 0.55 + random() * 0.75));
    matrix.setPosition(x, 0, z);
    blocks.setMatrixAt(i, matrix);
    seeds[i] = random();
  }
  box.setAttribute("aSeed", new InstancedBufferAttribute(seeds, 1));
  blocks.frustumCulled = false;
  group.add(blocks, roads);
  group.updateMatrixWorld(true);

  /** Um ponto qualquer das ruas próximas, no espaço do mundo. */
  const roadPoint = (rand: () => number) => {
    const alongRow = rand() > 0.5;
    const column = Math.round((rand() - 0.5) * 16);
    const row = 2 + Math.round(rand() * 9);
    const slide = rand();
    const [x, z] = bend((column + (alongRow ? slide : 0)) * CELL, FRONT - (row + (alongRow ? 0 : slide)) * CELL);
    return new Vector3(x, 0.05, z).applyMatrix4(group.matrixWorld);
  };

  return { group, sky, reveal, roadPoint };
}
