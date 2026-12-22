import maplibregl, { type CustomLayerInterface, type GeoJSONSource, type Map as MapLibre } from "maplibre-gl";
import {
  AmbientLight,
  Camera,
  CircleGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OctahedronGeometry,
  RingGeometry,
  Scene,
  Vector3,
  WebGLRenderer
} from "three";
import type { TeamPlan, Vehicle } from "../../types";
import { BASES } from "../bases";
import { distanceMeters } from "../fuel";
import type { Glider } from "../glide";
import { vehicleMoved } from "../movement";
import { STATE_COLORS, type FleetState } from "../vehicle-groups";
import { shapeOf } from "../vehicle-shape";
import { MODEL_LENGTH, buildVehicle } from "./models";
import { NEARBY_M, freeLabels, nearbyVehicles } from "./nearby";
import type { Ride, RidePose } from "./ride";
import { sceneStyle } from "./scene-style";
import { sharpestZoom } from "./satellite";
import { createTown } from "./town";
import { EYE_HEIGHT, cameraFor, dragView, look, step, type Eye } from "./walk";

/** Vista 3D de um lugar: relevo, ruas e casas, com a frota em volume. Dá para girar em volta, andar e rever a rota. */

export type PreviewMode = "orbit" | "walk";

const PITCH = 66;
const DIVE_MS = 2600;
/** Uma volta completa. */
const TURN_MS = 80_000;
/** De longe os carros são desenhados maiores, para não sumirem; andando, no tamanho real. */
const VEHICLE_PX = 52;
const MARK_PX = 30;
const LABELS = 12;
const LABELS_EVERY_MS = 200;
const WINE = "#b82054";
const RELIEF_ZOOM = 14;
/** A câmera da reprodução acompanha as curvas com esta folga. */
const CHASE_MS = 900;

export interface PreviewOptions {
  container: HTMLElement;
  latitude: number;
  longitude: number;
  followId: string | null;
  vehicles: readonly Vehicle[];
  plan: readonly TeamPlan[];
  glider: Glider;
  mode: PreviewMode;
  spin: boolean;
  motionless: boolean;
  onReady(): void;
  /** A pessoa pegou a câmera: o giro parou. */
  onGrab(): void;
  /** Saiu do lugar aberto, ou voltou a ele. */
  onAway(away: boolean): void;
  onRide(pose: RidePose, distance: number, ended: boolean): void;
  onSelect(id: string): void;
}

const stateOf = (vehicle: Vehicle): FleetState => (vehicleMoved(vehicle) ? vehicle.status : "idle") as FleetState;
const angleBetween = (from: number, to: number) => ((to - from + 540) % 360) - 180;

function label(text: string, kind: string, onClick?: () => void) {
  const element = document.createElement(onClick ? "button" : "div");
  element.className = `preview-label is-${kind}`;
  element.textContent = text;
  if (onClick) {
    (element as HTMLButtonElement).type = "button";
    element.title = "Abrir este veículo no mapa";
    element.addEventListener("click", onClick);
  }
  return element;
}

