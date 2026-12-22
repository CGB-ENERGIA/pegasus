import {
  AdditiveBlending,
  BufferGeometry,
  Float32BufferAttribute,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoBlending,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type WebGLRenderer
} from "three";

const VERTEX = "varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const LEVELS = 5;

/**
 * Brilho e acabamento da cena. Feito aqui, e não com o composer do Three.js, porque o canal alfa
 * precisa chegar intacto ao canvas: é por ele que o sistema aparece dentro do losango.
 */
export function createGlow(renderer: WebGLRenderer, samples: number) {
  const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples });
  const mips = Array.from(
    { length: LEVELS },
    () => new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter })
  );
  const pass = (fragmentShader: string, uniforms: Record<string, { value: unknown }>, additive = false) =>
    new ShaderMaterial({
      uniforms,
      vertexShader: VERTEX,
      fragmentShader,
      blending: additive ? AdditiveBlending : NoBlending,
      transparent: additive,
      depthTest: false,
      depthWrite: false
    });
  const source = { value: target.texture };
  const texel = { value: new Vector2() };
  const down = pass(
    /* glsl */ `
      uniform sampler2D uSource; uniform vec2 uTexel; uniform float uThreshold; varying vec2 vUv;
      vec3 pick(vec2 o) { vec4 s = texture2D(uSource, vUv + o * uTexel); return min(s.rgb, vec3(6.0)); }
      void main() {
        vec3 c = pick(vec2(0.0)) * 0.25;
        c += (pick(vec2(-1.0)) + pick(vec2(1.0)) + pick(vec2(-1.0, 1.0)) + pick(vec2(1.0, -1.0))) * 0.125;
        c += (pick(vec2(-2.0, 0.0)) + pick(vec2(2.0, 0.0)) + pick(vec2(0.0, -2.0)) + pick(vec2(0.0, 2.0))) * 0.0625;
        float peak = max(c.r, max(c.g, c.b));
        c *= uThreshold > 0.0 ? smoothstep(uThreshold * 0.5, uThreshold * 1.6, peak) : 1.0;
        gl_FragColor = vec4(c, 1.0);
      }
    `,
    { uSource: source, uTexel: texel, uThreshold: { value: 0 } }
  );
  const up = pass(
    /* glsl */ `
      uniform sampler2D uSource; uniform vec2 uTexel; varying vec2 vUv;
      void main() {
        vec3 c = texture2D(uSource, vUv).rgb * 0.25;
        for (int x = -1; x <= 1; x += 2) for (int y = -1; y <= 1; y += 2)
          c += texture2D(uSource, vUv + vec2(x, y) * uTexel).rgb * 0.1875;
        gl_FragColor = vec4(c * 0.85, 1.0);
      }
    `,
    { uSource: source, uTexel: texel },
    true
  );
  const finish = pass(
    /* glsl */ `
      uniform sampler2D uScene, uBloom; uniform float uRush, uTime; uniform vec2 uCenter; varying vec2 vUv;
      float noise(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
      void main() {
        vec4 base = texture2D(uScene, vUv);
        if (uRush > 0.01) {
          // Na arrancada as bordas esticam para fora do centro do losango.
          vec2 pull = (vUv - uCenter) * 0.11 * uRush;
          vec4 sum = base;
          for (int i = 1; i < 8; i++) sum += texture2D(uScene, vUv - pull * float(i) / 7.0);
          base = sum / 8.0;
        }
        vec3 bloom = texture2D(uBloom, vUv).rgb;
        vec3 color = base.rgb + bloom * 0.34;
        vec2 edge = (vUv - 0.5) * vec2(1.0, 0.9);
        color *= mix(1.0 - dot(edge, edge) * 1.05, 1.0, uRush);
        // Curva filmica: segura as luzes fortes sem lavar o vinho.
        color = (color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14);
        color = pow(clamp(color, 0.0, 1.0), vec3(1.0 / 2.2));
        color += (noise(gl_FragCoord.xy) - 0.5) / 160.0;
        float alpha = clamp(max(base.a, max(color.r, max(color.g, color.b))), 0.0, 1.0);
        gl_FragColor = vec4(max(color, 0.0) , alpha);
      }
    `,
    {
      uScene: { value: target.texture },
      uBloom: { value: mips[0].texture },
      uRush: { value: 0 },
      uTime: { value: 0 },
      uCenter: { value: new Vector2(0.5, 0.5) }
    }
  );

  const triangle = new BufferGeometry();
  triangle.setAttribute("position", new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const quad = new Mesh(triangle, down);
  quad.frustumCulled = false;
  const stage = new Scene().add(quad);
  const flat = new OrthographicCamera();
  const draw = (material: ShaderMaterial, to: WebGLRenderTarget | null, clear: boolean) => {
    quad.material = material;
    renderer.autoClear = clear;
    renderer.setRenderTarget(to);
    renderer.render(stage, flat);
  };

  return {
    finish: finish.uniforms as { uRush: { value: number }; uTime: { value: number }; uCenter: { value: Vector2 } },
    resize(width: number, height: number) {
      target.setSize(width, height);
      mips.forEach((mip, i) => mip.setSize(Math.max(2, width >> (i + 1)), Math.max(2, height >> (i + 1))));
    },
    render(scene: Scene, camera: Camera) {
      renderer.autoClear = true;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      let from = target;
      mips.forEach((mip, i) => {
        source.value = from.texture;
        texel.value.set(1 / from.width, 1 / from.height);
        down.uniforms.uThreshold.value = i === 0 ? 0.62 : 0;
        draw(down, mip, true);
        from = mip;
      });
      for (let i = LEVELS - 1; i > 0; i -= 1) {
        source.value = mips[i].texture;
        texel.value.set(1 / mips[i].width, 1 / mips[i].height);
        draw(up, mips[i - 1], false);
      }
      draw(finish, null, true);
    },
    dispose() {
      [target, ...mips].forEach((item) => item.dispose());
      [down, up, finish].forEach((item) => item.dispose());
      triangle.dispose();
    }
  };
}
