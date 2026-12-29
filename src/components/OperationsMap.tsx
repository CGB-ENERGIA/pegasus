import { useEffect, useRef, useState, type MutableRefObject, Suspense, lazy, useCallback } from "react";
import maplibregl, { LngLatBounds, type ExpressionSpecification, type GeoJSONSource, type Map } from "maplibre-gl";
import { MapRuler, type RulerMark } from "./MapRuler";
import { MapContextMenu, type MapSpot } from "./MapContextMenu";
import { describePlace } from "../map/preview/nearby";
import { ALERT_BLINK_MS, ALERT_BLINK_LEVELS, ALERT_RED, ALERT_RING, alertOpacityExpression, blinkLevel, hasLostSignal } from "../map/vehicle-alert";
import { createGlider, type Glider, type MotionEvent, type Pose } from "../map/glide";
import { serveVehicleIcons, vehicleIcon, vehicleSize } from "../map/vehicle-icon";
import { shapeOf } from "../map/vehicle-shape";
import { momentOf, signalAge } from "../map/signal-age";
import { TRAIL_PULSE, trailFeatures, trailGradient } from "../map/trail";
import { paintStreets } from "../map/street-map";
import { fleetFrame } from "../map/fleet-frame";
import { GROUP_INK, groupIcon, serveGroupIcons } from "../map/group-icon";
import { BASE_COUNT_OFFSET, NEAR_COUNT_OFFSET, STATE_COLORS, STATE_LABELS, FLEET_STATES, groupVehicles, splitZoom, type FleetGroup, type FleetSpot, type FleetState } from "../map/vehicle-groups";
import { applyBasemap, BASEMAPS, mapSurface, type BasemapId, type MapSurface } from "../map/basemaps";
import { applyMapTheme, paintThemeFor } from "../map/map-theme";
import type { Theme } from "../theme/theme";
import { distanceMeters } from "../map/fuel";
import { vehicleMoved } from "../map/movement";
import { pointAtPlayback, readableRoute, routeBetween } from "../map/playback";
import { pickedStops, pointCard } from "../map/map-point";
import { baseMarkers, baseStopDots, nearestBase, type Base } from "../map/bases";
import { circle, planFeatures, planSwirls } from "../map/plan-areas";
import { ICON_SIZE, tornadoImage, TORNADO_FRAME_MS } from "../map/tornado";
import type { Coordinate, FuelStation, Hotel, StopPoint, TeamPlan, Vehicle } from "../types";

/** Um dia de uma mesma equipe, desenhado em cor própria na comparação de dias. */
export interface CompareLayer {
  day: string;
  color: string;
  route: Coordinate[];
  /** `at`, `title` e `detail` só nas paradas: são o que o balão mostra e o que o clique devolve. */
  points: Array<{ latitude: number; longitude: number; kind: "wake" | "bed" | "stop" | "meal" | "mark"; label: string; at?: number; title?: string; detail?: string }>;
}

interface OperationsMapProps {
  vehicles: Vehicle[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  playbackRoute?: Coordinate[];
  playbackStops?: StopPoint[];
  /** Paradas de 5 a 14 min no caminho: bolinhas cinza, sem número. */
  briefStops?: StopPoint[];
  playbackProgress?: number;
  playbackProgressRef?: MutableRefObject<number>;
  playing?: boolean;
  /** Reprodução em andamento, mesmo pausada: o carro fica no ponto escolhido. */
  replaying?: boolean;
  basemap?: BasemapId;
  theme?: Theme;
  fuelStations?: FuelStation[];
  hotels?: Hotel[];
  /** Bases da empresa a desenhar; vazio = camada desligada. */
  bases?: Base[];
  /** Programação do SGPO por equipe: pinos numerados e linha tracejada na ordem do dia. */
  plan?: TeamPlan[];
  /** Quando definido, veículos fora do conjunto ficam esmaecidos e sem rótulo. */
  highlightIds?: ReadonlySet<string> | null;
  /** Deslocamentos do almoço: linhas tracejadas âmbar sob os marcadores. */
  lunchTrips?: Coordinate[][];
  /** Comparação de dias: um traçado por dia, cada um na sua cor. `key` muda quando a escolha muda. */
  compare?: { key: string; days: CompareLayer[]; /** Um dia só, com o carro refazendo o `playbackRoute`. */ replay?: boolean; /** Trecho marcado na reprodução, de 0 a 1: o resto do dia quase some. */ cut?: readonly [number, number] | null } | null;
  /** Clique numa parada da comparação: o dia e o começo dela. */
  onCompareStop?: (day: string, at: number) => void;
  /** Clique num ponto do percurso, para a reprodução ir até ele. */
  onPickStop?: (stop: StopPoint) => void;
  /** Quando muda, o mapa se ajusta aos veículos com coordenadas válidas. */
  fitKey?: string;
  /** Local programado escolhido na lista: destaque no mapa e enquadramento junto com o veículo. */
  focus?: { latitude: number; longitude: number; label: string; close?: boolean; /** Horário do ponto da comparação: é o que se escreve no mapa. */ time?: string; key?: number; /** Há um painel ocupando a direita (no celular, a parte de baixo). */ beside?: boolean; /** Ponto do percurso: a janela dele abre junto. */ stop?: StopPoint } | null;
  /** Dia do histórico mostrado; null no ao vivo. */
  day?: string | null;
}

const NO_BRIEF_STOPS: StopPoint[] = [];

function validCoordinate(latitude: number, longitude: number) {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180 &&
    !(latitude === 0 && longitude === 0)
  );
}

type LineFeature = {
  type: "Feature";
  properties: Record<string, string | number>;
  geometry: { type: "LineString"; coordinates: Array<[number, number]> };
};

type TracePoint = {
  longitude: number;
  latitude: number;
  gapBefore?: boolean;
};

/** Trajeto na ordem temporal. Salto de GPS abre um trecho novo. */
function continuousTraceFeatures(points: TracePoint[]): LineFeature[] {
  const features: LineFeature[] = [];
  let coordinates: Array<[number, number]> = [];

  const flush = () => {
    if (coordinates.length >= 2) {
      features.push({
        type: "Feature",
        properties: { kind: "drive" },
        geometry: { type: "LineString", coordinates }
      });
    }
    coordinates = [];
  };

  for (const point of points) {
    if (!validCoordinate(point.latitude, point.longitude)) continue;
    const coordinate: [number, number] = [point.longitude, point.latitude];
    if (point.gapBefore && coordinates.length) {
      flush();
    }
    coordinates.push(coordinate);
  }
  flush();
  return features;
}

function jumpTraceFeatures(points: TracePoint[]): LineFeature[] {
  const features: LineFeature[] = [];
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const point = points[index];
    if (!point.gapBefore) continue;
    if (
      !validCoordinate(previous.latitude, previous.longitude) ||
      !validCoordinate(point.latitude, point.longitude)
    ) {
      continue;
    }
    features.push({
      type: "Feature",
      properties: { kind: "jump" },
      geometry: {
        type: "LineString",
        coordinates: [
          [previous.longitude, previous.latitude],
          [point.longitude, point.latitude]
        ]
      }
    });
  }
  return features;
}

function stopDurationLabel(stop: StopPoint) {
  if (stop.workshop && !stop.meal) {
    return `Oficina · ${stop.durationMinutes >= 60 ? `${(stop.durationMinutes / 60).toFixed(1)} h` : `${stop.durationMinutes} min`}`;
  }
  if (stop.rest) return "Descanso";
  if (stop.meal) {
    return `Almoço · ${
      stop.durationMinutes >= 60
        ? `${(stop.durationMinutes / 60).toFixed(1)} h`
        : `${stop.durationMinutes} min`
    }`;
  }
  if (stop.support) {
    return `Ponto de apoio · ${
      stop.durationMinutes >= 60
        ? `${(stop.durationMinutes / 60).toFixed(1)} h`
        : `${stop.durationMinutes} min`
    }`;
  }
  if (stop.plan) {
    return `${stop.plan.inside ? "Na programação" : "Fora da programação"} · ${
      stop.durationMinutes >= 60
        ? `${(stop.durationMinutes / 60).toFixed(1)} h`
        : `${stop.durationMinutes} min`
    }`;
  }
  if (stop.baseName) {
    return `Base · ${
      stop.durationMinutes >= 60
        ? `${(stop.durationMinutes / 60).toFixed(1)} h`
        : `${stop.durationMinutes} min`
    }`;
  }
  if (stop.isFuelStop) {
    return `Posto · ${
      stop.durationMinutes >= 60
        ? `${(stop.durationMinutes / 60).toFixed(1)} h`
        : `${stop.durationMinutes} min`
    }`;
  }
  if (stop.isHotelStop) {
    return `Hotel · ${
      stop.durationMinutes >= 60
        ? `${(stop.durationMinutes / 60).toFixed(1)} h`
        : `${stop.durationMinutes} min`
    }`;
  }
  if (stop.kind === "start") {
    return stop.durationMinutes >= 15
      ? `Início · ${
          stop.durationMinutes >= 60
            ? `${(stop.durationMinutes / 60).toFixed(1)} h`
            : `${stop.durationMinutes} min`
        }`
      : "Início";
  }
  if (stop.kind === "end" && stop.lastSignal) return "Último sinal";
  if (stop.kind === "end") {
    return stop.durationMinutes >= 15
      ? `Fim · ${
          stop.durationMinutes >= 60
            ? `${(stop.durationMinutes / 60).toFixed(1)} h`
            : `${stop.durationMinutes} min`
        }`
      : "Fim";
  }
  if (stop.kind === "jump") {
    const km = ((stop.jumpMeters ?? 0) / 1000).toLocaleString("pt-BR", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1
    });
    return `Salto · ${km} km`;
  }
  if (stop.anchor) {
    return stop.title;
  }
  if (stop.durationMinutes > 0) {
    return stop.durationMinutes >= 60
      ? `${(stop.durationMinutes / 60).toFixed(1)} h`
      : `${stop.durationMinutes} min`;
  }
  return stop.title;
}

/**
 * Paradas do overview: âncoras (início/fim) nunca somem por proximidade.
 * Intermediárias deduplicam em 80 m; no mapa limitamos às mais longas.
 */
function meaningfulStops(stops: StopPoint[], mapBudget = 6) {
  const ranked = [...stops]
    .filter(
      (stop) =>
        validCoordinate(stop.latitude, stop.longitude) &&
        (stop.kind === "start" ||
          stop.kind === "end" ||
          stop.kind === "jump" ||
          stop.anchor ||
          stop.isFuelStop ||
          stop.isHotelStop ||
          stop.durationMinutes >= 15)
    )
    .sort((a, b) => a.timestamp - b.timestamp);

  const unique: StopPoint[] = [];
  for (const stop of ranked) {
    if (stop.kind === "start" || stop.kind === "end" || stop.kind === "jump" || stop.anchor) {
      unique.push(stop);
      continue;
    }

    const near = unique.find(
      (item) =>
        item.kind !== "start" &&
        item.kind !== "end" &&
        item.kind !== "jump" &&
        !item.anchor &&
        // O pernoite não se junta com uma parada de trabalho no mesmo lugar (ex.: almoço no hotel).
        Boolean(item.rest) === Boolean(stop.rest) &&
        distanceMeters(item.latitude, item.longitude, stop.latitude, stop.longitude) < 80
    );
    if (!near) {
      unique.push(stop);
      continue;
    }

    // Duas paradas no mesmo lugar viram um marcador só, com os dois números.
    const pointLabel = [near.pointLabel, stop.pointLabel].filter(Boolean).join("·") || undefined;
    // Almoço junto com serviço no mesmo lugar não pode rotular o marcador inteiro de almoço.
    const meal = Boolean(near.meal && stop.meal);
    if (
      (stop.isFuelStop || stop.isHotelStop) &&
      !(near.isFuelStop || near.isHotelStop)
    ) {
      unique[unique.indexOf(near)] = { ...stop, pointLabel, meal };
    } else if (stop.durationMinutes > near.durationMinutes) {
      unique[unique.indexOf(near)] = { ...stop, index: near.index, pointLabel, meal };
    } else {
      unique[unique.indexOf(near)] = { ...near, pointLabel, meal };
    }
  }

  let capped = unique;
  if (unique.length > mapBudget) {
    const rankedMiddle = unique
      .filter(
        (stop) =>
          stop.kind !== "start" &&
          stop.kind !== "end" &&
          stop.kind !== "jump" &&
          !stop.anchor
      )
      .sort((a, b) => {
        const rank = (stop: StopPoint) =>
          (stop.isFuelStop || stop.isHotelStop ? 10_000 : 0) + stop.durationMinutes;
        return rank(b) - rank(a);
      });
    const anchors = unique.filter(
      (stop) =>
        stop.kind === "start" || stop.kind === "end" || stop.kind === "jump" || stop.anchor
    );
    const keepMiddle = rankedMiddle.slice(0, Math.max(0, mapBudget - anchors.length));
    const keepIds = new Set(keepMiddle.map((stop) => `${stop.timestamp}:${stop.latitude}`));
    capped = unique.filter(
      (stop) =>
        stop.kind === "start" ||
        stop.kind === "end" ||
        stop.kind === "jump" ||
        Boolean(stop.anchor) ||
        keepIds.has(`${stop.timestamp}:${stop.latitude}`)
    );
  }

  // Ida e volta no mesmo ponto: desloca o marcador posterior para não empilhar.
  return capped.map((stop, index) => {
    const previous = capped
      .slice(0, index)
      .filter(
        (item) =>
          distanceMeters(item.latitude, item.longitude, stop.latitude, stop.longitude) < 55
      );
    if (!previous.length) return stop;
    const nudge = 0.00042 * previous.length;
    return {
      ...stop,
      latitude: stop.latitude + nudge,
      longitude: stop.longitude + nudge * 0.7
    };
  });
}

function journeyFeatures(stops: StopPoint[]): LineFeature[] {
  const features: LineFeature[] = [];
  for (let index = 0; index + 1 < stops.length; index += 1) {
    const from = stops[index];
    const to = stops[index + 1];
    if (
      !validCoordinate(from.latitude, from.longitude) ||
      !validCoordinate(to.latitude, to.longitude)
    ) {
      continue;
    }
    features.push({
      type: "Feature",
      properties: { kind: "journey", from: index + 1, to: index + 2 },
      geometry: {
        type: "LineString",
        coordinates: [
          [from.longitude, from.latitude],
          [to.longitude, to.latitude]
        ]
      }
    });
  }
  return features;
}

