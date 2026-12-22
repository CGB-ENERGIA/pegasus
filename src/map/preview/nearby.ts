import type { Vehicle } from "../../types";
import { nearestBase } from "../bases";
import { distanceMeters } from "../fuel";
import { hasPosition } from "../position";

/** O que existe em volta do ponto aberto no preview. */

export const NEARBY_M = 1500;
/** Mais que isto num pátio só empilha modelos. */
const MAX_VEHICLES = 40;

export function nearbyVehicles(vehicles: readonly Vehicle[], latitude: number, longitude: number) {
  return vehicles
    .filter(hasPosition)
    .map((vehicle) => ({ vehicle, meters: distanceMeters(latitude, longitude, vehicle.latitude, vehicle.longitude) }))
    .filter(({ meters }) => meters <= NEARBY_M)
    .sort((a, b) => a.meters - b.meters)
    .slice(0, MAX_VEHICLES);
}

const decimal = (value: number) => value.toFixed(5).replace(".", ",");

export function describePlace(latitude: number, longitude: number, vehicle: Vehicle | null) {
  const base = nearestBase(latitude, longitude);
  const title = vehicle
    ? [vehicle.team?.prefix, vehicle.plate].filter(Boolean).join(" · ")
    : base
      ? `Base ${base.name}`
      : "Ponto no mapa";
  return { title, coordinates: `${decimal(latitude)}, ${decimal(longitude)}` };
}

/** Etiqueta na tela: centro em x, base em y. */
export interface LabelBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Quais etiquetas cabem sem encobrir outra, dando a vez às primeiras da lista. */
export function freeLabels(boxes: readonly LabelBox[]): boolean[] {
  const kept: LabelBox[] = [];
  return boxes.map((box) => {
    const free = kept.every(
      (other) => Math.abs(other.x - box.x) >= (other.width + box.width) / 2 + 4 || Math.abs(other.y - box.y) >= (other.height + box.height) / 2 + 4
    );
    if (free) kept.push(box);
    return free;
  });
}

export const streetViewUrl = (latitude: number, longitude: number) =>
  `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${latitude.toFixed(6)},${longitude.toFixed(6)}`;
