import {
  BufferGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  NoBlending,
  PlaneGeometry,
  ShaderMaterial,
  Color,
  Shape,
  Vector3
} from "three";
import { GATE_FACETS } from "./choreography";
import { IVORY, WINE_LIGHT, type Shared } from "./shared";

/** Quanto as facetas se afastam do centro com o losango todo aberto. */
const TRAVEL = 1.9;

function buildFacets() {
  const position: number[] = [];
  const normal: number[] = [];
  const tint: number[] = [];
  const facet: number[] = [];
  const away: number[] = [];
  GATE_FACETS.forEach(({ color, points }, index) => {
    const cx = points.reduce((sum, [x]) => sum + x, 0) / points.length;
    const cy = points.reduce((sum, [, y]) => sum + y, 0) / points.length;
    const inset = 0.945;
    const shape = new Shape();
    points.forEach(([x, y], i) => {
      const px = cx + (x - cx) * inset;
      const py = cy + (y - cy) * inset;
      if (i) shape.lineTo(px, py);
      else shape.moveTo(px, py);
    });
    const solid = new ExtrudeGeometry(shape, {
      depth: 0.34,
      bevelEnabled: true,
      bevelSize: 0.03,
      bevelThickness: 0.05,
      bevelSegments: 1
    });
    const rgb = new Color(color);
    const length = Math.hypot(cx, cy);
    const vertices = solid.getAttribute("position");
    position.push(...(vertices.array as Float32Array));
    normal.push(...(solid.getAttribute("normal").array as Float32Array));
    for (let i = 0; i < vertices.count; i += 1) {
      tint.push(rgb.r, rgb.g, rgb.b);
      facet.push(index);
      away.push(cx / length, cy / length);
    }
    solid.dispose();
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  geometry.setAttribute("aTint", new Float32BufferAttribute(tint, 3));
  geometry.setAttribute("aFacet", new Float32BufferAttribute(facet, 1));
  geometry.setAttribute("aAway", new Float32BufferAttribute(away, 2));
  return geometry;
}

export function createGate(shared: Shared) {
  const uniforms = {
    ...shared,
    uLit: { value: new Array<number>(GATE_FACETS.length).fill(0) },
    uPulse: { value: 0 },
    uAlarm: { value: 0 },
    uOpen: { value: 0 },
    uBuild: { value: 0 },
    uBusy: { value: 0 },
    uKey: { value: new Vector3() },
    uIvory: { value: IVORY },
    uWineLight: { value: WINE_LIGHT }
  };
  const facets = new Mesh(
    buildFacets(),
    new ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aTint;
        attribute vec2 aAway;
        attribute float aFacet;
        uniform float uLit[8];
        uniform float uTime, uOpen, uBuild, uPulse, uBusy;
        varying vec3 vTint, vNormal2, vWorld;
        varying float vLit, vShow, vRadius;
        void main() {
          int id = int(aFacet + 0.5);
          float chase = pow(max(0.0, cos(uTime * 5.0 - aFacet * 0.7854)), 6.0) * uBusy;
          vLit = uLit[id] + uPulse * 0.3 + chase * 0.6;
          float build = clamp(uBuild * 2.0 - aFacet / 8.0, 0.0, 1.0);
          build = 1.0 - pow(1.0 - build, 4.0);
          vShow = build;
          vec3 p = position;
          vRadius = abs(p.x) + abs(p.y);
          p.xy += aAway * (uOpen * ${TRAVEL.toFixed(1)} + (1.0 - build) * 2.4);
          p.z += (1.0 - build) * -5.0 + sin(uTime * 0.7 + aFacet * 1.7) * 0.035 + min(vLit, 1.4) * 0.16;
          vTint = aTint;
          vNormal2 = normalize(mat3(modelMatrix) * normal);
          vec4 world = modelMatrix * vec4(p, 1.0);
          vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uKey, uIvory, uWineLight;
        uniform float uAlarm;
        varying vec3 vTint, vNormal2, vWorld;
        varying float vLit, vShow, vRadius;
        void main() {
          vec3 view = normalize(cameraPosition - vWorld);
          vec3 key = normalize(uKey - vWorld);
          float facing = max(dot(vNormal2, key), 0.0);
          float rim = 1.0 - abs(vNormal2.z);
          vec3 color = vTint * (0.055 + 0.16 * facing);
          color += uWineLight * rim * (0.08 + 0.42 * vLit);
          color += uIvory * pow(max(dot(vNormal2, normalize(key + view)), 0.0), 40.0) * 0.035;
          // Acesa, a faceta brilha a partir da borda do vão.
          float inner = exp(-(vRadius - 1.0) * 0.9);
          color += (vTint * vec3(0.86, 0.8, 0.62) + uWineLight * 0.13 * inner) * vLit;
          color = mix(color, vec3(1.0, 0.045, 0.03) * (0.3 + rim), uAlarm);
          gl_FragColor = vec4(color * vShow, 1.0);
        }
      `
    })
  );
  facets.frustumCulled = false;

  // O vão. Ao abrir, grava transparência no canvas: o sistema atrás dele aparece.
  const portal = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        uniform float uOpen;
        varying vec2 vPlace;
        varying float vLimit;
        void main() {
          vLimit = 0.98 + uOpen * ${(TRAVEL * Math.SQRT2).toFixed(3)};
          vPlace = position.xy * vLimit;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(vPlace, -0.05, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpen;
        uniform vec3 uIvory, uWineLight;
        varying vec2 vPlace;
        varying float vLimit;
        void main() {
          float inside = vLimit - abs(vPlace.x) - abs(vPlace.y);
          if (inside < 0.0) discard;
          float flash = 1.0 - smoothstep(0.05, 0.75, uOpen);
          float line = exp(-inside * 26.0) * (1.0 - smoothstep(0.75, 1.0, uOpen));
          vec3 color = mix(uWineLight, uIvory, 0.45) * flash * 1.5 + uWineLight * line * 2.0;
          gl_FragColor = vec4(color, clamp(flash + line, 0.0, 1.0));
        }
      `,
      blending: NoBlending
    })
  );
  portal.frustumCulled = false;
  portal.renderOrder = -5;
  portal.visible = false;

  const group = new Group();
  group.add(facets, portal);
  return { group, portal, uniforms };
}