function applyRoutePaint(map: Map) {
  if (map.getLayer("route-shadow")) {
    map.setPaintProperty("route-shadow", "line-width", 7);
    map.setPaintProperty("route-shadow", "line-opacity", 0.42);
  }
  if (map.getLayer("routes")) {
    map.setPaintProperty("routes", "line-color", "#8fd4de");
    map.setPaintProperty("routes", "line-width", 3.4);
    map.setPaintProperty("routes", "line-opacity", 0.82);
  }
  if (map.getLayer("stop-labels")) {
    map.setLayoutProperty("stop-labels", "text-allow-overlap", false);
    map.setLayoutProperty("stop-labels", "text-ignore-placement", false);
    map.setLayoutProperty("stop-labels", "text-optional", true);
  }
}

function nearbyPlaces<T extends { latitude: number; longitude: number }>(
  places: T[],
  anchors: Array<{ latitude: number; longitude: number }>,
  radiusMeters: number
) {
  if (!anchors.length) return [] as T[];
  return places.filter((place) =>
    anchors.some(
      (anchor) =>
        distanceMeters(place.latitude, place.longitude, anchor.latitude, anchor.longitude) <=
        radiusMeters
    )
  );
}

function createFuelPumpImage() {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return null;

  context.clearRect(0, 0, size, size);

  // base pin
  context.beginPath();
  context.arc(32, 28, 22, 0, Math.PI * 2);
  context.fillStyle = "#201c1d";
  context.fill();
  context.lineWidth = 3;
  context.strokeStyle = "#f5f4f4";
  context.stroke();

  // pump body
  context.fillStyle = "#79b889";
  context.fillRect(20, 18, 16, 22);
  context.fillStyle = "#f5f4f4";
  context.fillRect(22, 20, 12, 8);

  // hose
  context.strokeStyle = "#79b889";
  context.lineWidth = 3;
  context.lineCap = "round";
  context.beginPath();
  context.moveTo(36, 24);
  context.quadraticCurveTo(46, 20, 46, 32);
  context.quadraticCurveTo(46, 40, 40, 40);
  context.stroke();

  // nozzle
  context.fillStyle = "#f2c94c";
  context.fillRect(38, 38, 8, 4);

  // base
  context.fillStyle = "#79b889";
  context.fillRect(18, 40, 20, 4);

  return context.getImageData(0, 0, size, size);
}

function createHotelImage() {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return null;

  context.clearRect(0, 0, size, size);

  context.beginPath();
  context.arc(32, 28, 22, 0, Math.PI * 2);
  context.fillStyle = "#231f20";
  context.fill();
  context.lineWidth = 3;
  context.strokeStyle = "#f5f4f4";
  context.stroke();

  // bed / hotel mark
  context.fillStyle = "#c9a46a";
  context.fillRect(18, 24, 28, 12);
  context.fillStyle = "#f5f4f4";
  context.fillRect(20, 20, 10, 8);
  context.fillStyle = "#c9a46a";
  context.fillRect(18, 36, 28, 3);

  return context.getImageData(0, 0, size, size);
}

/** Pino de galpão: marca as bases da empresa e as paradas feitas nelas. */
function createBasePinImage() {
  const width = 96;
  const height = 120;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;

  const cx = 48;
  const cy = 44;
  const radius = 38;
  const tip = 115;
  // Ângulo em que as laterais do pino saem do círculo em direção à ponta.
  const spread = Math.acos(radius / (tip - cy));
  context.beginPath();
  context.arc(cx, cy, radius, Math.PI / 2 + spread, Math.PI / 2 - spread);
  context.lineTo(cx, tip);
  context.closePath();
  // Aro claro por fora e vinho por dentro: lê no mapa de dia, no de noite e no satélite.
  context.lineJoin = "round";
  context.lineWidth = 9;
  context.strokeStyle = "#ffffff";
  context.stroke();
  context.fillStyle = "#161113";
  context.fill();
  context.lineWidth = 4.5;
  context.strokeStyle = "#b82054";
  context.stroke();

  context.strokeStyle = "#ffffff";
  context.lineWidth = 5.5;
  context.lineCap = "round";
  context.beginPath();
  context.moveTo(cx - 21, cy + 19);
  context.lineTo(cx - 21, cy - 8);
  context.lineTo(cx, cy - 22);
  context.lineTo(cx + 21, cy - 8);
  context.lineTo(cx + 21, cy + 19);
  context.moveTo(cx - 10, cy + 19);
  context.lineTo(cx - 10, cy - 1);
  context.lineTo(cx + 10, cy - 1);
  context.lineTo(cx + 10, cy + 19);
  context.moveTo(cx - 10, cy + 9);
  context.lineTo(cx + 10, cy + 9);
  context.stroke();

  return context.getImageData(0, 0, width, height);
}

async function ensureBasePinIcon(map: Map) {
  if (map.hasImage("base-pin")) return;
  const image = createBasePinImage();
  if (!image) return;
  map.addImage("base-pin", image, { pixelRatio: 2 });
}

async function ensureFuelIcon(map: Map) {
  if (map.hasImage("fuel-pump")) return;
  const image = createFuelPumpImage();
  if (!image) return;
  map.addImage("fuel-pump", image, { pixelRatio: 2 });
}

async function ensureHotelIcon(map: Map) {
  if (map.hasImage("hotel-bed")) return;
  const image = createHotelImage();
  if (!image) return;
  map.addImage("hotel-bed", image, { pixelRatio: 2 });
}

/** Triângulo de alerta só de contorno vermelho (sem preenchimento, fundo transparente), com aro branco fino para ler no mapa escuro e no satélite. */
function createAlertImage() {
  const size = 48;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return null;

  context.clearRect(0, 0, size, size);
  const triangle = () => {
    context.beginPath();
    context.moveTo(24, 6);
    context.lineTo(42, 38);
    context.lineTo(6, 38);
    context.closePath();
  };
  const exclamation = (grow: number) => {
    context.beginPath();
    context.roundRect(21.8 - grow, 16 - grow, 4.4 + grow * 2, 10 + grow * 2, 2.2 + grow);
    context.fill();
    context.beginPath();
    context.arc(24, 31.4, 2.3 + grow, 0, Math.PI * 2);
    context.fill();
  };
  context.lineJoin = "round";
  // Aro branco por baixo, depois o traço vermelho.
  triangle();
  context.lineWidth = 8;
  context.strokeStyle = "rgba(255, 255, 255, 0.92)";
  context.stroke();
  context.fillStyle = "rgba(255, 255, 255, 0.92)";
  exclamation(1.7);
  triangle();
  context.lineWidth = 4.2;
  context.strokeStyle = ALERT_RED;
  context.stroke();
  context.fillStyle = ALERT_RED;
  exclamation(0);

  return context.getImageData(0, 0, size, size);
}

const SWIRL_MIN_ZOOM = 8.5;
const calmMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function ensureTornado(map: Map, surface: () => MapSurface) {
  if (map.hasImage("plan-tornado")) return;
  const image = tornadoImage(() => surface() !== "light", calmMotion);
  if (image) map.addImage("plan-tornado", image);
}

async function ensureAlertIcon(map: Map) {
  if (map.hasImage("alert-triangle")) return;
  const image = createAlertImage();
  if (!image) return;
  map.addImage("alert-triangle", image, { pixelRatio: 2 });
}

function headingBetween(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number }
) {
  const lat1 = (from.latitude * Math.PI) / 180;
  const lat2 = (to.latitude * Math.PI) / 180;
  const delta = ((to.longitude - from.longitude) * Math.PI) / 180;
  const y = Math.sin(delta) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(delta);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);
}

const MAP_TEXT_FONTS = ["Open Sans Regular", "Open Sans Bold"] as [string, string];
/** Quantos dias cabem na comparação, um por faixa. */
export const COMPARE_SLOTS = 6;

/** Desloca a contagem para o seu lado do pino: à direita quem está na base, à esquerda quem só está por perto. */
const besidePin = (place: (offset: { x: number; y: number }) => [number, number]) =>
  [
    "match",
    ["get", "side"],
    "base",
    ["literal", place(BASE_COUNT_OFFSET)],
    "near",
    ["literal", place(NEAR_COUNT_OFFSET)],
    ["literal", place({ x: 0, y: 0 })]
  ] as unknown as ExpressionSpecification;

