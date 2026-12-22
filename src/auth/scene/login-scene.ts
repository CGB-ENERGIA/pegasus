import {
  Euler,
  Mesh,
  PerspectiveCamera,
  Plane,
  Points,
  Quaternion,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Material
} from "three";
import {
  GATE_FACETS,
  GATE_UNITS_HIGH,
  LAUNCH_SECONDS,
  adaptResolution,
  clamp01,
  easeInOut,
  easeOut,
  introDuration,
  launchPose,
  litFacets,
  pickQuality,
  placeOnPlane,
  span,
  startResolution
} from "./choreography";
import { createCity } from "./city";
import { createGate } from "./gate";
import { createGlow } from "./glow";
import { PEGASUS_UNITS, createPegasus } from "./pegasus";
import { createShared } from "./shared";

const FOV = 30;
const DISTANCE = 24;
/** O Pegasus voa um pouco à frente do losango. */
const HERO_DEPTH = 2;
const REST_TURN = -0.3;
const MAX_PIXELS = 1_900_000;
/** Resolução de partida; sobe sozinha se a máquina tiver folga. */
const START_PIXELS = 1_150_000;
/** Depois deste tempo sem ninguém mexer, a cena passa a gastar menos. */
const IDLE_SECONDS = 60;

export interface LoginScene {
  setCharacters(count: number): void;
  setBusy(busy: boolean): void;
  fail(): void;
  /** Senha aceita: alivia a GPU, que passa a desenhar também o mapa atrás. */
  prepare(): void;
  /** Leva a câmera para dentro do sistema; resolve quando ele está em tela cheia. */
  launch(): Promise<void>;
  skip(): void;
  dispose(): void;
}

export interface LoginSceneOptions {
  canvas: HTMLCanvasElement;
  /** Onde o Pegasus fica na página. */
  hero: HTMLElement;
  /** Onde o losango fica na página. */
  gate: HTMLElement;
  intro: "full" | "short";
}

