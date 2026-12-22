import {
  AdditiveBlending,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  Points,
  ShaderMaterial,
  ShapeUtils,
  Vector2,
  Vector3
} from "three";
import { PEGASUS_FACETS, PEGASUS_SIZE, PEGASUS_VERTICES } from "./pegasus-mesh";
import { IVORY, WINE, WINE_DEEP, WINE_LIGHT, seeded, type Shared } from "./shared";

/** Altura do Pegasus em unidades da cena, antes da escala do layout. */
export const PEGASUS_UNITS = { width: PEGASUS_SIZE.width / 100, height: PEGASUS_SIZE.height / 100 };

const local = (corner: number, side: 1 | -1, mirrored: boolean) => {
  const [x, y, middle, thickness] = PEGASUS_VERTICES[corner];
  const depth = middle + side * thickness;
  return new Vector3(
    (x - PEGASUS_SIZE.width / 2 + (mirrored ? 34 : 0)) / 100,
    (PEGASUS_SIZE.height / 2 - y + (mirrored ? 10 : 0)) / 100,
    (mirrored ? -depth : depth) / 100
  );
};

function facetNormal(points: Vector3[]) {
  const normal = new Vector3();
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    normal.x += (a.y - b.y) * (a.z + b.z);
    normal.y += (a.z - b.z) * (a.x + b.x);
    normal.z += (a.x - b.x) * (a.y + b.y);
  });
  return normal.normalize();
}

/** Movimento comum às facetas e às fagulhas: voo da rua até o lugar na peça. */
const FLIGHT_GLSL = /* glsl */ `
  uniform float uBirth;
  float bornAt(float order) { return clamp(uBirth * 1.75 - order * 0.75, 0.0, 1.0); }
  vec3 flightPath(vec3 from, vec3 to, vec3 rand, float t) {
    vec3 bow = mix(from, to, 0.35) + vec3((rand.x - 0.5) * 7.0, 1.6 + rand.y * 3.2, 1.0 + rand.z * 3.5);
    return mix(mix(from, bow, t), mix(bow, to, t), t);
  }
`;

const FLAP_GLSL = /* glsl */ `
  uniform float uTime, uFlap, uLift;
  vec3 turn(vec3 v, vec3 axis, float angle) {
    float c = cos(angle), s = sin(angle);
    return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
  }
  const vec3 HINGE = vec3(0.55, 0.32, 0.2);
  const vec3 SPINE = vec3(0.966, 0.259, 0.0);
  vec3 flap(vec3 p, float wing) {
    if (wing == 0.0) return p;
    vec3 origin = vec3(HINGE.xy, HINGE.z * wing);
    vec3 arm = p - origin;
    float reach = length(arm - SPINE * dot(arm, SPINE));
    float beat = uLift + uFlap * sin(uTime * 1.75 - reach * 0.42);
    return origin + turn(arm, SPINE, -wing * beat * smoothstep(0.0, 1.3, reach));
  }
`;