async function installOperationalLayers(map: Map, surface: () => MapSurface) {
  if (!map.isStyleLoaded()) {
    await new Promise<void>((resolve) => {
      map.once("style.load", () => resolve());
    });
  }

  try {
    await ensureFuelIcon(map);
  } catch {
    // Ícone de posto é opcional — a frota não pode depender disso.
  }

  try {
    await ensureHotelIcon(map);
  } catch {
    // Ícone de hotel é opcional.
  }

  try {
    await ensureBasePinIcon(map);
  } catch {
    // Pino de base é opcional.
  }

  try {
    await ensureAlertIcon(map);
  } catch {
    // O alerta de sem comunicação é um complemento: a frota não depende dele.
  }

  try {
    ensureTornado(map, surface);
  } catch {
    // O redemoinho é enfeite: sem ele fica o círculo da obra.
  }

  if (map.getLayer("vehicle-points")?.type === "circle") map.removeLayer("vehicle-points");
  if (map.getLayer("playback-point")?.type === "circle") map.removeLayer("playback-point");

  const empty = { type: "FeatureCollection" as const, features: [] };
  const plainSources = [
    "routes",
    "route-jumps",
    "journey",
    "route-played",
    "stops",
    "fuel",
    "hotels",
    "bases",
    "base-areas",
    "base-stops",
    "brief-stops",
    "plan-areas",
    "plan-swirls",
    "plan-points",
    "focus",
    "lunch",
    "compare-lines",
    "compare-points",
    "playback"
  ] as const;
  for (const source of plainSources) {
    if (!map.getSource(source)) {
      map.addSource(source, { type: "geojson", data: empty });
    }
  }
  // Migra mapa antigo com cluster → marcadores individuais.
  if (map.getLayer("vehicle-clusters") || map.getLayer("vehicle-cluster-count")) {
    for (const id of ["vehicle-clusters", "vehicle-cluster-count", "vehicle-halo", "vehicle-points"]) {
      if (map.getLayer(id)) map.removeLayer(id);
    }
    if (map.getSource("vehicles")) map.removeSource("vehicles");
  }
  if (!map.getSource("vehicle-trails")) {
    // lineMetrics: sem ele o MapLibre não sabe em que ponto da linha está, e a luz não tem começo nem fim.
    map.addSource("vehicle-trails", { type: "geojson", data: empty, lineMetrics: true });
  }
  if (!map.getSource("vehicle-motion")) {
    map.addSource("vehicle-motion", { type: "geojson", data: empty });
  }
  if (!map.getSource("vehicle-groups")) {
    map.addSource("vehicle-groups", { type: "geojson", data: empty });
  }
  if (!map.getSource("vehicles")) {
    // promoteId: o deslize atualiza só os carros que andaram, pelo id.
    map.addSource("vehicles", { type: "geojson", data: empty, promoteId: "id" });
  }

  const add = (layer: maplibregl.AddLayerObject) => {
    if (map.getLayer(layer.id)) return;
    try {
      map.addLayer(layer);
    } catch (error) {
      console.warn(`[map] falha ao adicionar camada ${layer.id}`, error);
    }
  };

  // Comparação de dias: cada dia numa faixa (deslocada alguns pixels) para o que se repete aparecer lado a lado.
  for (let index = 0; index < COMPARE_SLOTS; index += 1) {
    add({
      id: `compare-line-${index}`,
      type: "line",
      source: "compare-lines",
      filter: ["==", ["get", "i"], index],
      paint: {
        "line-color": ["get", "color"],
        "line-width": 3,
        // Na reprodução, o dia inteiro fica ao fundo e o trecho já feito acende por cima.
        "line-opacity": ["coalesce", ["get", "opacity"], 0.95],
        "line-offset": (index - (COMPARE_SLOTS - 1) / 2) * 3.6
      },
      layout: { "line-cap": "round", "line-join": "round" }
    });
  }
  add({
    id: "compare-stops",
    type: "circle",
    source: "compare-points",
    filter: ["==", ["get", "kind"], "stop"],
    paint: {
      "circle-radius": 4,
      "circle-color": ["get", "color"],
      "circle-stroke-color": "#121010",
      "circle-stroke-width": 1.2
    }
  });
  // Almoço: o mesmo ponto, vazado.
  add({
    id: "compare-meals",
    type: "circle",
    source: "compare-points",
    filter: ["==", ["get", "kind"], "meal"],
    paint: { "circle-radius": 4.5, "circle-color": "#ffffff", "circle-stroke-color": ["get", "color"], "circle-stroke-width": 2.6 }
  });
  // Alvo do mouse e do dedo, maior que o desenho.
  add({
    id: "compare-stop-hit",
    type: "circle",
    source: "compare-points",
    filter: ["in", ["get", "kind"], ["literal", ["stop", "meal"]]],
    paint: { "circle-radius": 13, "circle-color": "#000000", "circle-opacity": 0.001 }
  });
  add({
    id: "compare-ends",
    type: "circle",
    source: "compare-points",
    filter: ["in", ["get", "kind"], ["literal", ["wake", "bed", "mark"]]],
    paint: {
      "circle-radius": ["match", ["get", "kind"], "bed", 8, 6],
      "circle-color": ["match", ["get", "kind"], "bed", ["get", "color"], "#121010"],
      "circle-stroke-color": ["match", ["get", "kind"], "bed", "#ffffff", ["get", "color"]],
      "circle-stroke-width": 2.4
    }
  });
  add({
    id: "compare-labels",
    type: "symbol",
    source: "compare-points",
    filter: ["!=", ["get", "label"], ""],
    layout: {
      "text-field": ["get", "label"],
      "text-font": MAP_TEXT_FONTS,
      "text-size": 11,
      "text-offset": [0, 1.5],
      "text-anchor": "top",
      "text-allow-overlap": false
    },
    paint: {
      "text-color": "#f4efef",
      "text-halo-color": "#121010",
      "text-halo-width": 1.6
    }
  });
  add({
    id: "lunch-lines",
    type: "line",
    source: "lunch",
    paint: {
      "line-color": "#f2c94c",
      "line-width": 3,
      "line-opacity": 0.85,
      "line-dasharray": [2, 1.4]
    },
    layout: { "line-cap": "round", "line-join": "round" }
  });
  add({
    id: "route-shadow",
    type: "line",
    source: "routes",
    paint: {
      "line-color": "#110e0f",
      "line-width": 7,
      "line-opacity": 0.42,
      "line-blur": 0.3
    },
    layout: { "line-cap": "round", "line-join": "round" }
  });
  add({
    id: "routes",
    type: "line",
    source: "routes",
    paint: {
      "line-color": "#8fd4de",
      "line-width": 3.4,
      "line-opacity": 0.82
    },
    layout: { "line-cap": "round", "line-join": "round" }
  });
  add({
    id: "route-jumps",
    type: "line",
    source: "route-jumps",
    paint: {
      "line-color": "#df735f",
      "line-width": 2.2,
      "line-opacity": 0.9,
      "line-dasharray": [1.4, 1.8]
    },
    layout: { "line-cap": "round", "line-join": "round" }
  });
  add({
    id: "journey-shadow",
    type: "line",
    source: "journey",
    paint: {
      "line-color": "#110e0f",
      "line-width": 8,
      "line-opacity": 0.45,
      "line-blur": 0.4
    },
    layout: { "line-cap": "round", "line-join": "round" }
  });
  add({
    id: "journey",
    type: "line",
    source: "journey",
    paint: {
      "line-color": "#e0627f",
      "line-width": 3.2,
      "line-opacity": 0.88,
      "line-dasharray": [1.2, 1.6]
    },
    layout: { "line-cap": "round", "line-join": "round" }
  });
  add({
    id: "journey-arrows",
    type: "symbol",
    source: "journey",
    layout: {
      "symbol-placement": "line-center",
      "text-field": "▶",
      "text-size": 12,
      "text-allow-overlap": true,
      "text-ignore-placement": true,
      "text-rotation-alignment": "map",
      "text-keep-upright": false
    },
    paint: {
      "text-color": "#f4a4b8",
      "text-halo-color": "#121010",
      "text-halo-width": 1.2
    }
  });
  add({
    id: "route-played-glow",
    type: "line",
    source: "route-played",
    paint: {
      "line-color": ["coalesce", ["get", "color"], "#61c3d0"],
      "line-width": 7,
      "line-opacity": 0.22,
      "line-blur": 1
    },
    layout: { "line-cap": "round", "line-join": "round" }
  });
  add({
    id: "route-played",
    type: "line",
    source: "route-played",
    paint: {
      "line-color": ["coalesce", ["get", "color"], "#61c3d0"],
      "line-width": 3.5,
      "line-opacity": 0.9
    },
    layout: { "line-cap": "round", "line-join": "round" }
  });
  add({
    id: "fuel-halos",
    type: "circle",
    source: "fuel",
    paint: {
      "circle-radius": 12,
      "circle-color": "rgba(121, 184, 137, 0.18)"
    }
  });
  add({
    id: "fuel-points",
    type: "symbol",
    source: "fuel",
    layout: {
      "icon-image": "fuel-pump",
      "icon-size": 0.78,
      "icon-allow-overlap": false,
      "icon-ignore-placement": false,
      "text-field": ["step", ["zoom"], "", 12, ["get", "name"]],
      "text-size": 10,
      "text-font": MAP_TEXT_FONTS,
      "text-offset": [0, 1.55],
      "text-anchor": "top",
      "text-max-width": 9,
      "text-optional": true
    },
    paint: {
      "text-color": "#e8f3ea",
      "text-halo-color": "#121010",
      "text-halo-width": 1.3
    }
  });
  add({
    id: "hotel-halos",
    type: "circle",
    source: "hotels",
    paint: {
      "circle-radius": 12,
      "circle-color": "rgba(201, 164, 106, 0.18)"
    }
  });
  add({
    id: "hotel-points",
    type: "symbol",
    source: "hotels",
    layout: {
      "icon-image": "hotel-bed",
      "icon-size": 0.78,
      "icon-allow-overlap": false,
      "icon-ignore-placement": false,
      "text-field": ["step", ["zoom"], "", 12, ["get", "name"]],
      "text-size": 10,
      "text-font": MAP_TEXT_FONTS,
      "text-offset": [0, 1.55],
      "text-anchor": "top",
      "text-max-width": 9,
      "text-optional": true
    },
    paint: {
      "text-color": "#f3ead8",
      "text-halo-color": "#121010",
      "text-halo-width": 1.3
    }
  });
  add({
    id: "base-areas",
    type: "fill",
    source: "base-areas",
    paint: { "fill-color": "#8e8285", "fill-opacity": 0.24 }
  });
  add({
    id: "base-areas-outline",
    type: "line",
    source: "base-areas",
    paint: { "line-color": "#b0abac", "line-width": 2, "line-opacity": 0.9 }
  });
  add({
    id: "base-pins",
    type: "symbol",
    source: "bases",
    layout: {
      "icon-image": "base-pin",
      "icon-size": 0.8,
      "icon-anchor": "bottom",
      "icon-allow-overlap": true,
      "text-field": ["get", "label"],
      "text-size": 12,
      "text-font": MAP_TEXT_FONTS,
      "text-offset": [0, 0.35],
      "text-anchor": "top",
      "text-max-width": 14,
      // O nome da base é referência: aparece sempre e os nomes do mapa cedem o lugar. Muito de longe, só se couber.
      "text-optional": true,
      "text-allow-overlap": ["step", ["zoom"], false, 6.8, true]
    },
    paint: {
      "text-color": "#f4efef",
      "text-halo-color": "#121010",
      "text-halo-width": 1.5
    }
  });
  add({
    id: "plan-areas",
    type: "fill",
    source: "plan-areas",
    paint: {
      "fill-color": "#b82054",
      "fill-opacity": ["case", ["==", ["get", "selected"], 1], 0.22, 0.13]
    }
  });
  // Longe demais o círculo tem poucos pixels: o redemoinho só entra quando dá para ver.
  add({
    id: "plan-swirls",
    type: "symbol",
    source: "plan-swirls",
    minzoom: SWIRL_MIN_ZOOM,
    layout: {
      "icon-image": "plan-tornado",
      "icon-size": ICON_SIZE,
      "icon-pitch-alignment": "map",
      "icon-rotation-alignment": "map",
      "icon-allow-overlap": true,
      "icon-ignore-placement": true
    }
  });
  add({
    id: "plan-areas-outline",
    type: "line",
    source: "plan-areas",
    filter: ["!=", ["get", "estimated"], 1],
    paint: {
      "line-color": "#e0627f",
      "line-width": ["case", ["==", ["get", "selected"], 1], 2, 1],
      "line-opacity": ["case", ["==", ["get", "selected"], 1], 0.95, 0.55]
    }
  });
  // Local estimado: o contorno tracejado diz que o ponto não veio do SGPO.
  add({
    id: "plan-areas-estimated",
    type: "line",
    source: "plan-areas",
    filter: ["==", ["get", "estimated"], 1],
    paint: { "line-color": "#e0627f", "line-width": 2, "line-dasharray": [3, 2.5] }
  });
  add({
    id: "plan-points",
    type: "circle",
    source: "plan-points",
    paint: {
      "circle-radius": ["case", ["==", ["get", "selected"], 1], 10, 8],
      "circle-color": "#b82054",
      "circle-opacity": ["case", ["==", ["get", "selected"], 1], 1, 0.75],
      "circle-stroke-width": 1.5,
      "circle-stroke-color": "#f5f4f4"
    }
  });
  add({
    id: "plan-labels",
    type: "symbol",
    source: "plan-points",
    layout: {
      "text-field": ["to-string", ["get", "order"]],
      "text-size": ["case", ["==", ["get", "selected"], 1], 12, 10],
      "text-font": MAP_TEXT_FONTS,
      "text-allow-overlap": true,
      "text-ignore-placement": true
    },
    paint: { "text-color": "#ffffff" }
  });
  add({
    id: "focus-halo",
    type: "circle",
    source: "focus",
    paint: {
      "circle-radius": 20,
      "circle-color": "rgba(224, 98, 127, 0.22)",
      "circle-stroke-width": 2.5,
      "circle-stroke-color": "#e0627f"
    }
  });
  // O carro naquele horário: um ponto cheio no meio do anel.
  add({
    id: "focus-core",
    type: "circle",
    source: "focus",
    filter: ["==", ["get", "core"], true],
    paint: { "circle-radius": 7, "circle-color": "#b82054", "circle-stroke-width": 2.5, "circle-stroke-color": "#ffffff" }
  });
  add({
    id: "focus-label",
    type: "symbol",
    source: "focus",
    layout: {
      "text-field": ["get", "label"],
      "text-size": ["case", ["==", ["get", "core"], true], 15, 11],
      "text-font": MAP_TEXT_FONTS,
      "text-offset": ["case", ["==", ["get", "core"], true], ["literal", [0, 1.6]], ["literal", [0, -2.2]]],
      "text-anchor": ["case", ["==", ["get", "core"], true], "top", "bottom"],
      "text-allow-overlap": true
    },
    paint: { "text-color": "#f3ead8", "text-halo-color": "#121010", "text-halo-width": 1.6 }
  });
  // Paradas curtas: menores e sem número, por baixo dos pontos do dia.
  add({
    id: "brief-stop-dots",
    type: "circle",
    source: "brief-stops",
    paint: { "circle-radius": 5, "circle-color": "#a39b9d", "circle-stroke-width": 1.5, "circle-stroke-color": "#f5f4f4" }
  });
  add({
    id: "brief-stop-hit",
    type: "circle",
    source: "brief-stops",
    paint: { "circle-radius": 14, "circle-opacity": 0 }
  });
  add({
    id: "stop-halos",
    type: "circle",
    source: "stops",
    filter: ["!=", ["get", "isBase"], true],
    paint: {
      "circle-radius": [
        "case",
        ["==", ["get", "active"], true],
        16,
        [
          "interpolate",
          ["linear"],
          ["get", "durationMinutes"],
          0,
          11,
          60,
          13,
          180,
          15,
          600,
          17
        ]
      ],
      "circle-color": [
        "case",
        ["==", ["get", "rest"], true],
        "rgba(176, 171, 172, 0.2)",
        ["==", ["get", "isFuelStop"], true],
        "rgba(121, 184, 137, 0.22)",
        ["==", ["get", "isHotelStop"], true],
        "rgba(201, 164, 106, 0.22)",
        [
          "match",
          ["get", "kind"],
          "start",
          "rgba(97, 195, 208, 0.18)",
          "end",
          "rgba(121, 184, 137, 0.18)",
          "jump",
          "rgba(223, 115, 95, 0.28)",
          [
            "case",
            [">=", ["get", "durationMinutes"], 180],
            "rgba(223, 115, 95, 0.2)",
            "rgba(242, 201, 76, 0.18)"
          ]
        ]
      ]
    }
  });
  add({
    id: "stop-points",
    type: "circle",
    source: "stops",
    filter: ["!=", ["get", "isBase"], true],
    paint: {
      "circle-radius": ["case", ["==", ["get", "active"], true], 11, 9],
      "circle-color": [
        "case",
        ["==", ["get", "rest"], true],
        "#877a7d",
        ["==", ["get", "isFuelStop"], true],
        "#79b889",
        ["==", ["get", "isHotelStop"], true],
        "#c9a46a",
        [
          "match",
          ["get", "kind"],
          "start",
          "#61c3d0",
          "end",
          "#79b889",
          "jump",
          "#df735f",
          ["case", [">=", ["get", "durationMinutes"], 180], "#df735f", "#f2c94c"]
        ]
      ],
      "circle-stroke-width": 2,
      "circle-stroke-color": "#f5f4f4"
    }
  });
  add({
    id: "stop-numbers",
    type: "symbol",
    source: "stops",
    filter: ["!=", ["get", "isBase"], true],
    layout: {
      "text-field": ["get", "number"],
      "text-size": 11,
      "text-font": MAP_TEXT_FONTS,
      "text-allow-overlap": true,
      "text-ignore-placement": true
    },
    paint: { "text-color": "#121010" }
  });
  add({
    id: "stop-labels",
    type: "symbol",
    source: "stops",
    filter: ["!=", ["get", "isBase"], true],
    layout: {
      "text-field": ["get", "durationLabel"],
      "text-size": 10,
      "text-font": MAP_TEXT_FONTS,
      "text-offset": [0, 1.55],
      "text-anchor": "top",
      "text-optional": true,
      "text-allow-overlap": false,
      "text-ignore-placement": false
    },
    paint: {
      "text-color": "#f5f4f4",
      "text-halo-color": "#121010",
      "text-halo-width": 1.4
    }
  });
  // Alvo maior que o desenho, para o dedo.
  add({
    id: "stop-hit",
    type: "circle",
    source: "stops",
    filter: ["!=", ["get", "isBase"], true],
    paint: { "circle-radius": 17, "circle-opacity": 0 }
  });
  add({
    id: "base-stop-dots",
    type: "circle",
    source: "base-stops",
    minzoom: 12,
    paint: {
      "circle-radius": 9,
      "circle-color": "#0b0b0b",
      "circle-stroke-width": 2,
      "circle-stroke-color": "#ffffff"
    }
  });
  add({
    id: "base-stop-numbers",
    type: "symbol",
    source: "base-stops",
    minzoom: 12,
    layout: {
      "text-field": ["get", "number"],
      "text-size": 11,
      "text-font": MAP_TEXT_FONTS,
      "text-allow-overlap": true,
      "text-ignore-placement": true
    },
    paint: { "text-color": "#ffffff" }
  });
  applyRoutePaint(map);

  // Rastro de luz de quem está em movimento, por baixo dos veículos: um brilho largo e o traço.
  add({
    id: "vehicle-trail-glow",
    type: "line",
    source: "vehicle-trails",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-width": ["interpolate", ["linear"], ["zoom"], 6, 7, 12, 14],
      "line-blur": ["interpolate", ["linear"], ["zoom"], 6, 6, 12, 12],
      "line-opacity": 0.5,
      "line-gradient": trailGradient("dark") as ExpressionSpecification
    }
  });
  add({
    id: "vehicle-trail",
    type: "line",
    source: "vehicle-trails",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-width": ["interpolate", ["linear"], ["zoom"], 6, 2.2, 12, 4],
      "line-gradient": trailGradient("dark") as ExpressionSpecification
    }
  });

  // Frota por último (acima de postos/paradas).
  // Anel de pulso vermelho em volta do veículo sem sinal (animado por um temporizador no componente).
  add({
    id: "vehicle-alert-pulse",
    type: "circle",
    source: "vehicles",
    // Sem o anel nos veículos esmaecidos pelo filtro: o MapLibre só anima (transição) valores constantes, não expressões.
    filter: ["all", ["==", ["get", "alert"], true], ["!=", ["get", "dim"], 1]],
    paint: {
      "circle-radius": ALERT_RING.start.radius,
      // O MapLibre não desenha círculo com opacidade 0 (nem o contorno): o preenchimento leve acompanha o anel.
      "circle-color": ALERT_RED,
      "circle-opacity": 0.01,
      "circle-stroke-width": 2,
      "circle-stroke-color": ALERT_RED,
      "circle-stroke-opacity": 0,
      "circle-pitch-alignment": "viewport"
    }
  });
  // Anel curto de quem acabou de sair ou de parar.
  add({
    id: "vehicle-motion",
    type: "circle",
    source: "vehicle-motion",
    paint: {
      "circle-radius": ["get", "radius"],
      "circle-color": ["get", "color"],
      "circle-opacity": ["*", 0.18, ["get", "strength"]],
      "circle-stroke-width": 2,
      "circle-stroke-color": ["get", "color"],
      "circle-stroke-opacity": ["get", "strength"]
    }
  });
  add({
    id: "vehicle-halo",
    type: "circle",
    source: "vehicles",
    // A silhueta já traz a própria sombra; o disco fica só para destacar o escolhido.
    filter: ["==", ["get", "selected"], true],
    paint: { "circle-radius": 26, "circle-color": "#121010", "circle-opacity": 0.5, "circle-blur": 0.35 }
  });
  add({
    id: "vehicle-points",
    type: "symbol",
    source: "vehicles",
    layout: {
      "icon-image": vehicleIcon("dark"),
      // Sem comunicação recua: quem está rodando é que precisa saltar aos olhos.
      "icon-size": vehicleSize(["case", ["get", "selected"], 1.2, ["==", ["get", "icon"], "offline"], 0.84, 1]),
      "icon-rotate": ["coalesce", ["get", "heading"], 0],
      "icon-rotation-alignment": "map",
      "icon-pitch-alignment": "map",
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "icon-anchor": "center"
    },
    paint: { "icon-opacity": ["case", ["==", ["get", "dim"], 1], 0.28, ["all", ["==", ["get", "icon"], "offline"], ["!", ["get", "selected"]], ["!", ["get", "alert"]]], 0.72, 1] }
  });
  // Veículo sem comunicação: triângulo de alerta ao lado dele (o piscar vem de um temporizador no componente).
  add({
    id: "vehicle-alert",
    type: "symbol",
    source: "vehicles",
    filter: ["==", ["get", "alert"], true],
    layout: {
      "icon-image": "alert-triangle",
      "icon-size": ["case", ["get", "selected"], 0.8, 0.65],
      "icon-offset": [24, -18],
      "icon-rotation-alignment": "viewport",
      "icon-pitch-alignment": "viewport",
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "icon-anchor": "center"
    },
    paint: { "icon-opacity": alertOpacityExpression(ALERT_BLINK_LEVELS.on) as unknown as ExpressionSpecification }
  });
  // Grupos: o losango com o total. Na base, a contagem fica ao lado do pino. Os nomes do mapa cedem o lugar a eles.
  add({
    id: "vehicle-groups",
    type: "symbol",
    source: "vehicle-groups",
    layout: {
      "icon-image": ["get", "icon"],
      "icon-offset": besidePin(({ x, y }) => [x, y]),
      "icon-allow-overlap": true,
      "icon-ignore-placement": false,
      "text-field": ["to-string", ["get", "count"]],
      "text-font": MAP_TEXT_FONTS,
      "text-size": 13,
      "text-offset": besidePin(({ x, y }) => [x / 13, y / 13]),
      "text-allow-overlap": true,
      "text-ignore-placement": true,
      "symbol-sort-key": ["get", "count"]
    },
    paint: { "text-color": ["get", "ink"] }
  });
  add({
    id: "vehicle-group-alert",
    type: "symbol",
    source: "vehicle-groups",
    filter: [">", ["get", "alerts"], 0],
    layout: {
      "icon-image": "alert-triangle",
      "icon-size": 0.65,
      "icon-offset": besidePin(({ x, y }) => [x / 0.65 + 26, y / 0.65 - 28]),
      "icon-allow-overlap": true,
      "icon-ignore-placement": true
    },
    paint: { "icon-opacity": ALERT_BLINK_LEVELS.on }
  });
  add({
    id: "playback-halo",
    type: "circle",
    source: "playback",
    paint: {
      "circle-radius": 16,
      "circle-color": "rgba(97, 195, 208, 0.28)"
    }
  });
  add({
    id: "playback-point",
    type: "symbol",
    source: "playback",
    layout: {
      "icon-image": vehicleIcon("dark"),
      "icon-size": vehicleSize(1.2),
      "icon-rotate": ["coalesce", ["get", "heading"], 0],
      "icon-rotation-alignment": "map",
      "icon-pitch-alignment": "map",
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "icon-anchor": "center"
    }
  });
}