export function createLoginScene(options: LoginSceneOptions): LoginScene {
  const quality = pickQuality({ width: window.innerWidth, cores: navigator.hardwareConcurrency || 4 });
  const renderer = new WebGLRenderer({
    canvas: options.canvas,
    alpha: true,
    antialias: false,
    powerPreference: "high-performance",
    failIfMajorPerformanceCaveat: true
  });
  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.05, 160);
  const shared = createShared();
  const glow = createGlow(renderer, quality.samples);
  const city = createCity(shared, quality.buildings);
  const pegasus = createPegasus(shared, quality.sparks, city.roadPoint);
  const gate = createGate(shared);
  scene.add(city.sky, city.group, gate.group, pegasus.group);

  const introSeconds = introDuration(options.intro);
  const heroRest = new Vector3();
  const gateRest = new Vector3();
  let heroScale = 1;
  let resolution = startResolution(1, 1);

  const layout = () => {
    const width = options.canvas.clientWidth;
    const height = options.canvas.clientHeight;
    if (!width || !height) return;
    renderer.setPixelRatio(resolution.ratio);
    renderer.setSize(width, height, false);
    const pixels = renderer.getDrawingBufferSize(new Vector2());
    shared.uResolution.value.copy(pixels);
    glow.resize(pixels.x, pixels.y);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const frame = options.canvas.getBoundingClientRect();
    const place = (element: HTMLElement, distance: number) => {
      const rect = element.getBoundingClientRect();
      return placeOnPlane(
        { left: rect.left - frame.left, top: rect.top - frame.top, width: rect.width, height: rect.height },
        { distance, fov: FOV, width, height }
      );
    };
    const gateBox = place(options.gate, DISTANCE);
    gateRest.set(gateBox.x, gateBox.y, 0);
    gate.group.position.copy(gateRest);
    gate.group.scale.setScalar(gateBox.height / GATE_UNITS_HIGH);
    const heroBox = place(options.hero, DISTANCE - HERO_DEPTH);
    heroRest.set(heroBox.x, heroBox.y, HERO_DEPTH);
    heroScale = Math.min(heroBox.width / PEGASUS_UNITS.width, heroBox.height / PEGASUS_UNITS.height);
  };
  const firstResolution = () => {
    const wanted = Math.min(window.devicePixelRatio || 1, quality.maxPixelRatio);
    const pixels = options.canvas.clientWidth * options.canvas.clientHeight || 1;
    return startResolution(Math.sqrt(START_PIXELS / pixels), Math.min(wanted, Math.sqrt(MAX_PIXELS / pixels)));
  };
  resolution = firstResolution();
  layout();
  const observer = new ResizeObserver(layout);
  observer.observe(options.canvas);
  observer.observe(options.gate);

  // Ponteiro: alvo e valor suavizado, de -1 a 1.
  const aim = new Vector2();
  const look = new Vector2();
  let pointerSeen = false;
  let idle = 0;
  const wake = () => {
    idle = 0;
  };
  const onPointer = (event: PointerEvent) => {
    aim.set((event.clientX / window.innerWidth) * 2 - 1, 1 - (event.clientY / window.innerHeight) * 2);
    pointerSeen = event.pointerType === "mouse";
    wake();
  };
  window.addEventListener("pointermove", onPointer, { passive: true });
  window.addEventListener("keydown", wake);

  const lit = GATE_FACETS.map(() => ({ value: 0, speed: 0, target: 0 }));
  let characters = 0;
  let busy = 0;
  let busyTarget = 0;
  let sinceFailure = Infinity;
  let launchAt = -1;
  let finishLaunch: (() => void) | null = null;
  let rescue = 0;
  let time = 0;

  const ray = new Raycaster();
  const heroPlane = new Plane(new Vector3(0, 0, 1), -HERO_DEPTH);
  const touch = new Vector3();
  const swing = new Quaternion();
  const offset = new Vector3();
  const goal = new Vector3();
  const center = new Vector3();

  const step = (dt: number) => {
    time += dt;
    idle += dt;
    shared.uTime.value = time;
    look.lerp(aim, 1 - Math.exp(-dt * 3.2));
    busy += (busyTarget - busy) * (1 - Math.exp(-dt * 8));

    const intro = clamp01(time / introSeconds);
    city.reveal.value = easeOut(clamp01(time / (introSeconds * 0.8)));
    pegasus.uniforms.uBirth.value = span(intro, 0.12, 1);
    gate.uniforms.uBuild.value = span(intro, 0.05, 0.7);

    // Falha: as peças se soltam rápido e voltam com calma.
    sinceFailure += dt;
    const burst = easeOut(span(sinceFailure, 0, 0.22)) * (1 - easeInOut(span(sinceFailure, 0.3, 1.25)));
    pegasus.uniforms.uShatter.value = sinceFailure > 2 ? 0 : burst;
    gate.uniforms.uAlarm.value = sinceFailure > 2 ? 0 : 1 - span(sinceFailure, 0.1, 0.8);

    const t = launchAt < 0 ? 0 : clamp01((time - launchAt) / LAUNCH_SECONDS);
    const pose = launchPose(t);

    let glowSum = 0;
    lit.forEach((facet, i) => {
      const target = launchAt < 0 ? facet.target : 1.1;
      facet.speed += ((target - facet.value) * 210 - facet.speed * 17) * dt;
      facet.value += facet.speed * dt;
      gate.uniforms.uLit.value[i] = Math.max(0, facet.value);
      glowSum += facet.value;
    });
    gate.uniforms.uPulse.value *= Math.exp(-dt * 6);
    gate.uniforms.uBusy.value = busy;
    gate.uniforms.uOpen.value = pose.open;
    gate.portal.visible = launchAt >= 0;

    // A câmera gira em torno do centro do losango: o campo de senha não sai do lugar.
    const swayX = pointerSeen ? look.x : Math.sin(time * 0.31) * 0.6;
    const swayY = pointerSeen ? look.y : Math.sin(time * 0.23 + 1) * 0.5;
    const calm = 1 - pose.dolly;
    swing.setFromEuler(new Euler(swayY * -0.035 * calm, swayX * 0.085 * calm, 0));
    offset.set(0, 0, DISTANCE).sub(gateRest);
    const slide = 1 - easeOut(pose.dolly);
    offset.set(offset.x * slide, offset.y * slide, DISTANCE + (0.12 - DISTANCE) * pose.dolly);
    camera.position.copy(offset.applyQuaternion(swing)).add(gateRest);
    camera.quaternion.copy(swing);
    camera.updateMatrixWorld();

    // Pegasus: flutua, recua e atravessa o vão.
    const hero = pegasus.group;
    goal.copy(gateRest).setZ(3.2);
    const arc = Math.sin(pose.approach * Math.PI);
    hero.position.lerpVectors(heroRest, goal, pose.approach);
    hero.position.x -= pose.crouch * 0.55;
    hero.position.y += Math.sin(time * 0.9) * 0.09 * (1 - pose.approach) + arc * 0.9;
    hero.position.z += arc * 1.6 - pose.plunge * 16;
    hero.rotation.set(
      Math.sin(time * 0.6) * 0.02,
      REST_TURN + swayX * 0.12 * calm + pose.flight * 1.6,
      Math.sin(time * 0.75) * 0.015 - pose.crouch * 0.1 + arc * 0.2
    );
    hero.scale.setScalar(heroScale * (1 - pose.flight * 0.6));
    pegasus.uniforms.uLift.value = pose.crouch * 0.55 + (1 - intro) * 0.5;
    pegasus.uniforms.uFlap.value = 0.13 + pose.flight * 0.25;
    hero.updateMatrixWorld();

    ray.setFromCamera(look, camera);
    if (ray.ray.intersectPlane(heroPlane, touch)) {
      pegasus.uniforms.uPointer.value.copy(hero.worldToLocal(touch.clone()));
    }
    pegasus.uniforms.uHover.value = pointerSeen && launchAt < 0 ? intro : 0;
    pegasus.uniforms.uKey.value.set(heroRest.x + 2 + swayX * 9, heroRest.y + 5 + swayY * 6, 13);
    gate.uniforms.uKey.value.set(gateRest.x - 5 + swayX * 8, gateRest.y + 5 + swayY * 6, 9);
    pegasus.uniforms.uGate.value.copy(gateRest);
    pegasus.uniforms.uGateGlow.value = clamp01(glowSum / lit.length) + gate.uniforms.uPulse.value * 0.4;
    // De tempos em tempos um reflexo percorre a marca.
    pegasus.uniforms.uSweep.value = -7 + ((time - introSeconds * 0.92 + 8) % 8) * 7;

    const rush = Math.sin(pose.dolly * Math.PI);
    shared.uRush.value = rush;
    glow.finish.uRush.value = rush;
    glow.finish.uTime.value = time % 10;
    center.copy(gateRest).project(camera);
    glow.finish.uCenter.value.set(center.x * 0.5 + 0.5, center.y * 0.5 + 0.5);
    glow.render(scene, camera);
    if (t >= 1) completeLaunch();
  };

  function completeLaunch() {
    window.clearTimeout(rescue);
    const done = finishLaunch;
    finishLaunch = null;
    done?.();
  }

  // Laço de quadros: mede a cadência e baixa a resolução se a máquina não acompanhar.
  let last = 0;
  let handle = 0;
  let spent = 0;
  let frames = 0;
  /** Sem ninguém mexendo, desenha um quadro sim, outro não. */
  let rest = false;
  const loop = (now: number) => {
    handle = requestAnimationFrame(loop);
    const elapsed = last ? now - last : 16;
    rest = idle > IDLE_SECONDS && launchAt < 0 && !rest;
    if (rest) return;
    last = now;
    if (idle <= IDLE_SECONDS && launchAt < 0 && time > 0.5 && elapsed < 250) {
      spent += elapsed;
      frames += 1;
      if (frames === 45) {
        const next = adaptResolution(resolution, spent / frames);
        const changed = next.ratio !== resolution.ratio;
        resolution = next;
        if (changed) layout();
        spent = 0;
        frames = 0;
      }
    }
    step(Math.min(elapsed, 50) / 1000);
  };
  handle = requestAnimationFrame(loop);

  return {
    setCharacters(count) {
      const next = litFacets(count);
      lit.forEach((facet, i) => {
        facet.target = i < next ? 1 : 0;
      });
      if (count > characters && count > lit.length) gate.uniforms.uPulse.value = 1;
      characters = count;
      wake();
    },
    setBusy(value) {
      busyTarget = value ? 1 : 0;
    },
    prepare() {
      busyTarget = 1;
      const ratio = Math.max(0.6, Math.min(resolution.ratio, 1) * 0.72);
      resolution = { ...resolution, ratio, settled: true };
      layout();
    },
    fail() {
      sinceFailure = 0;
      lit.forEach((facet) => {
        facet.target = 0;
      });
    },
    launch() {
      launchAt = time;
      wake();
      return new Promise<void>((resolve) => {
        finishLaunch = resolve;
        // Aba escondida não desenha quadros; a pessoa entra do mesmo jeito.
        rescue = window.setTimeout(completeLaunch, LAUNCH_SECONDS * 1000 + 1500);
      });
    },
    skip: completeLaunch,
    dispose() {
      cancelAnimationFrame(handle);
      window.clearTimeout(rescue);
      observer.disconnect();
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("keydown", wake);
      scene.traverse((item) => {
        if (item instanceof Mesh || item instanceof Points) {
          item.geometry.dispose();
          (item.material as Material).dispose();
        }
      });
      glow.dispose();
      renderer.dispose();
    }
  };
}