export function createPegasus(shared: Shared, sparkCount: number, roadPoint: (rand: () => number) => Vector3) {
  const random = seeded(31);
  const attributes = { position: [], aCenter: [], aFacet: [], aRand: [], aStart: [], aTone: [], aWing: [] } as Record<
    string,
    number[]
  >;
  const addFacet = (facet: (typeof PEGASUS_FACETS)[number], side: 1 | -1, mirrored: boolean) => {
    const points = facet.corners.map((corner) => local(corner, side, mirrored));
    const normal = facetNormal(points);
    const center = points.reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(points.length);
    const triangles = ShapeUtils.triangulateShape(points.map((p) => new Vector2(p.x, p.y)), []);
    // As peças chegam da pata para a cabeça, com alguma desordem.
    const order = Math.min(1, Math.max(0, (center.x + 4.1) / 8.2) * 0.75 + random() * 0.25);
    const rand = [order, random(), random(), random()];
    const start = roadPoint(random).toArray();
    const wing = facet.part === "wing" ? (mirrored ? -1 : 1) : 0;
    for (const corner of triangles.flat()) {
      attributes.position.push(...points[corner].toArray());
      attributes.aCenter.push(...center.toArray());
      attributes.aFacet.push(...normal.toArray());
      attributes.aRand.push(...rand);
      attributes.aStart.push(...start);
      attributes.aTone.push(facet.tones[corner] / 255);
      attributes.aWing.push(wing);
    }
    return center;
  };
  const centers: Vector3[] = [];
  for (const facet of PEGASUS_FACETS) {
    centers.push(addFacet(facet, 1, false));
    addFacet(facet, -1, false);
    if (facet.part === "wing") {
      addFacet(facet, 1, true);
      addFacet(facet, -1, true);
    }
  }

  const sizes: Record<string, number> = { aRand: 4, aTone: 1, aWing: 1 };
  const geometry = new BufferGeometry();
  for (const [name, values] of Object.entries(attributes))
    geometry.setAttribute(name, new Float32BufferAttribute(values, sizes[name] ?? 3));

  const uniforms = {
    ...shared,
    uBirth: { value: 0 },
    uFlap: { value: 0.13 },
    uLift: { value: 0 },
    uShatter: { value: 0 },
    uHover: { value: 0 },
    uPointer: { value: new Vector3() },
    uKey: { value: new Vector3() },
    uGate: { value: new Vector3() },
    uGateGlow: { value: 0 },
    uSweep: { value: -9 },
    uIvory: { value: IVORY },
    uWine: { value: WINE },
    uWineLight: { value: WINE_LIGHT },
    uWineDeep: { value: WINE_DEEP }
  };

  const mesh = new Mesh(
    geometry,
    new ShaderMaterial({
      uniforms,
      side: DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec3 aCenter, aFacet, aStart;
        attribute vec4 aRand;
        attribute float aTone, aWing;
        uniform float uShatter, uHover;
        uniform vec3 uPointer;
        varying vec3 vNormal2, vWorld, vLocal;
        varying float vTone, vBorn, vNear, vWing;
        ${FLIGHT_GLSL}
        ${FLAP_GLSL}
        void main() {
          float born = bornAt(aRand.x);
          float t = 1.0 - pow(1.0 - born, 3.0);
          vec3 center = flap(aCenter, aWing);
          vec3 arm = flap(position, aWing) - center;
          vec3 normal2 = normalize(flap(aCenter + aFacet * 0.02, aWing) - center);

          vec3 axis = normalize(aRand.yzw - 0.5 + vec3(0.001));
          float spin = (1.0 - t) * (5.0 + 7.0 * aRand.y) + uShatter * (aRand.z - 0.5) * 3.6;
          arm = turn(arm, axis, spin) * mix(0.22, 1.0, smoothstep(0.35, 1.0, t));
          normal2 = turn(normal2, axis, spin);

          vec2 away = center.xy - uPointer.xy;
          vNear = exp(-dot(away, away) * 1.5) * uHover;
          center += normal2 * vNear * 0.2;
          vec3 outward = normalize(vec3(center.xy, center.z * 2.0) + (aRand.yzw - 0.5) * 2.0);
          center += outward * uShatter * (0.45 + aRand.w * 1.1);

          vec3 home = (modelMatrix * vec4(center, 1.0)).xyz;
          vec3 world = (modelMatrix * vec4(center + arm, 1.0)).xyz;
          world += flightPath(aStart, home, aRand.yzw, t) - home;

          vNormal2 = mat3(modelMatrix) * normal2;
          vWorld = world;
          vLocal = position;
          vTone = aTone;
          vBorn = t;
          vWing = aWing;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uKey, uGate, uIvory, uWine, uWineLight, uWineDeep;
        uniform float uGateGlow, uSweep, uShatter;
        varying vec3 vNormal2, vWorld, vLocal;
        varying float vTone, vBorn, vNear, vWing;
        void main() {
          vec3 view = normalize(cameraPosition - vWorld);
          vec3 normal = normalize(vNormal2);
          if (dot(normal, view) < 0.0) normal = -normal;
          vec3 key = normalize(uKey - vWorld);
          vec3 gate = normalize(uGate - vWorld);
          float tone = pow(vTone, 3.2);

          float facing = max(dot(normal, key), 0.0);
          vec3 color = uIvory * tone * (0.05 + 0.98 * facing * facing);
          color += uWine * max(dot(normal, gate) * 0.7 + 0.3, 0.0) * (0.05 + uGateGlow * 0.75) * (0.35 + tone);
          color += uWineDeep * max(-normal.y, 0.0) * 0.55;
          color += uIvory * pow(max(dot(normal, normalize(key + view)), 0.0), 70.0) * 0.35;
          color += uWineLight * pow(1.0 - max(dot(normal, view), 0.0), 3.5) * 0.30;

          float band = vLocal.x * 0.85 + vLocal.y * 0.5 - uSweep;
          color += uIvory * (0.25 + tone) * exp(-band * band * 7.0) * 0.55;
          color += uWineLight * vNear * 0.28;
          color *= vWing < 0.0 ? 0.3 : 1.0;

          // Em voo a peça é brasa; ao encaixar esfria até virar a faceta branca.
          float ember = 1.0 - smoothstep(0.55, 1.0, vBorn);
          color = mix(color, mix(uWineLight, uIvory, 0.12) * 1.5, ember);
          color += uWineLight * uShatter * 0.35;
          gl_FragColor = vec4(color, 1.0);
        }
      `
    })
  );
  mesh.frustumCulled = false;

  const spark = { position: [] as number[], start: [] as number[], rand: [] as number[] };
  for (let i = 0; i < sparkCount; i += 1) {
    const center = centers[Math.floor(random() * centers.length)];
    spark.position.push(
      center.x + (random() - 0.5) * 0.9,
      center.y + (random() - 0.5) * 0.9,
      center.z + (random() - 0.5) * 0.5
    );
    spark.start.push(...roadPoint(random).toArray());
    spark.rand.push(random(), random(), random(), random());
  }
  const sparkGeometry = new BufferGeometry();
  sparkGeometry.setAttribute("position", new Float32BufferAttribute(spark.position, 3));
  sparkGeometry.setAttribute("aStart", new Float32BufferAttribute(spark.start, 3));
  sparkGeometry.setAttribute("aRand", new Float32BufferAttribute(spark.rand, 4));
  const sparks = new Points(
    sparkGeometry,
    new ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aStart;
        attribute vec4 aRand;
        uniform vec2 uResolution;
        uniform float uTime, uRush, uShatter;
        varying float vGlow, vHeat;
        ${FLIGHT_GLSL}
        void main() {
          float t = bornAt(aRand.x);
          float eased = 1.0 - pow(1.0 - t, 2.2);
          vec3 home = (modelMatrix * vec4(position, 1.0)).xyz;
          vec3 world = flightPath(aStart, home, aRand.yzw, eased);
          float flying = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.86, 1.0, t));
          vHeat = aRand.y;
          // Um quinto fica no ar como poeira iluminada pela cidade.
          float dust = step(0.8, aRand.w);
          float rise = fract(aRand.z + uTime * (0.012 + aRand.y * 0.02));
          vec3 drift = vec3((aRand.x - 0.5) * 24.0 + sin(uTime * 0.2 + aRand.z * 40.0) * 0.6, -6.0 + rise * 13.0, (aRand.y - 0.6) * 16.0);
          world = mix(world, drift, dust);
          float air = sin(rise * 3.1416) * 0.5 * smoothstep(0.5, 1.0, uBirth) * (1.0 - uRush);
          vGlow = mix(flying, air, dust);
          vec4 view = viewMatrix * vec4(world, 1.0);
          gl_Position = projectionMatrix * view;
          gl_PointSize = uResolution.y * (0.030 + 0.05 * aRand.z) * mix(1.0, 0.75, dust) / max(-view.z, 1.0) * 2.0;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uWineLight, uIvory;
        varying float vGlow, vHeat;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float disc = pow(max(1.0 - d, 0.0), 2.4);
          gl_FragColor = vec4(mix(uWineLight, uIvory, vHeat * 0.7) * disc * vGlow * 1.5, disc * vGlow);
        }
      `,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false
    })
  );
  sparks.frustumCulled = false;

  const group = new Group();
  group.add(mesh, sparks);
  return { group, uniforms };
}
