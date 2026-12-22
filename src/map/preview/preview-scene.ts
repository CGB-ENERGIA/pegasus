import maplibregl, { type CustomLayerInterface, type Map as MapLibre, type StyleSpecification } from "maplibre-gl";
import {
  AmbientLight,
  Camera,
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
  CircleGeometry,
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

/** Vista 3D de um lugar: satélite inclinado sobre o relevo, com a frota em volume. */

const PITCH = 68;
const DIVE_MS = 2600;
/** Uma volta completa. */
const TURN_MS = 80_000;
/** Tamanho dos carros na tela: no tamanho real sumiriam na foto. */
const VEHICLE_PX = 58;
const MARK_PX = 30;
const LABELS = 12;
const LABELS_EVERY_MS = 200;
/** Consultar o relevo é caro no MapLibre (recalcula os blocos a cada chamada): poucas por quadro bastam. */
const HEIGHTS_PER_FRAME = 1;
const WINE = "#b82054";

const SATELLITE = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";

function tileOf(latitude: number, longitude: number, zoom: number) {
  const n = 2 ** zoom;
  const lat = (latitude * Math.PI) / 180;
  const x = Math.floor(((longitude + 180) / 360) * n);
  const y = Math.floor(((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * n);
  return SATELLITE.replace("{z}", String(zoom)).replace("{y}", String(y)).replace("{x}", String(x));
}

/** Onde não há foto de perto, o servidor manda um aviso (poucos KB) no lugar da imagem. */
async function sharpestZoom(latitude: number, longitude: number) {
  const zooms = [19, 18];
  const sizes = await Promise.all(
    zooms.map((zoom) =>
      fetch(tileOf(latitude, longitude, zoom), { signal: AbortSignal.timeout(4000) })
        .then(async (response) => (response.ok ? (await response.blob()).size : 0))
        .catch(() => 0)
    )
  );
  return zooms.find((_, index) => sizes[index] > 3000) ?? 17;
}

const styleFor = (maxzoom: number): StyleSpecification => ({
  version: 8,
  sources: {
    satellite: { type: "raster", tiles: [SATELLITE], tileSize: 256, maxzoom, attribution: "Imagem: Esri, Maxar, Earthstar Geographics" },
    relief: {
      type: "raster-dem",
      tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
      tileSize: 256,
      maxzoom: 14,
      encoding: "terrarium",
      attribution: "Relevo: Mapzen"
    }
  },
  layers: [
    { id: "ground", type: "background", paint: { "background-color": "#2b2a26" } },
    { id: "satellite", type: "raster", source: "satellite", paint: { "raster-fade-duration": 200, "raster-contrast": -0.12, "raster-saturation": -0.22, "raster-brightness-min": 0.06 } }
  ],
  terrain: { source: "relief", exaggeration: 1.5 },
  sky: {
    "sky-color": "#5f8fb4",
    "horizon-color": "#e9dcd6",
    "fog-color": "#d9cfca",
    "sky-horizon-blend": 0.7,
    "horizon-fog-blend": 0.6,
    "fog-ground-blend": 0.75
  }
});

export interface PreviewOptions {
  container: HTMLElement;
  latitude: number;
  longitude: number;
  followId: string | null;
  vehicles: readonly Vehicle[];
  plan: readonly TeamPlan[];
  glider: Glider;
  spin: boolean;
  motionless: boolean;
  onReady(): void;
  /** A pessoa pegou a câmera: o giro parou. */
  onGrab(): void;
  onSelect(id: string): void;
}

const stateOf = (vehicle: Vehicle): FleetState => (vehicleMoved(vehicle) ? vehicle.status : "idle") as FleetState;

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
  const maxzoom = await sharpestZoom(latitude, longitude);
  if (signal.aborted) return null;
  const zoom = maxzoom === 17 ? 16.9 : 17.6;
  const start = (Date.now() / TURN_MS) % 1 * 360;

  const map: MapLibre = new maplibregl.Map({
    container,
    style: styleFor(maxzoom),
    center: [longitude, latitude],
    zoom: motionless ? zoom : zoom - 2.6,
    pitch: motionless ? PITCH : 0,
    bearing: start,
    maxPitch: 78,
    minZoom: 12,
    maxZoom: 20,
    attributionControl: { compact: true },
    canvasContextAttributes: { antialias: true },
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2)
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

  const scene = new Scene();
  scene.add(new AmbientLight("#ffffff", 1.1));
  const sun = new DirectionalLight("#fff4e2", 3.2);
  sun.position.set(-0.6, 0.5, 1);
  scene.add(sun);
  const camera = new Camera();
  let renderer: WebGLRenderer | null = null;

  const shadowMaterial = new MeshBasicMaterial({ color: "#000000", transparent: true, opacity: 0.3, depthWrite: false });
  const shadowShape = new CircleGeometry(0.62, 24);

  // Marca do lugar: o losango do Pegasus sobre um anel no chão.
  const mark = new Group();
  const gem = new Mesh(new OctahedronGeometry(1), new MeshLambertMaterial({ color: new Color(WINE), emissive: new Color(WINE), emissiveIntensity: 0.12, flatShading: true }));
  gem.scale.set(0.62, 0.62, 0.95);
  const ring = new Mesh(new RingGeometry(1.15, 1.4, 48), new MeshBasicMaterial({ color: "#ffffff", side: DoubleSide, depthTest: false, depthWrite: false }));
  // Antes de tudo: o anel fica no chão, por baixo do carro.
  ring.renderOrder = -1;
  mark.add(ring);
  if (!followId) mark.add(gem);
  scene.add(mark);

  /** Etiqueta presa a um ponto da cena. Não usa o Marker do MapLibre: sobre relevo ele lê a placa de vídeo a cada quadro. */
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
    /** Altitude do chão, em metros; relida em rodízio. */
    ground: number;
    measured: boolean;
  }
  const shown = new Map<string, Shown>();
  const places: Array<{ tag: Tag; longitude: number; latitude: number; measured: boolean }> = [];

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
      const shape = shapeOf(vehicle.vehicleType);
      const key = `${shape}:${stateOf(vehicle)}`;
      const before = shown.get(vehicle.id);
      if (before?.key === key) {
        before.vehicle = vehicle;
        return;
      }
      if (before) scene.remove(before.group);
      const group = buildVehicle(shape, STATE_COLORS[stateOf(vehicle)]);
      const shadow = new Mesh(shadowShape, shadowMaterial);
      shadow.scale.set(MODEL_LENGTH[shape] * 0.55, MODEL_LENGTH[shape], 1);
      shadow.position.z = 0.05;
      group.add(shadow);
      scene.add(group);
      let tag = before?.tag ?? null;
      if (!tag && (index < LABELS || vehicle.id === followId))
        tag = addTag(label(vehicle.plate, vehicle.id === followId ? "chosen" : "vehicle", () => options.onSelect(vehicle.id)), 30);
      shown.set(vehicle.id, { vehicle, group, key, tag, ground: before?.ground ?? 0, measured: before?.measured ?? false });
    });
  };

  const addPlace = (text: string, kind: string, lat: number, lng: number) => {
    if (distanceMeters(latitude, longitude, lat, lng) > NEARBY_M) return;
    const tag = addTag(label(text, kind), 8);
    const { x, y } = place(lng, lat);
    tag.at.set(x, y, 0);
    places.push({ tag, longitude: lng, latitude: lat, measured: false });
  };

  /** Leva as etiquetas ao lugar. Com muitos carros juntos só aparecem as que cabem: a do escolhido, as dos lugares, as demais. */
  let coveredAt = 0;
  const spotOnScreen = new Vector3();
  const layTags = (now: number) => {
    const { clientWidth, clientHeight } = container;
    const chosen = followId ? shown.get(followId)?.tag : null;
    const others = [...shown.values()].flatMap(({ tag }) => (tag && tag !== chosen ? [tag] : []));
    const tags = [...(chosen ? [chosen] : []), ...places.map(({ tag }) => tag), ...others];
    const boxes = tags.map((tag) => {
      const { x, y, z } = spotOnScreen.copy(tag.at).applyMatrix4(camera.projectionMatrix);
      const inside = z < 1 && Math.abs(x) < 1.1 && Math.abs(y) < 1.1;
      const box = { x: ((x + 1) / 2) * clientWidth, y: ((1 - y) / 2) * clientHeight - tag.lift, width: tag.width, height: tag.height };
      tag.element.style.transform = `translate(${box.x - tag.width / 2}px, ${box.y - tag.height}px)`;
      return inside ? box : { ...box, x: -1e6 - tags.indexOf(tag) * 1e4 };
    });
    if (now - coveredAt < LABELS_EVERY_MS) return;
    coveredAt = now;
    freeLabels(boxes).forEach((free, index) => tags[index].element.classList.toggle("is-covered", !free || boxes[index].x < -1e5));
  };

  /** Altitudes em rodízio; quem ainda não tem vem primeiro e, até lá, usa a do centro. */
  let turn = 0;
  let markGround = 0;
  const readHeights = (center: { longitude: number; latitude: number }) => {
    const height = (lng: number, lat: number) => map.queryTerrainElevation([lng, lat]) ?? 0;
    const cars = [...shown.values()];
    const fresh = cars.filter((item) => !item.measured);
    if (turn % 30 === 0) markGround = height(center.longitude, center.latitude);
    for (const item of fresh.length ? fresh.slice(0, 2) : Array.from({ length: HEIGHTS_PER_FRAME }, (_, step) => cars[(turn + step) % cars.length]).filter(Boolean)) {
      const pose = glider.at(item.vehicle.id, Date.now()) ?? item.vehicle;
      item.ground = height(pose.longitude, pose.latitude);
      // Antes de o relevo carregar a resposta é zero: mede de novo.
      item.measured = item.ground !== 0;
      if (!item.measured && turn > 240) item.measured = true;
    }
    const spot = places[turn % (places.length || 1)];
    if (spot && turn % 5 === 0) spot.tag.at.z = height(spot.longitude, spot.latitude);
    turn += 1;
  };

  let spinning = options.spin && !motionless;
  let following = Boolean(followId);
  let diving = !motionless;
  let last = 0;

  const layer: CustomLayerInterface = {
    id: "fleet-3d",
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
      let center = { longitude, latitude };

      for (const { vehicle, group, tag, ...item } of shown.values()) {
        const ground = item.measured ? item.ground : markGround;
        const pose = glider.at(vehicle.id, now) ?? vehicle;
        const { x, y } = place(pose.longitude, pose.latitude);
        const length = MODEL_LENGTH[shapeOf(vehicle.vehicleType)];
        const scale = Math.max(1, (VEHICLE_PX * metersPerPixel) / 5.3) * (length > 6 ? 0.86 : 1);
        group.position.set(x, y, ground);
        tag?.at.set(x, y, ground);
        group.rotation.z = (-(pose.heading || 0) * Math.PI) / 180;
        group.scale.setScalar(scale);
        if (vehicle.id === followId) center = pose;
      }

      readHeights(center);

      const size = Math.max(1, MARK_PX * metersPerPixel);
      const spot = place(center.longitude, center.latitude);
      mark.position.set(spot.x, spot.y, (followId ? (shown.get(followId)?.ground ?? markGround) : markGround) + 0.4);
      ring.scale.setScalar(followId ? size * 1.15 : size);
      gem.scale.set(0.62 * size, 0.62 * size, 0.95 * size);
      gem.position.z = size * (2 + (motionless ? 0 : 0.16 * Math.sin(now / 700)));
      gem.rotation.z = motionless ? 0.5 : now / 1600;

      camera.projectionMatrix = new Matrix4()
        .fromArray(defaultProjectionData.mainMatrix as unknown as number[])
        .multiply(new Matrix4().makeTranslation(origin.x, origin.y, 0).scale(new Vector3(unit, -unit, unit)));
      renderer.resetState();
      renderer.render(scene, camera);
      layTags(now);
    }
  };

  /** Move a câmera e pede novos quadros; parado, o preview não gasta nada. */
  let frame = 0;
  const tick = (at: number) => {
    frame = window.requestAnimationFrame(tick);
    const passed = Math.min(100, at - last);
    last = at;
    if (document.hidden || motionless) return;
    if (!diving) {
      const pose = following && followId ? glider.at(followId, Date.now()) : null;
      if (spinning || pose)
        map.jumpTo({
          ...(pose ? { center: [pose.longitude, pose.latitude] as [number, number] } : {}),
          ...(spinning ? { bearing: map.getBearing() + (360 * passed) / TURN_MS } : {})
        });
    }
    map.triggerRepaint();
  };

  const grab = (event: { originalEvent?: unknown; type: string }) => {
    if (!event.originalEvent) return;
    diving = false;
    if (event.type === "dragstart") following = false;
    if (!spinning) return;
    spinning = false;
    options.onGrab();
  };
  map.on("dragstart", grab);
  map.on("rotatestart", grab);
  map.on("pitchstart", grab);

  map.once("load", () => {
    map.addLayer(layer);
    setVehicles(options.vehicles);
    for (const base of BASES) addPlace(`Base ${base.name}`, "base", base.latitude, base.longitude);
    for (const team of options.plan)
      for (const work of team.works)
        if (work.latitude !== null && work.longitude !== null && !work.suspect)
          addPlace(`Obra · ${team.prefix}`, "work", work.latitude, work.longitude);
    if (container.clientWidth < 640) {
      const credits = container.querySelector(".maplibregl-ctrl-attrib");
      credits?.classList.remove("maplibregl-compact-show");
      credits?.removeAttribute("open");
    }
    options.onReady();
    if (!motionless) {
      map.easeTo({ zoom, pitch: PITCH, bearing: start + 50, duration: DIVE_MS, easing: (t) => 1 - (1 - t) ** 4 });
      map.once("moveend", () => (diving = false));
      frame = window.requestAnimationFrame(tick);
    }
  });

  return {
    setVehicles: (vehicles: readonly Vehicle[]) => {
      if (map.getLayer("fleet-3d")) setVehicles(vehicles);
    },
    setSpin: (value: boolean) => {
      spinning = value;
      // Voltar a girar também volta a acompanhar o veículo.
      if (value) following = Boolean(followId);
    },
    close: () => {
      window.cancelAnimationFrame(frame);
      overlay.remove();
      renderer?.dispose();
      map.remove();
    }
  };
}
export type Preview = NonNullable<Awaited<ReturnType<typeof openPreview>>>;