/** Um veículo no mapa: o que o agrupamento lê e a feição que vai para a camada quando ele aparece sozinho. */
interface FleetPoint extends FleetSpot {
  feature: {
    type: "Feature";
    properties: { id: string; plate: string; team: string; icon: FleetState; signal: string; old: boolean } & Record<string, unknown>;
    geometry: { type: "Point"; coordinates: [number, number] };
  };
}

function paintTrail(map: Map, tone: Theme, phase?: number) {
  if (!map.getLayer("vehicle-trail") || !map.getLayer("vehicle-trail-glow")) return;
  const gradient = trailGradient(tone, phase) as ExpressionSpecification;
  map.setPaintProperty("vehicle-trail", "line-gradient", gradient);
  map.setPaintProperty("vehicle-trail-glow", "line-gradient", gradient);
}

/** Folga ao enquadrar a frota: em cima ficam os filtros; embaixo, a legenda. */
const fleetPadding = (map: Map) => {
  const { clientHeight, clientWidth } = map.getContainer();
  return {
    top: Math.min(150, clientHeight * 0.28),
    bottom: Math.min(80, clientHeight * 0.14),
    left: Math.min(60, clientWidth * 0.1),
    right: Math.min(70, clientWidth * 0.12)
  };
};

/** O rastro é refeito menos vezes que o carro: a ponta dele fica embaixo da silhueta. */
const TRAIL_STEP_MS = 120;
/** Depois de chegar, ainda uma volta para o carro assentar na posição exata. */
const GLIDE_TAIL_MS = 400;
/** Anel de quem saiu (abre) ou parou (fecha). */
const RING_MS = 1300;
const MAX_RINGS = 30;

/** Zoom usado nos grupos, arredondado para eles não mudarem a cada quadro da animação. */
const groupZoom = (map: Map) => Math.round(map.getZoom() * 2) / 2;

const MapPreview = lazy(() => import("./MapPreview"));