export async function openPreview(options: PreviewOptions, signal: AbortSignal) {
  const { container, latitude, longitude, followId, glider, motionless } = options;
  const photoZoom = await sharpestZoom(latitude, longitude);
  if (signal.aborted) return null;
  const zoom = 17.4;
  const start = ((Date.now() / TURN_MS) % 1) * 360;

  const map: MapLibre = new maplibregl.Map({
    container,
    style: sceneStyle(photoZoom),
    center: [longitude, latitude],
    zoom: motionless ? zoom : zoom - 2.8,
    pitch: motionless ? PITCH : 0,
    bearing: start,
    maxPitch: 85,
    minZoom: 12,
    maxZoom: 24,
    attributionControl: { compact: true },
    canvasContextAttributes: { antialias: true },
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    // Os gestos são da própria cena: arrastar gira, em vez de deslizar o mapa.
    dragPan: false,
    dragRotate: false,
    keyboard: false,
    doubleClickZoom: false,
    boxZoom: false,
    scrollZoom: false,
    touchPitch: false
  });
  // Só em desenvolvimento: permite medir a cena no console.
  if (import.meta.env.DEV) (window as unknown as { __pegasusPreview?: MapLibre }).__pegasusPreview = map;

  const origin = maplibregl.MercatorCoordinate.fromLngLat([longitude, latitude], 0);
  const unit = origin.meterInMercatorCoordinateUnits();
  /** Metros a leste e ao norte do ponto aberto. */
  const place = (lng: number, lat: number) => {
    const at = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], 0);
    return { x: (at.x - origin.x) / unit, y: (origin.y - at.y) / unit };
  };
  /** Altitude já com o exagero do relevo. queryTerrainElevation recalcula os blocos a cada chamada; esta não. */
  const heightAt = (lng: number, lat: number) => map.terrain?.getElevationForLngLatZoom(new maplibregl.LngLat(lng, lat), RELIEF_ZOOM) ?? 0;
  let groundHere = 0;
  const ground = (lng: number, lat: number) => heightAt(lng, lat) || groundHere;

  const scene = new Scene();
  scene.add(new AmbientLight("#fff4ea", 1.8));
  const sun = new DirectionalLight("#fff1dc", 2.3);
  sun.position.set(-0.6, 0.5, 0.9);
  scene.add(sun);
  const camera = new Camera();
  let renderer: WebGLRenderer | null = null;

  const small = container.clientWidth < 640;
  const town = createTown({
    scene,
    reach: small ? 550 : 950,
    motionless,
    place,
    ground: (lng, lat) => heightAt(lng, lat) || null
  });

  const shadowMaterial = new MeshBasicMaterial({ color: "#000000", transparent: true, opacity: 0.32, depthWrite: false });
  const shadowShape = new CircleGeometry(0.62, 24);
  const makeCar = (vehicle: Vehicle, state: FleetState) => {
    const shape = shapeOf(vehicle.vehicleType);
    const group = buildVehicle(shape, STATE_COLORS[state]);
    const shadow = new Mesh(shadowShape, shadowMaterial);
    shadow.scale.set(MODEL_LENGTH[shape] * 0.55, MODEL_LENGTH[shape], 1);
    shadow.position.z = 0.08;
    group.add(shadow);
    return group;
  };

  // Marca do lugar: o losango do Pegasus sobre um anel no chão.
  const mark = new Group();
  const gem = new Mesh(
    new OctahedronGeometry(1),
    new MeshLambertMaterial({ color: new Color(WINE), emissive: new Color(WINE), emissiveIntensity: 0.12, flatShading: true })
  );
  const ring = new Mesh(new RingGeometry(1.15, 1.4, 48), new MeshBasicMaterial({ color: "#ffffff", side: DoubleSide, depthTest: false, depthWrite: false }));
  // Antes de tudo: o anel fica no chão, por baixo do carro.
  ring.renderOrder = -1;
  mark.add(ring);
  if (!followId) mark.add(gem);
  scene.add(mark);

  // ---------- Etiquetas ----------

  /** Presa a um ponto da cena. Não usa o Marker do MapLibre: sobre relevo ele lê a placa de vídeo a cada quadro. */
  interface Tag {
    element: HTMLElement;
    at: Vector3;
    lift: number;
    width: number;
    height: number;
  }
  const overlay = document.createElement("div");
  overlay.className = "preview-labels";
  container.append(overlay);
  const addTag = (element: HTMLElement, lift: number): Tag => {
    overlay.append(element);
    return { element, at: new Vector3(), lift, width: element.offsetWidth, height: element.offsetHeight };
  };

  interface Shown {
    vehicle: Vehicle;
    group: Group;
    key: string;
    tag: Tag | null;
  }
  const shown = new Map<string, Shown>();
  const places: Array<{ tag: Tag; longitude: number; latitude: number }> = [];

  const setVehicles = (vehicles: readonly Vehicle[]) => {
    // Quem está sendo acompanhado leva o "por perto" junto com ele.
    const followed = followId ? vehicles.find((vehicle) => vehicle.id === followId) : null;
    const around = followed ?? { latitude, longitude };
    const near = nearbyVehicles(vehicles, around.latitude, around.longitude).map(({ vehicle }) => vehicle);
    if (followed && !near.includes(followed)) near.unshift(followed);
    const alive = new Set(near.map((vehicle) => vehicle.id));
    for (const [id, item] of shown) {
      if (alive.has(id)) continue;
      scene.remove(item.group);
      item.tag?.element.remove();
      shown.delete(id);
    }
    near.forEach((vehicle, index) => {
      const key = `${shapeOf(vehicle.vehicleType)}:${stateOf(vehicle)}`;
      const before = shown.get(vehicle.id);
      if (before?.key === key) {
        before.vehicle = vehicle;
        return;
      }
      if (before) scene.remove(before.group);
      const group = makeCar(vehicle, stateOf(vehicle));
      scene.add(group);
      let tag = before?.tag ?? null;
      if (!tag && (index < LABELS || vehicle.id === followId))
        tag = addTag(label(vehicle.plate, vehicle.id === followId ? "chosen" : "vehicle", () => options.onSelect(vehicle.id)), 30);
      shown.set(vehicle.id, { vehicle, group, key, tag });
    });
  };

  const addPlace = (text: string, kind: string, lat: number, lng: number) => {
    if (distanceMeters(latitude, longitude, lat, lng) > NEARBY_M) return;
    places.push({ tag: addTag(label(text, kind), 8), longitude: lng, latitude: lat });
  };

  /** Leva as etiquetas ao lugar. Com muitos carros juntos só aparecem as que cabem: a do escolhido, as dos lugares, as demais. */
  let coveredAt = 0;
  const spotOnScreen = new Vector3();
  const layTags = (now: number) => {
    const { clientWidth, clientHeight } = container;
    const chosen = followId ? shown.get(followId)?.tag : null;
    const others = [...shown.values()].flatMap(({ tag }) => (tag && tag !== chosen ? [tag] : []));
    const tags = [...(chosen ? [chosen] : []), ...places.map(({ tag }) => tag), ...others];
    const boxes = tags.map((tag, index) => {
      const { x, y, z } = spotOnScreen.copy(tag.at).applyMatrix4(camera.projectionMatrix);
      const inside = z < 1 && Math.abs(x) < 1.1 && Math.abs(y) < 1.1;
      const box = { x: ((x + 1) / 2) * clientWidth, y: ((1 - y) / 2) * clientHeight - tag.lift, width: tag.width, height: tag.height };
      if (inside) tag.element.style.transform = `translate(${box.x - tag.width / 2}px, ${box.y - tag.height}px)`;
      return inside ? box : { ...box, x: -1e6 - index * 1e4 };
    });
    if (now - coveredAt < LABELS_EVERY_MS) return;
    coveredAt = now;
    freeLabels(boxes).forEach((free, index) => tags[index].element.classList.toggle("is-covered", !free || boxes[index].x < -1e5));
  };

  // ---------- Câmera ----------

  let mode: PreviewMode = "orbit";
  let spinning = options.spin && !motionless;
  /** A câmera segue o veículo (ou o carro da reprodução). */
  let following = true;
  /** Animação de câmera do próprio MapLibre em curso: não disputar com ela. */
  let flying = !motionless;
  let away = false;
  let eye: Eye = { longitude, latitude, height: EYE_HEIGHT, bearing: start, pitch: 82 };
  let eyeGround = 0;
  /** Quanto resta da passagem entre a vista de cima e o chão. */
  let landing: { from: { lng: number; lat: number; alt: number; bearing: number; pitch: number }; startedAt: number } | null = null;
  let stroll: { longitude: number; latitude: number; startedAt: number; from: Eye } | null = null;
  const keys = new Set<string>();
  const drift = { turn: 0, tilt: 0 };
  /** Embalo por quadro, em graus: um puxão rápido não pode levar a vista muito além de onde a mão parou. */
  const coast = (degrees: number) => Math.max(-1.2, Math.min(1.2, degrees));

  const setAway = (value: boolean) => {
    if (away === value) return;
    away = value;
    options.onAway(value);
  };

  // ---------- Rota ----------

  let ride: Ride | null = null;
  let rideDistance = 0;
  let ridePlaying = false;
  let rideSpeed = 100;
  let rideCar: Group | null = null;
  let ridePose: RidePose | null = null;
  let rideToldAt = 0;
  let chaseBearing: number | null = null;

  const lineData = (lines: Array<Array<[number, number]>>) => ({
    type: "FeatureCollection" as const,
    features: lines.map((coordinates) => ({ type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates } }))
  });
  const tellRide = (now: number, force = false) => {
    if (!ride || !ridePose || (!force && now - rideToldAt < 100)) return;
    rideToldAt = now;
    (map.getSource("route-done") as GeoJSONSource | undefined)?.setData(lineData(ride.lines(rideDistance)));
    options.onRide(ridePose, rideDistance, rideDistance >= ride.length);
  };

  /** Para onde a cena olha agora: o carro da reprodução, o veículo acompanhado ou o lugar aberto. */
  const subject = (now: number) => {
    if (ridePose) return ridePose;
    if (followId) return glider.at(followId, now) ?? { longitude, latitude };
    return { longitude, latitude };
  };

  const layer: CustomLayerInterface = {
    id: "town-3d",
    type: "custom",
    renderingMode: "3d",
    onAdd(_, gl) {
      renderer = new WebGLRenderer({ canvas: map.getCanvas(), context: gl as WebGL2RenderingContext, antialias: true });
      renderer.autoClear = false;
    },
    render(_, { defaultProjectionData }) {
      if (!renderer) return;
      const now = Date.now();
      const metersPerPixel = (78271.517 * Math.cos((latitude * Math.PI) / 180)) / 2 ** map.getZoom();
      const center = subject(now);
      groundHere = heightAt(center.longitude, center.latitude) || groundHere;
      const sizeOf = (vehicle: Vehicle) => {
        if (mode === "walk") return 1.1;
        const length = MODEL_LENGTH[shapeOf(vehicle.vehicleType)];
        return Math.max(1.1, (VEHICLE_PX * metersPerPixel) / 5.3) * (length > 6 ? 0.86 : 1);
      };
      const setCar = (group: Group, vehicle: Vehicle, pose: { longitude: number; latitude: number; heading: number }) => {
        const { x, y } = place(pose.longitude, pose.latitude);
        const z = ground(pose.longitude, pose.latitude);
        group.position.set(x, y, z);
        group.rotation.z = (-(pose.heading || 0) * Math.PI) / 180;
        group.scale.setScalar(sizeOf(vehicle));
        return { x, y, z };
      };

      let markSize = Math.max(1, MARK_PX * metersPerPixel);
      for (const { vehicle, group, tag } of shown.values()) {
        const replayed = vehicle.id === followId && ridePose && rideCar;
        const { x, y, z } = setCar(replayed ? rideCar! : group, vehicle, replayed ? ridePose! : (glider.at(vehicle.id, now) ?? vehicle));
        group.visible = !replayed;
        // De perto a etiqueta fica acima do teto, e não em cima do carro.
        tag?.at.set(x, y, z + (mode === "walk" ? 3.6 : 0));
        if (vehicle.id === followId) markSize = Math.max(markSize, sizeOf(vehicle) * MODEL_LENGTH[shapeOf(vehicle.vehicleType)] * 0.52);
      }
      for (const { tag, ...spot } of places) {
        const { x, y } = place(spot.longitude, spot.latitude);
        tag.at.set(x, y, ground(spot.longitude, spot.latitude) + 4);
      }

      const spot = place(center.longitude, center.latitude);
      mark.position.set(spot.x, spot.y, groundHere + 0.3);
      ring.scale.setScalar(markSize);
      ring.visible = mode === "orbit" || !followId;
      gem.scale.set(0.62 * markSize, 0.62 * markSize, 0.95 * markSize);
      gem.position.z = markSize * (2 + (motionless ? 0 : 0.16 * Math.sin(now / 700)));
      gem.rotation.z = motionless ? 0.5 : now / 1600;

      const seen = mode === "walk" ? eye : { longitude: map.getCenter().lng, latitude: map.getCenter().lat };
      if (map.getZoom() > 14.5) town.update(seen.longitude, seen.latitude, now);

      camera.projectionMatrix = new Matrix4()
        .fromArray(defaultProjectionData.mainMatrix as unknown as number[])
        .multiply(new Matrix4().makeTranslation(origin.x, origin.y, 0).scale(new Vector3(unit, -unit, unit)));
      renderer.resetState();
      renderer.render(scene, camera);
      layTags(now);
    }
  };

  const pressed = (...names: string[]) => names.some((name) => keys.has(name));

  const walkFrame = (now: number, passed: number) => {
    const forward = Number(pressed("w", "arrowup", "go")) - Number(pressed("s", "arrowdown", "back"));
    const side = Number(pressed("d", "right")) - Number(pressed("a", "left"));
    const turn = Number(pressed("arrowright", "e")) - Number(pressed("arrowleft", "q"));
    if (forward || side) {
      stroll = null;
      following = false;
      setAway(true);
    }
    eye = look(step(eye, { forward, side, fast: keys.has("shift") }, passed), { turn: (turn * 80 * passed) / 1000 + drift.turn, tilt: drift.tilt });
    if (stroll) {
      const part = Math.min(1, (now - stroll.startedAt) / 1300);
      const eased = part < 0.5 ? 4 * part ** 3 : 1 - (-2 * part + 2) ** 3 / 2;
      eye = {
        ...eye,
        longitude: stroll.from.longitude + (stroll.longitude - stroll.from.longitude) * eased,
        latitude: stroll.from.latitude + (stroll.latitude - stroll.from.latitude) * eased
      };
      if (part >= 1) stroll = null;
    }
    const floor = ground(eye.longitude, eye.latitude);
    // Sobe e desce o morro sem tranco.
    eyeGround += (floor - eyeGround) * (eyeGround ? 1 - Math.exp(-passed / 180) : 1);
    let view = { lng: eye.longitude, lat: eye.latitude, alt: eyeGround + eye.height, bearing: eye.bearing, pitch: eye.pitch };
    if (landing) {
      const part = Math.min(1, (now - landing.startedAt) / 1500);
      const eased = 1 - (1 - part) ** 4;
      const { from } = landing;
      const mix = (a: number, b: number) => a + (b - a) * eased;
      view = {
        lng: mix(from.lng, view.lng),
        lat: mix(from.lat, view.lat),
        alt: mix(from.alt, view.alt),
        bearing: from.bearing + angleBetween(from.bearing, view.bearing) * eased,
        pitch: mix(from.pitch, view.pitch)
      };
      if (part >= 1) landing = null;
    }
    map.jumpTo(
      cameraFor(
        { longitude: view.lng, latitude: view.lat, altitude: view.alt, bearing: view.bearing, pitch: view.pitch },
        container.clientHeight,
        view.alt - eyeGround
      )
    );
  };

  const orbitFrame = (now: number, passed: number) => {
    if (flying) return;
    const turn = Number(pressed("arrowright", "d", "right")) - Number(pressed("arrowleft", "a", "left"));
    // Como no mouse: para cima, a câmera sobe.
    const tilt = Number(pressed("arrowdown", "s", "back")) - Number(pressed("arrowup", "w", "go"));
    if (turn || tilt) grabbed();
    let bearing = map.getBearing() + (turn * 70 * passed) / 1000 + drift.turn;
    const pitch = Math.min(84, Math.max(0, map.getPitch() + (tilt * 40 * passed) / 1000 + drift.tilt));
    if (spinning) bearing += (360 * passed) / TURN_MS;
    if (ridePose && ridePlaying && following && chaseBearing !== null) {
      // A câmera vai atrás do carro; o quanto a pessoa girou por conta própria se mantém.
      const move = angleBetween(chaseBearing, ridePose.heading) * (1 - Math.exp(-passed / CHASE_MS));
      chaseBearing = (chaseBearing + move + 360) % 360;
      bearing += move;
    }
    const target = following && (followId || ridePose) ? subject(now) : null;
    if (!target && !turn && !tilt && !drift.turn && !drift.tilt && !spinning) return;
    map.jumpTo({ bearing, pitch, ...(target ? { center: [target.longitude, target.latitude] as [number, number] } : {}) });
  };

  /** Move a câmera e pede novos quadros. */
  let frame = 0;
  let last = 0;
  const tick = (at: number) => {
    frame = window.requestAnimationFrame(tick);
    const passed = Math.min(100, at - last);
    last = at;
    if (document.hidden) return;
    const now = Date.now();
    if (ride && ridePlaying) {
      rideDistance = Math.min(ride.length, rideDistance + (rideSpeed * passed) / 1000);
      ridePose = ride.at(rideDistance);
      const ended = rideDistance >= ride.length;
      if (ended) ridePlaying = false;
      tellRide(now, ended);
    }
    if (mode === "walk") walkFrame(now, passed);
    else orbitFrame(now, passed);
    // O embalo do arraste morre aos poucos.
    const fade = motionless ? 0 : Math.exp(-passed / 110);
    drift.turn = Math.abs(drift.turn) > 0.01 ? drift.turn * fade : 0;
    drift.tilt = Math.abs(drift.tilt) > 0.01 ? drift.tilt * fade : 0;
    map.triggerRepaint();
  };

  // ---------- Gestos ----------

  const grabbed = () => {
    if (flying) {
      map.stop();
      flying = false;
    }
    if (!spinning) return;
    spinning = false;
    options.onGrab();
  };

  const canvas = map.getCanvasContainer();
  const pointers = new Map<number, { x: number; y: number }>();
  let drag: { x: number; y: number; moved: number; pan: boolean; at: number } | null = null;
  const listening = new AbortController();
  const on = <K extends keyof HTMLElementEventMap>(target: HTMLElement, type: K, run: (event: HTMLElementEventMap[K]) => void, passive = true) =>
    target.addEventListener(type, run, { signal: listening.signal, passive });

  on(canvas, "contextmenu", (event) => event.preventDefault(), false);
  on(canvas, "pointerdown", (event) => {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    canvas.setPointerCapture(event.pointerId);
    drift.turn = drift.tilt = 0;
    // Dois dedos: a pinça é do MapLibre.
    drag = pointers.size === 1 ? { x: event.clientX, y: event.clientY, moved: 0, pan: event.button === 2 || event.shiftKey, at: performance.now() } : null;
  });
  on(canvas, "pointermove", (event) => {
    if (!drag || !pointers.has(event.pointerId)) return;
    const [dx, dy] = [event.clientX - drag.x, event.clientY - drag.y];
    if (!dx && !dy) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    drag.moved += Math.hypot(dx, dy);
    if (drag.moved < 4) return;
    grabbed();
    landing = null;
    const since = Math.max(8, performance.now() - drag.at);
    drag.at = performance.now();
    const push = Math.min(1, 16 / since);
    const { turn, tilt } = dragView(mode, dx, dy);
    if (mode === "walk") {
      eye = look(eye, { turn, tilt });
      [drift.turn, drift.tilt] = [coast(turn * push), coast(tilt * push)];
    } else if (drag.pan) {
      following = false;
      setAway(true);
      map.panBy([-dx, -dy], { animate: false });
    } else {
      map.jumpTo({ bearing: map.getBearing() + turn, pitch: Math.min(84, Math.max(0, map.getPitch() + tilt)) });
      [drift.turn, drift.tilt] = [coast(turn * push), coast(tilt * push)];
    }
  });
  const release = (event: PointerEvent) => {
    pointers.delete(event.pointerId);
    if (!drag) return;
    const still = drag.moved < 4;
    if (still || performance.now() - drag.at > 60) drift.turn = drift.tilt = 0;
    drag = null;
    if (!still || mode !== "walk" || event.type !== "pointerup") return;
    // Clique no chão: caminha até lá.
    const box = canvas.getBoundingClientRect();
    const spot = map.unproject([event.clientX - box.left, event.clientY - box.top]);
    const far = distanceMeters(eye.latitude, eye.longitude, spot.lat, spot.lng);
    if (!Number.isFinite(far) || far < 3) return;
    const reach = Math.min(1, 250 / far) * Math.max(0, 1 - 5 / far);
    following = false;
    setAway(true);
    stroll = {
      from: eye,
      startedAt: Date.now(),
      longitude: eye.longitude + (spot.lng - eye.longitude) * reach,
      latitude: eye.latitude + (spot.lat - eye.latitude) * reach
    };
  };
  on(canvas, "pointerup", release);
  on(canvas, "pointercancel", release);
  on(
    canvas,
    "wheel",
    (event) => {
      event.preventDefault();
      const amount = event.deltaMode === 1 ? event.deltaY * 30 : event.deltaY;
      if (mode === "walk") {
        eye = look(eye, { turn: 0, tilt: 0, lift: Math.exp(amount * 0.0012) });
        return;
      }
      if (flying) grabbed();
      map.jumpTo({ zoom: Math.min(21, Math.max(13, map.getZoom() - amount * 0.0022)) });
    },
    false
  );

  // ---------- Modos ----------

  /** Rente ao chão os nomes das ruas ficam ilegíveis, e reposicioná-los a cada passo trava a caminhada. */
  const showNames = (visible: boolean) => map.setLayoutProperty("road-name", "visibility", visible ? "visible" : "none");

  const enterWalk = () => {
    if (mode === "walk") return;
    map.stop();
    flying = false;
    const now = Date.now();
    const target = following ? subject(now) : { longitude: map.getCenter().lng, latitude: map.getCenter().lat };
    const bearing = map.getBearing();
    // Pousa um pouco atrás do que estava no centro, olhando para ele.
    const back = step({ longitude: target.longitude, latitude: target.latitude, height: 0, bearing, pitch: 0 }, { forward: -1, side: 0, fast: false }, 2400);
    const cameraAt = map.transform.getCameraLngLat();
    landing = motionless ? null : { from: { lng: cameraAt.lng, lat: cameraAt.lat, alt: map.transform.getCameraAltitude(), bearing, pitch: map.getPitch() }, startedAt: now };
    eye = { longitude: back.longitude, latitude: back.latitude, height: EYE_HEIGHT, bearing, pitch: 82 };
    eyeGround = 0;
    map.setCenterClampedToGround(false);
    showNames(false);
    mode = "walk";
  };

  const enterOrbit = () => {
    if (mode === "orbit") return;
    mode = "orbit";
    stroll = landing = null;
    showNames(true);
    map.setCenterClampedToGround(true);
    const target = following ? subject(Date.now()) : eye;
    flyTo({ center: [target.longitude, target.latitude], zoom, pitch: PITCH, bearing: eye.bearing }, 1500);
  };

  const flyTo = (to: Parameters<MapLibre["easeTo"]>[0], duration: number) => {
    if (motionless) return void map.easeTo({ ...to, duration: 0 });
    flying = true;
    map.easeTo({ ...to, duration, easing: (t) => 1 - (1 - t) ** 4 });
    map.once("moveend", () => (flying = false));
  };

  const setVehiclesSafely = (vehicles: readonly Vehicle[]) => {
    if (map.getLayer("town-3d")) setVehicles(vehicles);
  };

  map.once("load", () => {
    // Os nomes das ruas ficam por baixo das casas.
    map.addLayer(layer);
    setVehicles(options.vehicles);
    for (const base of BASES) addPlace(`Base ${base.name}`, "base", base.latitude, base.longitude);
    for (const team of options.plan)
      for (const work of team.works)
        if (work.latitude !== null && work.longitude !== null && !work.suspect) addPlace(`Obra · ${team.prefix}`, "work", work.latitude, work.longitude);
    const credits = container.querySelector(".maplibregl-ctrl-attrib");
    credits?.classList.remove("maplibregl-compact-show");
    credits?.removeAttribute("open");
    options.onReady();
    if (options.mode === "walk") enterWalk();
    else flyTo({ zoom, pitch: PITCH, bearing: start + 50 }, DIVE_MS);
    frame = window.requestAnimationFrame(tick);
  });

  return {
    setVehicles: setVehiclesSafely,
    setMode: (value: PreviewMode) => (value === "walk" ? enterWalk() : enterOrbit()),
    setSpin: (value: boolean) => {
      spinning = value && !motionless;
    },
    /** Tecla ou botão de direção apertado ou solto. */
    press: (key: string, down: boolean) => {
      if (down) keys.add(key);
      else keys.delete(key);
    },
    releaseKeys: () => keys.clear(),
    /** Volta ao veículo ou ao ponto aberto. */
    recenter: () => {
      following = true;
      setAway(false);
      const target = subject(Date.now());
      if (mode === "walk") {
        mode = "orbit";
        enterWalk();
        return;
      }
      flyTo({ center: [target.longitude, target.latitude], zoom, pitch: PITCH }, 1200);
    },
    /** Carrega o percurso; o carro da reprodução só aparece quando ela começa. */
    setRide: (value: Ride | null) => {
      ride = value;
      ridePlaying = false;
      ridePose = null;
      rideDistance = 0;
      (map.getSource("route") as GeoJSONSource | undefined)?.setData(lineData(value?.lines() ?? []));
      (map.getSource("route-done") as GeoJSONSource | undefined)?.setData(lineData([]));
    },
    playRide: (playing: boolean, speed: number) => {
      rideSpeed = speed;
      if (!ride || playing === ridePlaying) return;
      ridePlaying = playing;
      if (!playing) return;
      if (rideDistance >= ride.length) rideDistance = 0;
      const vehicle = followId ? shown.get(followId)?.vehicle : null;
      if (!rideCar && vehicle) {
        rideCar = makeCar(vehicle, "moving");
        scene.add(rideCar);
      }
      ridePose = ride.at(rideDistance);
      if (spinning) grabbed();
      following = true;
      setAway(false);
      chaseBearing = ridePose.heading;
      if (mode === "orbit") flyTo({ center: [ridePose.longitude, ridePose.latitude], zoom: 17.8, pitch: 70, bearing: ridePose.heading }, 1200);
    },
    setRideSpeed: (speed: number) => {
      rideSpeed = speed;
    },
    seekRide: (distance: number) => {
      if (!ride) return;
      rideDistance = Math.min(ride.length, Math.max(0, distance));
      ridePose = ride.at(rideDistance);
      const vehicle = followId ? shown.get(followId)?.vehicle : null;
      if (!rideCar && vehicle) {
        rideCar = makeCar(vehicle, "moving");
        scene.add(rideCar);
      }
      following = true;
      setAway(false);
      tellRide(Date.now(), true);
    },
    /** Larga a reprodução e volta ao veículo de agora. */
    leaveRide: () => {
      ridePlaying = false;
      ridePose = null;
      rideDistance = 0;
      if (rideCar) scene.remove(rideCar);
      rideCar = null;
      (map.getSource("route-done") as GeoJSONSource | undefined)?.setData(lineData([]));
      following = true;
      const target = subject(Date.now());
      if (mode === "orbit") flyTo({ center: [target.longitude, target.latitude], zoom, pitch: PITCH }, 1200);
    },
    /** O lugar que está na tela, para o Street View. */
    looking: () => (mode === "walk" ? { latitude: eye.latitude, longitude: eye.longitude } : { latitude: map.getCenter().lat, longitude: map.getCenter().lng }),
    close: () => {
      window.cancelAnimationFrame(frame);
      listening.abort();
      town.close();
      overlay.remove();
      renderer?.dispose();
      map.remove();
    }
  };
}
export type Preview = NonNullable<Awaited<ReturnType<typeof openPreview>>>;
