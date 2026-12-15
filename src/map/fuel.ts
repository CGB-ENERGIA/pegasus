import type { FuelStation, StopPoint } from "../types";

const EARTH_RADIUS_M = 6371000;
const FUEL_MATCH_RADIUS_M = 120;
/** Abastecimento típico; acima disso tende a ser pernoite/oficina, não posto. */
const FUEL_MAX_DURATION_MINUTES = 90;

function toRadians(value: number) {
  return (value * Math.PI) / 180;
}

export function distanceMeters(
  latitudeA: number,
  longitudeA: number,
  latitudeB: number,
  longitudeB: number
) {
  const dLat = toRadians(latitudeB - latitudeA);
  const dLon = toRadians(longitudeB - longitudeA);
  const lat1 = toRadians(latitudeA);
  const lat2 = toRadians(latitudeB);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function nearestFuelStation(
  latitude: number,
  longitude: number,
  stations: FuelStation[],
  radiusMeters = FUEL_MATCH_RADIUS_M
) {
  let best: { station: FuelStation; distance: number } | null = null;
  for (const station of stations) {
    const distance = distanceMeters(
      latitude,
      longitude,
      station.latitude,
      station.longitude
    );
    if (distance > radiusMeters) continue;
    if (!best || distance < best.distance) {
      best = { station, distance };
    }
  }
  return best;
}

export function annotateStopsWithFuel(stops: StopPoint[], stations: FuelStation[]): StopPoint[] {
  const list = Array.isArray(stations) ? stations : [];
  return stops.map((stop) => {
    // Abastecimento do cartão (fuelRefillId) tem prioridade e não é sobrescrito pelo POI.
    if (stop.fuelRefillId || stop.kind !== "stop" || stop.anchor || stop.durationMinutes <= 0) {
      return stop;
    }
    if (stop.durationMinutes > FUEL_MAX_DURATION_MINUTES) {
      return { ...stop, isFuelStop: false, fuelStationName: null };
    }
    const match = nearestFuelStation(stop.latitude, stop.longitude, list);
    if (!match) {
      return { ...stop, isFuelStop: false, fuelStationName: null };
    }
    return {
      ...stop,
      isFuelStop: true,
      fuelStationName: match.station.name,
      title: `Abastecimento · ${stop.durationMinutes >= 60 ? `${(stop.durationMinutes / 60).toFixed(1)} h` : `${stop.durationMinutes} min`}`
    };
  });
}

export function boundsFromPoints(
  points: Array<{ latitude: number; longitude: number }>
) {
  if (!points.length) return null;
  let west = points[0].longitude;
  let east = points[0].longitude;
  let south = points[0].latitude;
  let north = points[0].latitude;
  for (const point of points) {
    west = Math.min(west, point.longitude);
    east = Math.max(east, point.longitude);
    south = Math.min(south, point.latitude);
    north = Math.max(north, point.latitude);
  }
  const pad = 0.08;
  return {
    west: west - pad,
    south: south - pad,
    east: east + pad,
    north: north + pad
  };
}

function validPoiPoint(point: { latitude: number; longitude: number }) {
  return (
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    Math.abs(point.latitude) <= 90 &&
    Math.abs(point.longitude) <= 180 &&
    !(point.latitude === 0 && point.longitude === 0)
  );
}

/** Bounds estáveis para Overpass/Photon — evita bbox continental que derruba a API. */
export function poiBoundsFromPoints(
  points: Array<{ latitude: number; longitude: number }>,
  maxSpanDegrees = 1.6
) {
  const valid = points.filter(validPoiPoint);
  if (!valid.length) return null;

  const lats = valid.map((point) => point.latitude).sort((a, b) => a - b);
  const lngs = valid.map((point) => point.longitude).sort((a, b) => a - b);
  const medianLat = lats[Math.floor(lats.length / 2)];
  const medianLng = lngs[Math.floor(lngs.length / 2)];
  const half = maxSpanDegrees / 2;

  const clustered = valid.filter(
    (point) =>
      Math.abs(point.latitude - medianLat) <= half &&
      Math.abs(point.longitude - medianLng) <= half
  );

  const bounds = boundsFromPoints(clustered.length ? clustered : valid);
  if (!bounds) return null;

  const width = bounds.east - bounds.west;
  const height = bounds.north - bounds.south;
  if (width <= maxSpanDegrees && height <= maxSpanDegrees) return bounds;

  return {
    west: medianLng - half,
    east: medianLng + half,
    south: medianLat - half,
    north: medianLat + half
  };
}

/** Células mais densas da frota — para buscar hotéis perto de onde a operação concentra. */
export function densestPoiCells(
  points: Array<{ latitude: number; longitude: number }>,
  cellSizeDegrees = 0.45,
  limit = 4
) {
  const valid = points.filter(validPoiPoint);
  const cells = new Map<
    string,
    { count: number; latSum: number; lngSum: number }
  >();

  for (const point of valid) {
    const latKey = Math.round(point.latitude / cellSizeDegrees) * cellSizeDegrees;
    const lngKey = Math.round(point.longitude / cellSizeDegrees) * cellSizeDegrees;
    const key = `${latKey.toFixed(2)},${lngKey.toFixed(2)}`;
    const current = cells.get(key) ?? { count: 0, latSum: 0, lngSum: 0 };
    current.count += 1;
    current.latSum += point.latitude;
    current.lngSum += point.longitude;
    cells.set(key, current);
  }

  return [...cells.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .map((cell) => ({
      latitude: cell.latSum / cell.count,
      longitude: cell.lngSum / cell.count,
      count: cell.count
    }));
}