export function OperationsMap({
  vehicles,
  selectedId,
  onSelect,
  playbackRoute = [],
  playbackStops = [],
  playbackProgress = 1,
  playbackProgressRef,
  playing = false,
  replaying = false,
  basemap = "dark",
  theme = "dark",
  fuelStations = [],
  hotels = [],
  bases = [],
  plan = [],
  highlightIds = null,
  lunchTrips = [],
  compare = null,
  onCompareStop,
  briefStops = NO_BRIEF_STOPS,
  onPickStop,
  fitKey,
  focus = null,
  day = null
}: OperationsMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Map | null>(null);
  const onSelectRef = useRef(onSelect);
  const onCompareStopRef = useRef(onCompareStop);
  const onPickStopRef = useRef(onPickStop);
  const briefStopsRef = useRef(briefStops);
  /** Percurso e paradas desenhados agora, para o balão do ponto clicado. */
  const tracedRef = useRef<{ stops: StopPoint[]; route: Coordinate[] }>({ stops: [], route: [] });
  const pointPopupRef = useRef<maplibregl.Popup | null>(null);
  /** Quando a janela do ponto abriu: o clique também move a reprodução, e isso não pode fechá-la. */
  const pointOpenedAt = useRef(-Infinity);
  const openStopRef = useRef<((stop: StopPoint) => void) | null>(null);
  /** Quando o mapa foi enquadrado num ponto: a reprodução indo até ele não pode puxar o mapa de novo. */
  const framedAt = useRef(-Infinity);
  const swirlsRef = useRef<Array<[number, number]>>([]);
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const fittedAllRef = useRef(false);
  const lastExternalFit = useRef<string | undefined>(undefined);
  const vehiclesRef = useRef(vehicles);
  vehiclesRef.current = vehicles;
  const lastFitId = useRef<string | null>(null);
  const userMovedMap = useRef(false);
  const hoverPopupRef = useRef<maplibregl.Popup | null>(null);
  const fuelPopupRef = useRef<maplibregl.Popup | null>(null);
  const hotelPopupRef = useRef<maplibregl.Popup | null>(null);
  const planPopupRef = useRef<maplibregl.Popup | null>(null);
  const lastPlanFit = useRef<string | null>(null);
  const surface = mapSurface(basemap, theme);
  const basemapRef = useRef<MapSurface>(surface);
  const refreshDataRef = useRef<() => void>(() => undefined);
  const refreshPlaybackRef = useRef<() => void>(() => undefined);
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const replayingRef = useRef(replaying);
  replayingRef.current = replaying;
  const sought = useRef<number | null>(null);
  const [layersEpoch, setLayersEpoch] = useState(0);
  /** Todos os veículos do mapa; os grupos são recalculados a partir daqui a cada zoom. */
  const fleetRef = useRef<FleetPoint[]>([]);
  const groupsRef = useRef<FleetGroup<FleetPoint>[]>([]);
  const groupZoomRef = useRef(Number.NaN);
  const trailCountRef = useRef(0);
  const basesRef = useRef(bases);
  basesRef.current = bases;
  const highlightRef = useRef(highlightIds);
  highlightRef.current = highlightIds;
  /** Onde cada carro aparece agora, entre o sinal anterior e o último. */
  const gliderRef = useRef<Glider>(null as unknown as Glider);
  gliderRef.current ??= createGlider(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  /** Posição desenhada de cada carro que está sozinho no mapa. */
  const shownRef = useRef(new globalThis.Map<string, Pose>());
  const ringsRef = useRef<Array<MotionEvent & { startedAt: number }>>([]);
  const paintTrailsRef = useRef<(now: number) => void>(() => undefined);
  paintTrailsRef.current = (now) => {
    const lit = highlightRef.current;
    // Com um veículo escolhido o mapa já mostra o percurso inteiro dele.
    const trails = selectedId
      ? []
      : trailFeatures(
          vehiclesRef.current
            .filter((vehicle) => vehicle.status === "moving" && (!lit || lit.has(vehicle.id)))
            .map((vehicle) => ({ ...vehicle, ...gliderRef.current.at(vehicle.id, now), trail: gliderRef.current.travelled(vehicle, now) }))
        );
    trailCountRef.current = trails.length;
    (mapRef.current?.getSource("vehicle-trails") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: trails });
  };
  const [menuSpot, setMenuSpot] = useState<MapSpot | null>(null);
  const [previewSpot, setPreviewSpot] = useState<MapSpot | null>(null);
  /** Com o preview por cima, o mapa de trás para de animar e deixa a placa de vídeo para ele. */
  const coveredRef = useRef(false);
  coveredRef.current = previewSpot !== null;
  const [mark, setMark] = useState<RulerMark | null>(null);
  const closeMenu = useCallback(() => setMenuSpot(null), []);
  const dayRef = useRef(day);
  dayRef.current = day;
  /** Quando foi o último sinal, e se ele é de antes do dia mostrado. */
  const signalOf = (vehicle: Vehicle) => {
    const { text, old } = signalAge(vehicle.lastUpdate, momentOf(dayRef.current, Date.now()));
    return { signal: text, old };
  };
  const paintFleetRef = useRef<() => void>(() => undefined);
  paintFleetRef.current = () => {
    const map = mapRef.current;
    if (!map?.getSource("vehicle-groups")) return;
    const tone = paintThemeFor(basemapRef.current);
    const zoom = groupZoom(map);
    groupZoomRef.current = zoom;
    const { groups, singles } = selectedId
      ? { groups: [], singles: fleetRef.current }
      : groupVehicles(fleetRef.current, basesRef.current, zoom);
    groupsRef.current = groups;
    const now = Date.now();
    paintTrailsRef.current(now);
    paintTrail(map, tone);
    const shown = new globalThis.Map<string, Pose>();
    (map.getSource("vehicles") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: singles.map(({ feature }) => {
        const pose = selectedId ? null : gliderRef.current.at(feature.properties.id, now);
        if (!pose) return feature;
        shown.set(feature.properties.id, pose);
        return {
          ...feature,
          properties: { ...feature.properties, heading: pose.heading },
          geometry: { type: "Point" as const, coordinates: [pose.longitude, pose.latitude] }
        };
      })
    });
    shownRef.current = shown;
    (map.getSource("vehicle-groups") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: groups.map((group) => ({
        type: "Feature" as const,
        properties: {
          id: group.id,
          icon: groupIcon(group, tone),
          ink: GROUP_INK[tone],
          count: group.members.length,
          alerts: group.alerts,
          side: group.base ? "base" : group.near ? "near" : "free"
        },
        geometry: { type: "Point" as const, coordinates: [group.longitude, group.latitude] }
      }))
    });
  };
  onSelectRef.current = onSelect;
  onCompareStopRef.current = onCompareStop;
  onPickStopRef.current = onPickStop;
  briefStopsRef.current = briefStops;

  const markLayersReady = () => {
    refreshDataRef.current();
    refreshPlaybackRef.current();
    setLayersEpoch((value) => value + 1);
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: BASEMAPS.dark.style as string,
      center: [-45.4, -4.8],
      zoom: 7.2,
      attributionControl: false,
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      dragPan: true,
      scrollZoom: true,
      boxZoom: true,
      dragRotate: false,
      keyboard: true,
      doubleClickZoom: true,
      touchZoomRotate: true
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    map.addControl(
      new maplibregl.AttributionControl({ compact: true, customAttribution: "OpenStreetMap · Esri" }),
      "bottom-right"
    );
    mapRef.current = map;
    serveGroupIcons(map);
    serveVehicleIcons(map);
    // Só em desenvolvimento: permite inspecionar o mapa no console e nos testes no navegador.
    if (import.meta.env.DEV) (window as unknown as { __pegasusMap?: Map }).__pegasusMap = map;

    // Enquadramento automático também dispara estes eventos, mas sem gesto: não pode travar o próximo enquadramento.
    const markUserMove = (event: { originalEvent?: unknown }) => {
      if (event.originalEvent) userMovedMap.current = true;
    };
    map.on("dragstart", markUserMove);
    map.on("zoomstart", markUserMove);

    const resize = () => map.resize();
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(containerRef.current);
    window.addEventListener("resize", resize);

    const hoverPopup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 16,
      className: "vehicle-hover-popup",
      maxWidth: "240px"
    });
    const fuelPopup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 14,
      className: "vehicle-hover-popup",
      maxWidth: "220px"
    });
    const hotelPopup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 14,
      className: "vehicle-hover-popup",
      maxWidth: "220px"
    });
    const planPopup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 14,
      className: "vehicle-hover-popup",
      maxWidth: "240px"
    });
    const alertPopup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
      className: "vehicle-hover-popup",
      maxWidth: "160px"
    });
    hoverPopupRef.current = hoverPopup;
    fuelPopupRef.current = fuelPopup;
    hotelPopupRef.current = hotelPopup;
    planPopupRef.current = planPopup;

    // Refaz os grupos enquanto o zoom muda, de meio em meio nível.
    map.on("zoom", () => {
      if (groupZoom(map) === groupZoomRef.current) return;
      hoverPopup.remove();
      paintFleetRef.current();
    });

    // Botão direito (ou toque longo): a janela com o que fazer naquele ponto.
    map.on("contextmenu", (event) => {
      event.preventDefault();
      event.originalEvent.preventDefault();
      const { x, y } = event.point;
      const id = map.getLayer("vehicle-points")
        ? map.queryRenderedFeatures([[x - 6, y - 6], [x + 6, y + 6]], { layers: ["vehicle-points"] })[0]?.properties?.id
        : null;
      const vehicle = vehiclesRef.current.find((item) => item.id === id) ?? null;
      const { latitude, longitude } = vehicle ?? { latitude: event.lngLat.lat, longitude: event.lngLat.lng };
      hoverPopup.remove();
      setMenuSpot({ x, y, latitude, longitude, vehicleId: vehicle?.id ?? null, ...describePlace(latitude, longitude, vehicle) });
    });
    map.on("movestart", () => setMenuSpot(null));

    let groupPopup: maplibregl.Popup | null = null;
    const groupAt = (event: { features?: Array<{ properties: Record<string, unknown> | null }> }) =>
      groupsRef.current.find((group) => group.id === event.features?.[0]?.properties?.id);
    const groupTitle = (group: FleetGroup) =>
      `${group.base ? `Na Base ${group.base} · ` : group.near ? `Perto da Base ${group.near} · ` : ""}${group.members.length} ${group.members.length === 1 ? "veículo" : "veículos"}`;

    const openGroup = (group: FleetGroup<FleetPoint>) => {
      const split = splitZoom(group, basesRef.current, map.getZoom());
      if (split === null) {
        // Estão todos no mesmo lugar: aproximar não separa, então mostra a lista.
        const list = document.createElement("div");
        list.className = "vehicle-group-list";
        const title = document.createElement("strong");
        title.textContent = groupTitle(group);
        list.append(title);
        for (const member of [...group.members].sort((a, b) => FLEET_STATES.indexOf(a.state) - FLEET_STATES.indexOf(b.state))) {
          const button = document.createElement("button");
          button.type = "button";
          const mark = document.createElement("i");
          mark.style.background = STATE_COLORS[member.state];
          const text = document.createElement("span");
          const name = document.createElement("b");
          name.textContent = member.feature.properties.plate;
          text.append(name, ` ${member.feature.properties.team}`);
          const state = document.createElement("small");
          state.textContent = member.alert ? "Sem sinal" : STATE_LABELS[member.state];
          if (member.feature.properties.old) state.textContent = String(member.feature.properties.signal);
          button.append(mark, text, state);
          button.addEventListener("click", () => {
            groupPopup?.remove();
            onSelectRef.current(member.id);
          });
          list.append(button);
        }
        // Abre para o lado que tem espaço: em cima do mapa ficam os filtros.
        const above = map.project([group.longitude, group.latitude]).y > map.getContainer().clientHeight * 0.62;
        groupPopup?.remove();
        groupPopup = new maplibregl.Popup({
          anchor: above ? "bottom" : "top",
          closeButton: true,
          closeOnClick: true,
          offset: above ? 62 : 26,
          className: "vehicle-hover-popup vehicle-group-popup",
          maxWidth: "300px"
        })
          .setLngLat([group.longitude, group.latitude])
          .setDOMContent(list)
          .addTo(map);
        return;
      }
      const [first] = group.members;
      const bounds = group.members.reduce(
        (result, member) => result.extend([member.longitude, member.latitude]),
        new LngLatBounds([first.longitude, first.latitude], [first.longitude, first.latitude])
      );
      const fit = map.cameraForBounds(bounds, { padding: 90, maxZoom: 16 });
      userMovedMap.current = true;
      map.easeTo({
        center: bounds.getCenter(),
        zoom: Math.max(split, fit?.zoom ?? split),
        duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 700
      });
    };

    const bindInteractions = () => {
      map.on("click", "vehicle-groups", (event) => {
        const group = groupAt(event);
        if (!group) return;
        hoverPopup.remove();
        openGroup(group);
      });
      map.on("mousemove", "vehicle-groups", (event) => {
        map.getCanvas().style.cursor = "pointer";
        const group = groupAt(event);
        if (!group || groupPopup?.isOpen()) return;
        const lines = FLEET_STATES.filter((state) => group.counts[state]).map(
          (state) => `<span><i style="background:${STATE_COLORS[state]}"></i>${STATE_LABELS[state]} ${group.counts[state]}</span>`
        );
        const old = group.members.filter((member) => member.feature.properties.old).length;
        if (old) lines.push(`<span class="is-place">${old} sem sinal hoje</span>`);
        if (group.alerts) lines.push(`<span class="is-alert">Sem sinal durante o trabalho ${group.alerts}</span>`);
        // Ao lado do pino, o balão sai da contagem, e não do pino.
        const offset = group.base ? BASE_COUNT_OFFSET : group.near ? NEAR_COUNT_OFFSET : { x: 0, y: 0 };
        const pin = map.project([group.longitude, group.latitude]);
        const middle = pin.y + offset.y;
        // Em cima do mapa ficam os filtros: ali o balão abre para baixo.
        const below = middle < map.getContainer().clientHeight * 0.55;
        hoverPopup.options.anchor = below ? "top" : "bottom";
        hoverPopup
          .setLngLat(map.unproject([pin.x + offset.x, middle + (below ? 14 : -14)]))
          .setHTML(`<div class="vehicle-hover-card vehicle-group-card"><strong>${escapeHtml(groupTitle(group))}</strong>${lines.join("")}</div>`)
          .addTo(map);
      });
      map.on("mouseleave", "vehicle-groups", () => {
        map.getCanvas().style.cursor = "";
        hoverPopup.remove();
        hoverPopup.options.anchor = undefined;
      });
      map.on("click", "vehicle-points", (event) => {
        const id = event.features?.[0]?.properties?.id;
        if (typeof id === "string") onSelectRef.current(id);
      });
      map.on("mousemove", "vehicle-points", (event) => {
        map.getCanvas().style.cursor = "pointer";
        const feature = event.features?.[0];
        if (!feature || feature.geometry.type !== "Point") return;
        const [longitude, latitude] = feature.geometry.coordinates as [number, number];
        const plate = String(feature.properties?.plate ?? "—");
        const team = String(feature.properties?.team ?? feature.properties?.name ?? "—");
        const idle = feature.properties?.icon === "idle";
        hoverPopup
          .setLngLat([longitude, latitude])
          .setHTML(
            `<div class="vehicle-hover-card"><strong>${plate}</strong><span>${team}</span>${
              idle ? "<span>Não rodou</span>" : ""
            }<span${feature.properties?.old ? ' class="is-old"' : ""}>${escapeHtml(String(feature.properties?.signal ?? ""))}</span></div>`
          )
          .addTo(map);
      });
      map.on("mouseleave", "vehicle-points", () => {
        map.getCanvas().style.cursor = "";
        hoverPopup.remove();
      });
      // Triângulo de alerta do veículo sem sinal: clicar seleciona o veículo; passar o mouse mostra "Sem sinal".
      map.on("mousemove", "compare-stop-hit", (event) => {
        const feature = event.features?.[0];
        if (feature?.geometry.type !== "Point") return;
        map.getCanvas().style.cursor = "pointer";
        const { title, detail } = feature.properties;
        hoverPopup
          .setLngLat(feature.geometry.coordinates as [number, number])
          .setHTML(`<div class="vehicle-hover-card"><strong>${escapeHtml(String(title))}</strong><span>${escapeHtml(String(detail))}</span></div>`)
          .addTo(map);
      });
      map.on("mouseleave", "compare-stop-hit", () => {
        map.getCanvas().style.cursor = "";
        hoverPopup.remove();
      });
      map.on("click", "compare-stop-hit", (event) => {
        const { day: stopDay, at } = event.features?.[0]?.properties ?? {};
        if (typeof stopDay === "string" && typeof at === "number") onCompareStopRef.current?.(stopDay, at);
      });
      map.on("click", "vehicle-alert", (event) => {
        const id = event.features?.[0]?.properties?.id;
        if (typeof id === "string") onSelectRef.current(id);
      });
      map.on("mousemove", "vehicle-alert", (event) => {
        map.getCanvas().style.cursor = "pointer";
        alertPopup.setLngLat(event.lngLat).setHTML('<div class="vehicle-hover-card"><strong>Sem sinal</strong></div>').addTo(map);
      });
      map.on("mouseleave", "vehicle-alert", () => {
        map.getCanvas().style.cursor = "";
        alertPopup.remove();
      });
      map.on("mousemove", "fuel-points", (event) => {
        map.getCanvas().style.cursor = "pointer";
        const feature = event.features?.[0];
        if (!feature || feature.geometry.type !== "Point") return;
        const [longitude, latitude] = feature.geometry.coordinates as [number, number];
        const name = String(feature.properties?.name ?? "Posto");
        const brand = String(feature.properties?.brand ?? "");
        fuelPopup
          .setLngLat([longitude, latitude])
          .setHTML(
            `<div class="vehicle-hover-card"><strong>${name}</strong><span>${brand || "Posto de combustível"}</span></div>`
          )
          .addTo(map);
      });
      map.on("mouseleave", "fuel-points", () => {
        map.getCanvas().style.cursor = "";
        fuelPopup.remove();
      });
      map.on("mousemove", "hotel-points", (event) => {
        map.getCanvas().style.cursor = "pointer";
        const feature = event.features?.[0];
        if (!feature || feature.geometry.type !== "Point") return;
        const [longitude, latitude] = feature.geometry.coordinates as [number, number];
        const name = String(feature.properties?.name ?? "Hotel");
        const brand = String(feature.properties?.brand ?? "");
        hotelPopup
          .setLngLat([longitude, latitude])
          .setHTML(
            `<div class="vehicle-hover-card"><strong>${name}</strong><span>${brand || "Hotel / pousada"}</span></div>`
          )
          .addTo(map);
      });
      map.on("mouseleave", "hotel-points", () => {
        map.getCanvas().style.cursor = "";
        hotelPopup.remove();
      });
      map.on("mousemove", "plan-areas", (event) => {
        // Com a janela de um ponto aberta, ou em cima de um ponto, a obra não disputa o lugar.
        if (pointPopupRef.current?.isOpen() || map.queryRenderedFeatures(event.point, { layers: ["stop-hit", "brief-stop-hit"] }).length) {
          planPopup.remove();
          return;
        }
        const feature = event.features?.[0];
        if (!feature) return;
        const { lng: longitude, lat: latitude } = event.lngLat;
        const props = feature.properties ?? {};
        const lines = [
          `<strong>${escapeHtml(`${props.order}. ${props.city || "Obra programada"}`)}</strong>`,
          `<span>${escapeHtml(`${props.time || "sem horário"} · ${props.status}`)}</span>`,
          props.pep ? `<span>PEP ${escapeHtml(String(props.pep))}</span>` : "",
          props.note ? `<span>Nota ${escapeHtml(String(props.note))}</span>` : "",
          props.estimated ? "<span>Local estimado: onde o carro mais ficou parado</span>" : "",
          `<span>${escapeHtml(String(props.team))}</span>`
        ].join("");
        planPopup.setLngLat([longitude, latitude]).setHTML(`<div class="vehicle-hover-card">${lines}</div>`).addTo(map);
      });
      map.on("mouseleave", "plan-areas", () => {
        planPopup.remove();
      });
      const baseStopHtml = (properties: Record<string, unknown> | null | undefined) => {
        const lines = [
          `<strong>${escapeHtml(String(properties?.title ?? ""))}</strong>`,
          ...String(properties?.lines ?? "").split("\n").map((line) => `<span>${escapeHtml(line)}</span>`)
        ].join("");
        return `<div class="vehicle-hover-card">${lines}</div>`;
      };
      // Os detalhes de um ponto abrem só no clique, e ficam até fechar ou clicar fora.
      const pinned = new maplibregl.Popup({ closeButton: true, closeOnClick: false, offset: 14, className: "vehicle-hover-popup base-stop-popup", maxWidth: "260px" });
      pointPopupRef.current = pinned;
      /** Abre a janela do ponto e, se ela não couber entre os filtros e o cartão do veículo, move o mapa. */
      const openPoint = (place: [number, number], html: string) => {
        pointOpenedAt.current = performance.now();
        pinned.setLngLat(place).setHTML(html).addTo(map);
        const area = map.getContainer().getBoundingClientRect();
        const page = map.getContainer().closest(".map-area");
        const filters = page?.querySelector(".op-top")?.getBoundingClientRect();
        const card = page?.querySelector(".vehicle-summary")?.getBoundingClientRect();
        const wide = Boolean(card && card.width > area.width * 0.7);
        const gap = 10;
        const free = {
          left: area.left + gap,
          top: Math.max(area.top, filters?.bottom ?? 0) + gap,
          right: (card && !wide ? Math.min(area.right, card.left) : area.right) - gap,
          bottom: (card && wide ? Math.min(area.bottom, card.top) : area.bottom) - gap
        };
        const box = pinned.getElement().getBoundingClientRect();
        // Sem espaço para tudo, o começo da janela é que precisa aparecer.
        const shift = (start: number, end: number, from: number, to: number) => (start < from || end - start > to - from ? start - from : end > to ? end - to : 0);
        const move: [number, number] = [shift(box.left, box.right, free.left, free.right), shift(box.top, box.bottom, free.top, free.bottom)];
        if (move[0] || move[1]) map.panBy(move, { duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 350 });
      };
      // Fecha só ao clicar fora dos pontos: com `closeOnClick`, o clique que abre o próximo também o fecharia.
      map.on("click", (event) => {
        if (pinned.isOpen() && !map.queryRenderedFeatures(event.point, { layers: ["stop-hit", "base-stop-dots", "brief-stop-hit"] }).length) pinned.remove();
      });
      map.on("mousemove", "base-stop-dots", (event) => {
        const feature = event.features?.[0];
        if (!feature) return;
        map.getCanvas().style.cursor = "pointer";
        hoverPopup.remove();
      });
      map.on("mouseleave", "base-stop-dots", () => {
        map.getCanvas().style.cursor = "";
        hoverPopup.remove();
      });
      map.on("click", "base-stop-dots", (event) => {
        const feature = event.features?.[0];
        if (!feature || feature.geometry.type !== "Point") return;
        const [longitude, latitude] = feature.geometry.coordinates as [number, number];
        hoverPopup.remove();
        openPoint([longitude, latitude], baseStopHtml(feature.properties));
        const arrived = feature.properties?.at;
        const stop = tracedRef.current.stops.find((item) => item.baseName && item.timestamp === arrived);
        if (stop) onPickStopRef.current?.(stop);
      });

      // Pontos do percurso (paradas, saltos de GPS, início e fim): o balão conta o que foi e o carro vai até lá.
      const pickedAt = (event: maplibregl.MapLayerMouseEvent) => {
        // Outro veículo por cima do ponto: o clique é dele.
        const other = map.queryRenderedFeatures(event.point, { layers: ["vehicle-points"] })[0]?.properties?.id;
        if (typeof other === "string" && other !== selectedIdRef.current) return null;
        const marks = (event.features ?? []).flatMap((feature) => {
          if (feature.geometry.type !== "Point") return [];
          const place = feature.geometry.coordinates as [number, number];
          const spot = map.project(place);
          return [{ place, spot, off: Math.hypot(spot.x - event.point.x, spot.y - event.point.y), number: String(feature.properties?.number ?? ""), at: Number(feature.properties?.at) }];
        });
        const nearest = marks.sort((a, b) => a.off - b.off)[0];
        if (!nearest) return null;
        // Marcadores empilhados contam juntos; os vizinhos, não.
        const stacked = marks.filter((mark) => Math.hypot(mark.spot.x - nearest.spot.x, mark.spot.y - nearest.spot.y) <= 12);
        const stops = pickedStops(tracedRef.current.stops, stacked);
        return stops.length ? { place: nearest.place, stops } : null;
      };
      const pointsHtml = (stops: StopPoint[]) =>
        stops.map((stop) => { const card = pointCard(stop, tracedRef.current.route); return baseStopHtml({ title: card.title, lines: card.lines.join("\n") }); }).join("");
      openStopRef.current = (stop) => openPoint([stop.longitude, stop.latitude], pointsHtml([stop]));
      map.on("mousemove", "stop-hit", (event) => {
        const picked = pickedAt(event);
        if (!picked) return;
        // Passar o mouse só mostra que dá para clicar; as informações abrem no clique.
        map.getCanvas().style.cursor = "pointer";
        hoverPopup.remove();
      });
      map.on("mouseleave", "stop-hit", () => {
        map.getCanvas().style.cursor = "";
        hoverPopup.remove();
      });
      map.on("click", "stop-hit", (event) => {
        const picked = pickedAt(event);
        if (!picked) return;
        hoverPopup.remove();
        openPoint(picked.place, pointsHtml(picked.stops));
        onPickStopRef.current?.(picked.stops[0]);
      });
      /** Parada curta sob o ponteiro; um ponto do dia ou outro veículo por cima ganha o clique. */
      const briefAt = (event: maplibregl.MapLayerMouseEvent) => {
        if (map.queryRenderedFeatures(event.point, { layers: ["stop-hit", "base-stop-dots"] }).length) return null;
        const other = map.queryRenderedFeatures(event.point, { layers: ["vehicle-points"] })[0]?.properties?.id;
        if (typeof other === "string" && other !== selectedIdRef.current) return null;
        const hits = new Set((event.features ?? []).map((feature) => Number(feature.properties?.at)));
        const off = (stop: StopPoint) => {
          const spot = map.project([stop.longitude, stop.latitude]);
          return Math.hypot(spot.x - event.point.x, spot.y - event.point.y);
        };
        return briefStopsRef.current.filter((stop) => hits.has(stop.timestamp)).sort((a, b) => off(a) - off(b))[0] ?? null;
      };
      map.on("mousemove", "brief-stop-hit", (event) => {
        if (!briefAt(event)) return;
        map.getCanvas().style.cursor = "pointer";
        hoverPopup.remove();
      });
      map.on("mouseleave", "brief-stop-hit", () => {
        map.getCanvas().style.cursor = "";
      });
      map.on("click", "brief-stop-hit", (event) => {
        const stop = briefAt(event);
        if (!stop) return;
        hoverPopup.remove();
        openPoint([stop.longitude, stop.latitude], pointsHtml([stop]));
        onPickStopRef.current?.(stop);
      });
      map.on("mousemove", "base-areas", (event) => {
        // Em cima de um ponto valem os detalhes daquela parada, não o resumo da base.
        if (pinned.isOpen() || map.queryRenderedFeatures(event.point, { layers: ["base-stop-dots"] }).length) return;
        const properties = event.features?.[0]?.properties;
        const details = String(properties?.details ?? "");
        if (!details) return;
        const lines = [
          `<strong>${escapeHtml(String(properties?.name ?? ""))}</strong>`,
          ...details.split("\n").map((line) => `<span>${escapeHtml(line)}</span>`)
        ].join("");
        hoverPopup.setLngLat(event.lngLat).setHTML(`<div class="vehicle-hover-card">${lines}</div>`).addTo(map);
      });
      map.on("mouseleave", "base-areas", () => {
        if (!map.getCanvas().style.cursor) hoverPopup.remove();
      });
    };

    // Pinta as ruas assim que o estilo chega: sem isto o mapa original, escuro, aparece enquanto o resto carrega.
    map.once("style.load", () => {
      if (basemapRef.current !== "satellite") paintStreets(map, basemapRef.current);
    });

    map.on("load", () => {
      map.resize();
      // Em tela pequena os créditos começam recolhidos no botão "i": abertos, cobririam o mapa.
      if (map.getContainer().clientWidth < 640) {
        const credits = map.getContainer().querySelector(".maplibregl-ctrl-attrib");
        credits?.classList.remove("maplibregl-compact-show");
        credits?.removeAttribute("open");
      }
      void installOperationalLayers(map, () => basemapRef.current).then(() => {
        bindInteractions();
        applyBasemap(map, basemapRef.current);
        applyMapTheme(map, paintThemeFor(basemapRef.current));
        // installOperationalLayers é async: os dados só podem ir para o mapa depois das sources.
        markLayersReady();
      });
    });

    return () => {
      hoverPopup.remove();
      groupPopup?.remove();
      fuelPopup.remove();
      hotelPopup.remove();
      planPopup.remove();
      planPopupRef.current = null;
      hoverPopupRef.current = null;
      fuelPopupRef.current = null;
      hotelPopupRef.current = null;
      observer.disconnect();
      window.removeEventListener("resize", resize);
      map.remove();
      mapRef.current = null;
      // O próximo mapa enquadra a frota, ou os dias comparados, de novo.
      fittedAllRef.current = false;
      lastCompareFit.current = null;
      lastExternalFit.current = undefined;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    // Não usar isStyleLoaded(): com os carros deslizando sempre há uma fonte recarregando, e a troca se perderia.
    if (!map?.getSource("vehicles")) {
      basemapRef.current = surface;
      return;
    }
    if (basemapRef.current === surface) return;
    basemapRef.current = surface;
    // Sem setStyle: só alterna os rasters (claro / satélite) sob as camadas operacionais.
    applyBasemap(map, surface);
    map.resize();
  }, [surface]);

  // Cores do mapa que dependem do fundo (rótulos e disco dos veículos): claras só sobre o mapa claro, nunca sobre o satélite.
  useEffect(() => {
    const map = mapRef.current;
    if (map?.getSource("vehicles")) applyMapTheme(map, paintThemeFor(surface));
    paintFleetRef.current();
  }, [surface]);

  // Ligar ou desligar a camada de bases muda quem se junta ao pino.
  useEffect(() => {
    paintFleetRef.current();
  }, [bases, layersEpoch]);

  useEffect(() => {
    userMovedMap.current = false;
    lastFitId.current = null;
  }, [selectedId]);

  // As posições novas entram no deslize antes de o mapa ser redesenhado com elas.
  useEffect(() => {
    const now = Date.now();
    const events = gliderRef.current.update(vehicles.filter((vehicle) => validCoordinate(vehicle.latitude, vehicle.longitude)), now);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    ringsRef.current = [...ringsRef.current, ...events.slice(0, MAX_RINGS).map((event) => ({ ...event, startedAt: now }))];
  }, [vehicles]);

  // Desliza os carros. Só redesenha quem andou o bastante para se notar no zoom atual: de longe, quase ninguém.
  useEffect(() => {
    if (selectedId || compare || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let trailsAt = 0;
    let hadRings = false;
    const tick = () => {
      frame = window.requestAnimationFrame(tick);
      const map = mapRef.current;
      const source = map?.getSource("vehicles") as GeoJSONSource | undefined;
      if (!map || !source || coveredRef.current) return;
      const now = Date.now();
      const shown = shownRef.current;
      const view = map.getBounds();
      const pixels = (512 * 2 ** map.getZoom()) / 360;
      const update = gliderRef.current.travelling(now, GLIDE_TAIL_MS).flatMap((id) => {
        const before = shown.get(id);
        const pose = before && gliderRef.current.at(id, now);
        if (!before || !pose || !view.contains([pose.longitude, pose.latitude])) return [];
        const moved = Math.hypot(pose.longitude - before.longitude, pose.latitude - before.latitude) * pixels;
        if (moved < 0.35 && Math.abs(pose.heading - before.heading) < 2) return [];
        shown.set(id, pose);
        return [{
          id,
          newGeometry: { type: "Point" as const, coordinates: [pose.longitude, pose.latitude] },
          addOrUpdateProperties: [{ key: "heading", value: pose.heading }]
        }];
      });
      if (update.length) void source.updateData({ update });
      if (update.length && now - trailsAt > TRAIL_STEP_MS) {
        trailsAt = now;
        paintTrailsRef.current(now);
      }
      const rings = ringsRef.current.filter((ring) => now - ring.startedAt < RING_MS);
      ringsRef.current = rings;
      if (!rings.length && !hadRings) return;
      hadRings = rings.length > 0;
      (map.getSource("vehicle-motion") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: rings.flatMap(({ id, status, startedAt }) => {
          const pose = shown.get(id);
          if (!pose) return [];
          const part = (now - startedAt) / RING_MS;
          const eased = 1 - (1 - part) ** 3;
          return [{
            type: "Feature" as const,
            properties: { color: STATE_COLORS[status], radius: status === "moving" ? 12 + 26 * eased : 38 - 24 * eased, strength: 1 - part },
            geometry: { type: "Point" as const, coordinates: [pose.longitude, pose.latitude] }
          }];
        })
      });
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [selectedId, compare]);

  // Um pulso de luz percorre os rastros de tempos em tempos. Sem rastro ou com a aba escondida, nada é redesenhado.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let elapsed = 0;
    const timer = window.setInterval(() => {
      elapsed = (elapsed + TRAIL_PULSE.stepMs) % TRAIL_PULSE.everyMs;
      if (elapsed > TRAIL_PULSE.runMs + TRAIL_PULSE.stepMs || document.hidden || coveredRef.current || !trailCountRef.current) return;
      const map = mapRef.current;
      if (map) paintTrail(map, paintThemeFor(basemapRef.current), elapsed / TRAIL_PULSE.runMs);
    }, TRAIL_PULSE.stepMs);
    return () => window.clearInterval(timer);
  }, []);

  // Alerta dos veículos sem comunicação: o triângulo pisca em vermelho (aceso/apagado, com transição suave) e um anel
  // vermelho nasce junto do veículo e se expande a cada piscada.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let step = 0;
    let expand: number | undefined;
    const paint = (map: Map, layer: string, property: string, value: unknown, duration: number) => {
      map.setPaintProperty(layer, `${property}-transition` as "icon-opacity-transition", { duration, delay: 0 });
      map.setPaintProperty(layer, property, value as never);
    };
    const tick = () => {
      const map = mapRef.current;
      if (!map || !map.getLayer("vehicle-alert") || !map.getLayer("vehicle-alert-pulse")) return;
      try {
        paint(map, "vehicle-alert", "icon-opacity", alertOpacityExpression(blinkLevel(step)), 250);
        if (map.getLayer("vehicle-group-alert")) paint(map, "vehicle-group-alert", "icon-opacity", blinkLevel(step), 250);
        if (step % 2 === 0) {
          // O anel nasce junto do veículo (de uma vez) e, logo em seguida, se expande até sumir.
          paint(map, "vehicle-alert-pulse", "circle-radius", ALERT_RING.start.radius, 0);
          paint(map, "vehicle-alert-pulse", "circle-stroke-opacity", ALERT_RING.start.opacity, 0);
          paint(map, "vehicle-alert-pulse", "circle-opacity", ALERT_RING.start.fill, 0);
          window.clearTimeout(expand);
          expand = window.setTimeout(() => {
            const current = mapRef.current;
            if (!current || !current.getLayer("vehicle-alert-pulse")) return;
            try {
              paint(current, "vehicle-alert-pulse", "circle-radius", ALERT_RING.end.radius, ALERT_RING.expandMs);
              paint(current, "vehicle-alert-pulse", "circle-stroke-opacity", ALERT_RING.end.opacity, ALERT_RING.expandMs);
              paint(current, "vehicle-alert-pulse", "circle-opacity", ALERT_RING.end.fill, ALERT_RING.expandMs);
            } catch {
              // Estilo recarregando: o próximo ciclo tenta de novo.
            }
          }, 40);
        }
      } catch {
        // Estilo recarregando: o próximo passo tenta de novo.
      }
      step += 1;
    };
    const timer = window.setInterval(tick, ALERT_BLINK_MS);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(expand);
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const updateBase = () => {
      if (!map.getSource("routes")) return;
      const selected = vehicles.find((vehicle) => vehicle.id === selectedId) ?? null;
      const activeRoute =
        selected && playbackRoute.length >= 2 ? playbackRoute : selected?.route ?? [];
      const activeStops =
        selected && playbackStops.length ? playbackStops : selected?.stops ?? [];

      const routeCoords = activeRoute
        .filter((point) => validCoordinate(point.latitude, point.longitude))
        .map((point) => [point.longitude, point.latitude] as [number, number]);

      tracedRef.current = { stops: activeStops, route: activeRoute };
      const visibleStops = selected ? meaningfulStops(activeStops, 12) : [];
      const idleDay = Boolean(selected && !vehicleMoved(selected));
      const stopFeatures = visibleStops.map((stop, order) => ({
        type: "Feature" as const,
        properties: {
          number: stop.pointLabel ?? "",
          at: stop.timestamp,
          rest: Boolean(stop.rest),
          kind: stop.kind,
          isFuelStop: Boolean(stop.isFuelStop),
          isHotelStop: Boolean(stop.isHotelStop),
          isBase: Boolean(stop.baseName),
          durationLabel:
            idleDay && !stop.isFuelStop && !stop.isHotelStop
              ? "Não trabalhou"
              : stopDurationLabel(stop),
          durationMinutes: stop.durationMinutes,
          active: false
        },
        geometry: {
          type: "Point" as const,
          coordinates: [stop.longitude, stop.latitude] as [number, number]
        }
      }));

      const journeyCoords = visibleStops.map(
        (stop) => [stop.longitude, stop.latitude] as [number, number]
      );
      const mappedRoute = selected ? readableRoute(activeRoute) : [];
      const mappedCoords = mappedRoute.map(
        (point) => [point.longitude, point.latitude] as [number, number]
      );

      // O traçado visível é o percurso mapeado; o veículo anda só sobre ele.
      (map.getSource("routes") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: mappedRoute.length >= 2 ? continuousTraceFeatures(mappedRoute) : []
      });
      (map.getSource("route-jumps") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: mappedRoute.length >= 2 ? jumpTraceFeatures(mappedRoute) : []
      });

      (map.getSource("journey") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: selected && mappedCoords.length < 2 ? journeyFeatures(visibleStops) : []
      });

      (map.getSource("stops") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: stopFeatures
      });

      const anchors = selected ? visibleStops : [];
      const visibleFuel = selected
        ? nearbyPlaces(fuelStations, anchors, 1200)
        : fuelStations.filter((station) =>
            validCoordinate(station.latitude, station.longitude)
          );
      const visibleHotels = selected
        ? nearbyPlaces(hotels, anchors, 1200)
        : hotels.filter((hotel) => validCoordinate(hotel.latitude, hotel.longitude));

      (map.getSource("fuel") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: visibleFuel.map((station) => ({
          type: "Feature" as const,
          properties: {
            id: station.id,
            name: station.name,
            brand: station.brand ?? ""
          },
          geometry: {
            type: "Point" as const,
            coordinates: [station.longitude, station.latitude]
          }
        }))
      });

      (map.getSource("hotels") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: visibleHotels.map((hotel) => ({
          type: "Feature" as const,
          properties: {
            id: hotel.id,
            name: hotel.name,
            brand: hotel.brand ?? ""
          },
          geometry: {
            type: "Point" as const,
            coordinates: [hotel.longitude, hotel.latitude]
          }
        }))
      });

      const progressNow = playbackProgressRef?.current ?? playbackProgress;
      const cursorVisible =
        Boolean(selectedId) &&
        (playingRef.current || replayingRef.current || (progressNow > 0.02 && progressNow < 0.98));
      const visibleFleet = (selectedId
        ? vehicles.filter((vehicle) => vehicle.id === selectedId)
        : vehicles
      ).filter((vehicle) => !(cursorVisible && vehicle.id === selectedId));

      const points = visibleFleet.flatMap((vehicle) => {
        const fallback =
          vehicle.route.find((point) => validCoordinate(point.latitude, point.longitude)) ??
          vehicle.stops?.find((stop) => validCoordinate(stop.latitude, stop.longitude));
        const latitude = validCoordinate(vehicle.latitude, vehicle.longitude)
          ? vehicle.latitude
          : fallback?.latitude;
        const longitude = validCoordinate(vehicle.latitude, vehicle.longitude)
          ? vehicle.longitude
          : fallback?.longitude;
        if (!validCoordinate(latitude ?? NaN, longitude ?? NaN)) return [];

        const team = vehicle.name.includes("·")
          ? vehicle.name.split("·").slice(1).join("·").trim()
          : vehicle.name;
        return [
          {
            type: "Feature" as const,
            properties: {
              id: vehicle.id,
              status: vehicle.status,
              alert: hasLostSignal(vehicle),
              icon: (vehicleMoved(vehicle) ? vehicle.status : "idle") as FleetState,
              shape: shapeOf(vehicle.vehicleType),
              ...signalOf(vehicle),
              selected: vehicle.id === selectedId,
              dim: highlightIds && !highlightIds.has(vehicle.id) ? 1 : 0,
              heading: Number.isFinite(vehicle.heading) ? vehicle.heading : 0,
              plate: vehicle.plate,
              team: vehicle.team?.prefix || team || vehicle.name,
              name: vehicle.name
            },
            geometry: {
              type: "Point" as const,
              coordinates: [longitude!, latitude!] as [number, number]
            }
          }
        ];
      });

      fleetRef.current = points.map((feature) => ({
        id: feature.properties.id,
        longitude: feature.geometry.coordinates[0],
        latitude: feature.geometry.coordinates[1],
        state: feature.properties.icon,
        alert: feature.properties.alert,
        dim: feature.properties.dim === 1,
        feature
      }));
      paintFleetRef.current();

      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const selectionFitKey = `${selectedId ?? "all"}:${activeRoute.length}:${activeStops.length}`;
      if (playing || userMovedMap.current) return;

      if (selected && selectionFitKey !== lastFitId.current) {
        // Prioriza a sequência de paradas (mais legível) e só completa com trechos.
        const focus = [
          ...mappedCoords,
          ...journeyCoords,
          ...stopFeatures.map(
            (feature) => feature.geometry.coordinates as [number, number]
          )
        ];
        if (focus.length) {
          const bounds = focus.reduce(
            (result, coordinate) => result.extend(coordinate),
            new LngLatBounds(focus[0], focus[0])
          );
          const panelWide = window.innerWidth >= 900;
          map.fitBounds(bounds, {
            padding: {
              // O cartão do veículo fica à direita: a rota inteira cabe ao lado dele.
              top: 140,
              right: panelWide ? 500 : 60,
              bottom: 80,
              left: panelWide ? 80 : 48
            },
            maxZoom: 12.2,
            duration: reducedMotion ? 0 : 650
          });
          lastFitId.current = selectionFitKey;
          fittedAllRef.current = true;
        }
        return;
      }

      if (!selectedId) lastFitId.current = null;

      if (!fittedAllRef.current && points.length) {
        map.fitBounds(fleetFrame(points.map((point) => point.geometry.coordinates))!, { padding: fleetPadding(map), maxZoom: 9.5, duration: 0 });
        fittedAllRef.current = true;
      }
    };

    refreshDataRef.current = updateBase;

    // Se as sources ainda não existem (load/install assíncrono), markLayersReady
    // dispara de novo via layersEpoch depois que as layers forem instaladas.
    if (map.getSource("routes")) {
      applyRoutePaint(map);
      updateBase();
    }
  }, [
    vehicles,
    selectedId,
    playbackRoute,
    playbackStops,
    playing,
    replaying,
    fuelStations,
    hotels,
    highlightIds,
    layersEpoch
  ]);

  // Camada do almoço.
  useEffect(() => {
    const map = mapRef.current;
    const source = map?.getSource("lunch") as GeoJSONSource | undefined;
    if (!map || !source) return;
    source.setData({
      type: "FeatureCollection",
      features: lunchTrips
        .map((trip) =>
          trip
            .filter((point) => validCoordinate(point.latitude, point.longitude))
            .map((point) => [point.longitude, point.latitude] as [number, number])
        )
        .filter((coordinates) => coordinates.length >= 2)
        .map((coordinates) => ({
          type: "Feature" as const,
          properties: {},
          geometry: { type: "LineString" as const, coordinates }
        }))
    });
  }, [lunchTrips, layersEpoch]);

  // Comparação de dias: um traçado por dia, em cores diferentes.
  useEffect(() => {
    const map = mapRef.current;
    const lines = map?.getSource("compare-lines") as GeoJSONSource | undefined;
    const points = map?.getSource("compare-points") as GeoJSONSource | undefined;
    if (!map || !lines || !points) return;
    const days = compare?.days ?? [];
    const cut = compare?.cut;
    lines.setData({
      type: "FeatureCollection",
      features: days.flatMap((layer, index) => [
        ...continuousTraceFeatures(layer.route).map((feature) => ({ feature, opacity: !compare?.replay ? 0.95 : cut ? 0.12 : 0.38 })),
        ...(cut ? continuousTraceFeatures(routeBetween(readableRoute(layer.route), ...cut)).map((feature) => ({ feature, opacity: 0.38 })) : [])
      ].map(({ feature, opacity }) => ({
          ...feature,
          // Um dia só não precisa da faixa dele: fica no meio, sobre a estrada.
          properties: { i: days.length === 1 ? COMPARE_SLOTS / 2 : index % COMPARE_SLOTS, color: layer.color, day: layer.day, opacity }
        }))
      )
    });
    points.setData({
      type: "FeatureCollection",
      features: days.flatMap((layer) =>
        layer.points
          .filter((point) => validCoordinate(point.latitude, point.longitude))
          .map((point) => ({
            type: "Feature" as const,
            properties: { color: layer.color, kind: point.kind, label: point.label, day: layer.day, at: point.at ?? 0, title: point.title ?? "", detail: point.detail ?? "" },
            geometry: { type: "Point" as const, coordinates: [point.longitude, point.latitude] as [number, number] }
          }))
      )
    });
  }, [compare, layersEpoch]);

  // Ao escolher outra comparação, o mapa enquadra todos os dias de uma vez.
  const compareKey = compare?.key ?? null;
  const lastCompareFit = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !compareKey || lastCompareFit.current === compareKey || !compare) return;
    const coords = compare.days.flatMap((layer) =>
      (compare.cut ? routeBetween(readableRoute(layer.route), ...compare.cut) : layer.route)
        .filter((point) => validCoordinate(point.latitude, point.longitude))
        .map((point) => [point.longitude, point.latitude] as [number, number])
    );
    if (!coords.length) return;
    lastCompareFit.current = compareKey;
    const bounds = coords.reduce((result, coordinate) => result.extend(coordinate), new LngLatBounds(coords[0], coords[0]));
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const wide = window.innerWidth > 900;
    // O percurso inteiro já cabe: ir até o carro agora só interromperia este enquadramento.
    framedAt.current = performance.now();
    map.fitBounds(bounds, { padding: { top: 90, bottom: !compare.replay ? 60 : compare.cut && wide ? Math.min(280, map.getContainer().clientHeight * 0.45) : 120, left: 60, right: wide ? 400 : 60 }, maxZoom: 13, duration: reducedMotion ? 0 : 600 });
    userMovedMap.current = true;
  }, [compare, compareKey, layersEpoch]);
  useEffect(() => {
    if (!compareKey) lastCompareFit.current = null;
  }, [compareKey]);

  // Enquadramento pedido de fora (troca de filtro): só veículos com coordenadas válidas.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fitKey === undefined || fitKey === lastExternalFit.current || selectedId) return;
    const coords = vehiclesRef.current
      .filter((vehicle) => !highlightRef.current || highlightRef.current.has(vehicle.id))
      .filter((vehicle) => validCoordinate(vehicle.latitude, vehicle.longitude))
      .map((vehicle) => [vehicle.longitude, vehicle.latitude] as [number, number]);
    if (!coords.length) return;
    lastExternalFit.current = fitKey;
    const bounds = fleetFrame(coords)!;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    map.fitBounds(bounds, { padding: fleetPadding(map), maxZoom: 12, duration: reducedMotion ? 0 : 500 });
    fittedAllRef.current = true;
    userMovedMap.current = false;
  }, [fitKey, layersEpoch, selectedId, vehicles.length > 0]);

  // Local programado escolhido: marca o ponto e enquadra junto com a última posição do veículo.
  useEffect(() => {
    const map = mapRef.current;
    const source = map?.getSource("focus") as GeoJSONSource | undefined;
    if (!map || !source) return;
    source.setData({
      type: "FeatureCollection",
      features: focus
        ? [
            {
              type: "Feature" as const,
              // Na base o mapa já escreve o nome dela.
              properties: { label: focus.time ?? (focus.close && nearestBase(focus.latitude, focus.longitude) ? "" : focus.label), core: focus.time !== undefined },
              geometry: { type: "Point" as const, coordinates: [focus.longitude, focus.latitude] }
            }
          ]
        : []
    });
    if (!focus) return;
    const selected = vehicles.find((vehicle) => vehicle.id === selectedId);
    const coords: [number, number][] = [[focus.longitude, focus.latitude]];
    if (!focus.close && selected && validCoordinate(selected.latitude, selected.longitude)) {
      coords.push([selected.longitude, selected.latitude]);
    }
    const bounds = coords.reduce(
      (result, coordinate) => result.extend(coordinate),
      new LngLatBounds(coords[0], coords[0])
    );
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const wide = window.innerWidth > 900;
    const below = wide ? 60 : Math.round(map.getContainer().clientHeight * 0.5);
    // A obra vem com o veículo e com o nome escrito: precisa de folga dos filtros, em cima, e do cartão, ao lado.
    const padding = !focus.beside ? 90 : focus.close ? { top: 90, left: 60, right: wide ? 400 : 60, bottom: below } : { top: wide ? 150 : 100, left: wide ? 120 : 60, right: wide ? 490 : 60, bottom: below };
    framedAt.current = performance.now();
    const { stop } = focus;
    map.fitBounds(bounds, { padding, maxZoom: focus.close ? 14.5 : 12.5, duration: reducedMotion ? 0 : 600 });
    if (stop) {
      pointOpenedAt.current = performance.now();
      const open = () => openStopRef.current?.(stop);
      if (map.isMoving()) map.once("moveend", open);
      else open();
    }
    // Ponto escolhido por alguém: o mapa fica nele.
    userMovedMap.current = true;
  }, [focus?.latitude, focus?.longitude, focus?.label, focus?.close, focus?.beside, focus?.key, selectedId, layersEpoch]);

  useEffect(() => {
    (mapRef.current?.getSource("brief-stops") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: (selectedId ? briefStops : []).map((stop) => ({
        type: "Feature" as const,
        properties: { at: stop.timestamp },
        geometry: { type: "Point" as const, coordinates: [stop.longitude, stop.latitude] }
      }))
    });
  }, [briefStops, selectedId, layersEpoch]);

  useEffect(() => {
    const map = mapRef.current;
    const markers = baseMarkers(bases, selectedId ? playbackStops : []);
    (map?.getSource("bases") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: markers.map(({ base, label }) => ({
        type: "Feature" as const,
        properties: { label },
        geometry: { type: "Point" as const, coordinates: [base.longitude, base.latitude] }
      }))
    });
    (map?.getSource("base-stops") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: baseStopDots(selectedId ? playbackStops : []).map((dot) => ({
        type: "Feature" as const,
        properties: { number: dot.number, title: dot.title, lines: dot.lines.join("\n"), at: dot.at },
        geometry: { type: "Point" as const, coordinates: [dot.longitude, dot.latitude] }
      }))
    });
    (map?.getSource("base-areas") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: markers.map(({ base, radiusM, details }) => ({
        type: "Feature" as const,
        properties: { name: `Base ${base.name}`, details: details.join("\n") },
        geometry: { type: "Polygon" as const, coordinates: [circle(base.latitude, base.longitude, radiusM)] }
      }))
    });
  }, [bases, selectedId, playbackStops, layersEpoch]);

  // Os redemoinhos giram só com algum à vista: fora disso o mapa não precisa se redesenhar.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const map = mapRef.current;
      if (!map || document.hidden || calmMotion() || !swirlsRef.current.length || map.getZoom() < SWIRL_MIN_ZOOM) return;
      const view = map.getBounds();
      // Folga de uma obra: o centro pode estar fora da tela com o círculo ainda aparecendo.
      const [west, south, east, north] = [view.getWest() - 0.05, view.getSouth() - 0.05, view.getEast() + 0.05, view.getNorth() + 0.05];
      if (swirlsRef.current.some(([longitude, latitude]) => longitude >= west && longitude <= east && latitude >= south && latitude <= north)) map.triggerRepaint();
    }, TORNADO_FRAME_MS);
    return () => window.clearInterval(timer);
  }, []);

  // O balão é de um ponto deste percurso: sai quando o veículo ou o dia muda e quando o carro volta a andar.
  useEffect(() => {
    pointPopupRef.current?.remove();
  }, [selectedId, day, playing, compare]);

  // Pulou para outro momento pela lista ou pela barra: a janela aberta já não é de onde o carro está.
  useEffect(() => {
    if (performance.now() - pointOpenedAt.current > 500) pointPopupRef.current?.remove();
  }, [playbackProgress]);

  // Programação do SGPO: a região (raio) de cada obra; com um veículo escolhido, só a dele.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getSource("plan-areas")) return;
    const ids = new Set(
      vehicles.filter((vehicle) => !highlightIds || highlightIds.has(vehicle.id)).map((vehicle) => vehicle.id)
    );
    const { areas, points } = planFeatures(plan, ids, selectedId);
    (map.getSource("plan-areas") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: areas });
    const swirls = planSwirls(areas);
    swirlsRef.current = swirls.map((item) => item.geometry.coordinates);
    (map.getSource("plan-swirls") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: swirls });
    (map.getSource("plan-points") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: points });
    if (!areas.length) planPopupRef.current?.remove();

    // Ao abrir um veículo, o enquadramento inclui a região programada dele (uma vez por veículo).
    if (!selectedId) lastPlanFit.current = null;
    if (!selectedId || !areas.length || playing || userMovedMap.current) return;
    const fitId = `${selectedId}:${areas.length}:${playbackRoute.length}`;
    if (lastPlanFit.current === fitId) return;
    lastPlanFit.current = fitId;
    const coords = [
      ...areas.flatMap((area) => area.geometry.coordinates[0]),
      ...playbackRoute
        .filter((point) => validCoordinate(point.latitude, point.longitude))
        .map((point): [number, number] => [point.longitude, point.latitude])
    ];
    const bounds = coords.reduce((result, coordinate) => result.extend(coordinate), new LngLatBounds(coords[0], coords[0]));
    const panelWide = window.innerWidth >= 900;
    map.fitBounds(bounds, {
      padding: { top: 140, right: panelWide ? 500 : 60, bottom: 80, left: panelWide ? 80 : 48 },
      maxZoom: 12.2,
      duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 650
    });
  }, [plan, vehicles, highlightIds, selectedId, playing, playbackRoute, layersEpoch]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const updatePlayback = (progress = playbackProgressRef?.current ?? playbackProgress) => {
      if (!map.getSource("route-played")) return;

      const selected = vehicles.find((vehicle) => vehicle.id === selectedId) ?? null;
      // Na comparação não há veículo escolhido: o carro que anda é o do dia em reprodução.
      const compared = !selected && compare?.replay && playbackRoute.length >= 2 ? compare.days[0] ?? null : null;
      const activeRoute =
        (selected || compared) && playbackRoute.length >= 2 ? playbackRoute : selected?.route ?? [];
      const activeStops =
        selected && playbackStops.length ? playbackStops : selected?.stops ?? [];

      const scrubbing = progress > 0.02 && progress < 0.98;
      const showCursor = Boolean(selected || compared) && (playing || replaying || scrubbing);
      const visibleStops = selected ? meaningfulStops(activeStops, 12) : [];
      const idleDay = Boolean(selected && !vehicleMoved(selected));
      const mappedRoute = selected || compared ? readableRoute(activeRoute) : [];

      const playbackRouteForCursor = mappedRoute.length >= 2 ? mappedRoute : activeRoute;
      const cursor = pointAtPlayback(playbackRouteForCursor, progress);
      const playbackTs = cursor?.timestamp ?? playbackRouteForCursor[0]?.timestamp ?? 0;
      // Pulou para um momento com o carro fora da tela: o mapa vai até ele.
      if (replaying && !playing && cursor && sought.current !== progress) {
        sought.current = progress;
        const place: [number, number] = [cursor.longitude, cursor.latitude];
        if (performance.now() - framedAt.current > 1500 && validCoordinate(cursor.latitude, cursor.longitude) && !map.getBounds().contains(place)) map.panTo(place);
      }

      const playedPoints = routeBetween(mappedRoute, compared && compare?.cut && progress >= compare.cut[0] ? compare.cut[0] : 0, progress).filter((point) =>
        validCoordinate(point.latitude, point.longitude)
      );
      const played = playedPoints.map(
        (point) => [point.longitude, point.latitude] as [number, number]
      );

      // O trecho reproduzido segue o mesmo traçado visível do veículo.
      (map.getSource("route-played") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: showCursor ? continuousTraceFeatures(playedPoints).map((feature) => (compared ? { ...feature, properties: { ...feature.properties, color: compared.color } } : feature)) : []
      });

      (map.getSource("journey") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features:
          selected && mappedRoute.length < 2 ? journeyFeatures(visibleStops) : []
      });

      (map.getSource("stops") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: visibleStops.map((stop, order) => ({
          type: "Feature" as const,
          properties: {
            number: stop.pointLabel ?? "",
            at: stop.timestamp,
            rest: Boolean(stop.rest),
            kind: stop.kind,
            isFuelStop: Boolean(stop.isFuelStop),
            isHotelStop: Boolean(stop.isHotelStop),
            isBase: Boolean(stop.baseName),
            durationLabel:
              idleDay && !stop.isFuelStop && !stop.isHotelStop
                ? "Não trabalhou"
                : stopDurationLabel(stop),
            durationMinutes: stop.durationMinutes,
            active: showCursor ? stop.timestamp <= playbackTs : false
          },
          geometry: {
            type: "Point" as const,
            coordinates: [stop.longitude, stop.latitude]
          }
        }))
      });

      const lastPlayed = playedPoints[playedPoints.length - 1];
      const trail = played.length >= 2 && !lastPlayed?.gapBefore ? played : null;
      const playbackHeading = trail
        ? headingBetween(
            { longitude: trail[trail.length - 2][0], latitude: trail[trail.length - 2][1] },
            { longitude: trail[trail.length - 1][0], latitude: trail[trail.length - 1][1] }
          )
        : selected && Number.isFinite(selected.heading)
          ? selected.heading
          : 0;
      const selectedVehicle = vehicles.find((vehicle) => vehicle.id === selectedId) ?? null;
      if (selectedVehicle && map.getSource("vehicles")) {
        const fallback =
          selectedVehicle.route.find((point) =>
            validCoordinate(point.latitude, point.longitude)
          ) ?? selectedVehicle.stops?.find((stop) => validCoordinate(stop.latitude, stop.longitude));
        const latitude = validCoordinate(selectedVehicle.latitude, selectedVehicle.longitude)
          ? selectedVehicle.latitude
          : fallback?.latitude;
        const longitude = validCoordinate(selectedVehicle.latitude, selectedVehicle.longitude)
          ? selectedVehicle.longitude
          : fallback?.longitude;
        const team = selectedVehicle.name.includes("·")
          ? selectedVehicle.name.split("·").slice(1).join("·").trim()
          : selectedVehicle.name;
        const showParked =
          !showCursor && validCoordinate(latitude ?? NaN, longitude ?? NaN);
        (map.getSource("vehicles") as GeoJSONSource).setData({
          type: "FeatureCollection",
          features: showParked
            ? [
                {
                  type: "Feature",
                  properties: {
                    id: selectedVehicle.id,
                    status: selectedVehicle.status,
                    alert: hasLostSignal(selectedVehicle),
                    icon: vehicleMoved(selectedVehicle) ? selectedVehicle.status : "idle",
                    shape: shapeOf(selectedVehicle.vehicleType),
                    ...signalOf(selectedVehicle),
                    selected: true,
                    heading: Number.isFinite(selectedVehicle.heading) ? selectedVehicle.heading : 0,
                    plate: selectedVehicle.plate,
                    team: selectedVehicle.team?.prefix || team || selectedVehicle.name,
                    name: selectedVehicle.name
                  },
                  geometry: {
                    type: "Point",
                    coordinates: [longitude!, latitude!]
                  }
                }
              ]
            : []
        });
      }

      (map.getSource("playback") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features:
          showCursor && cursor && validCoordinate(cursor.latitude, cursor.longitude)
            ? [
                {
                  type: "Feature",
                  properties: {
                    playing,
                    status: cursor?.moving ? "moving" : selected?.status ?? "stopped",
                    icon: cursor?.moving
                      ? "moving"
                      : selected && !vehicleMoved(selected)
                        ? "idle"
                        : selected?.status ?? "stopped",
                    shape: shapeOf(selected?.vehicleType),
                    heading: playbackHeading
                  },
                  geometry: {
                    type: "Point",
                    coordinates: [cursor.longitude, cursor.latitude]
                  }
                }
              ]
            : []
      });
    };

    refreshPlaybackRef.current = () => updatePlayback();

    map.dragPan.enable();
    map.scrollZoom.enable();
    map.boxZoom.enable();
    map.doubleClickZoom.enable();
    map.touchZoomRotate.enable();
    map.keyboard.enable();

    if (!playing) {
      updatePlayback(playbackProgress);
      return;
    }

    let frame = 0;
    const tick = () => {
      updatePlayback(playbackProgressRef?.current ?? playbackProgress);
      if (playingRef.current) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [
    playbackProgress,
    playbackProgressRef,
    playing,
    replaying,
    playbackRoute,
    playbackStops,
    selectedId,
    vehicles,
    compare
  ]);

  return (
    <>
      <div ref={containerRef} className="operations-map" aria-label="Mapa de veículos e rotas" />
      {layersEpoch > 0 && mapRef.current ? <MapRuler map={mapRef.current} layersEpoch={layersEpoch} mark={mark} /> : null}
      {menuSpot ? (
        <MapContextMenu
          spot={menuSpot}
          onClose={closeMenu}
          onMark={(spot) => {
            closeMenu();
            setMark({ latitude: spot.latitude, longitude: spot.longitude });
          }}
          onPreview={(spot) => {
            closeMenu();
            setPreviewSpot(spot);
          }}
        />
      ) : null}
      {previewSpot ? (
        <Suspense fallback={null}>
          <MapPreview
            spot={previewSpot}
            vehicles={vehicles}
            plan={plan}
            glider={gliderRef.current}
            day={day}
            onClose={() => setPreviewSpot(null)}
            onSelect={(id) => {
              setPreviewSpot(null);
              onSelect(id);
            }}
          />
        </Suspense>
      ) : null}
    </>
  );
}
