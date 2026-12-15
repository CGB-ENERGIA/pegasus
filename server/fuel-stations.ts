import { resolve } from "node:path";
import { bumpPlacesRevision, readPoiDisk, writePoiDisk } from "./poi-cache";

export interface FuelStation {
  id: string;
  name: string;
  brand: string | null;
  latitude: number;
  longitude: number;
}

interface CacheEntry {
  savedAt: number;
  stations: FuelStation[];
}

const DISK_TTL_MS = 12 * 60 * 60_000;
const REFRESH_AFTER_MS = 30 * 60_000;
const memory = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<FuelStation[]>>();
let diskLoaded = false;
let seedCache: FuelStation[] | null = null;

function roundCoord(value: number) {
  return Math.round(value * 100) / 100;
}

function inBounds(
  latitude: number,
  longitude: number,
  bounds: { west: number; south: number; east: number; north: number },
  pad = 0.05
) {
  return (
    latitude >= bounds.south - pad &&
    latitude <= bounds.north + pad &&
    longitude >= bounds.west - pad &&
    longitude <= bounds.east + pad
  );
}

async function loadSeedStations() {
  if (seedCache) return seedCache;
  try {
    const path = resolve(import.meta.dir, "../data/pois/fuel-seed.json");
    const file = Bun.file(path);
    if (!(await file.exists())) {
      seedCache = [];
      return seedCache;
    }
    seedCache = (await file.json()) as FuelStation[];
    return seedCache;
  } catch {
    seedCache = [];
    return seedCache;
  }
}

function mergeStations(groups: FuelStation[][]) {
  const stations: FuelStation[] = [];
  const seen = new Set<string>();
  for (const group of groups) {
    for (const station of group) {
      const key =
        station.id || `${station.latitude.toFixed(5)},${station.longitude.toFixed(5)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      stations.push(station);
    }
  }
  return stations;
}

async function fetchOverpassStations(bounds: {
  west: number;
  south: number;
  east: number;
  north: number;
}) {
  const { west, south, east, north } = bounds;
  const query = `
    [out:json][timeout:25];
    (
      node["amenity"="fuel"](${south},${west},${north},${east});
      way["amenity"="fuel"](${south},${west},${north},${east});
    );
    out center tags;
  `;

  const endpoints = [
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://overpass-api.de/api/interpreter"
  ];

  type OverpassPayload = {
    elements?: Array<{
      id: number;
      type: string;
      lat?: number;
      lon?: number;
      center?: { lat: number; lon: number };
      tags?: Record<string, string>;
    }>;
  };

  let payload: OverpassPayload | null = null;
  let lastError = "Falha ao consultar Overpass.";

  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          "User-Agent": "PegasusOps/1.0 (fleet-fuel-stops; local-ops-panel)"
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(12_000)
      });
      if (!response.ok) {
        lastError = `Overpass respondeu ${response.status}`;
        continue;
      }
      payload = (await response.json()) as OverpassPayload;
      break;
    } catch (error) {
      lastError = error instanceof Error ? error.message : lastError;
    }
  }

  if (!payload) {
    throw new Error(lastError);
  }

  const stations: FuelStation[] = [];
  for (const element of payload.elements ?? []) {
    const latitude = element.lat ?? element.center?.lat;
    const longitude = element.lon ?? element.center?.lon;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
    const tags = element.tags ?? {};
    stations.push({
      id: `${element.type}-${element.id}`,
      name: tags.name || tags.brand || tags.operator || "Posto de combustível",
      brand: tags.brand || tags.operator || null,
      latitude: latitude!,
      longitude: longitude!
    });
  }

  return stations;
}

function boundsKey(bounds: { west: number; south: number; east: number; north: number }) {
  return `${roundCoord(bounds.west)},${roundCoord(bounds.south)},${roundCoord(bounds.east)},${roundCoord(bounds.north)}`;
}

async function loadDisk() {
  if (diskLoaded) return;
  diskLoaded = true;
  const entries = await readPoiDisk<CacheEntry>("fuel-stations.json");
  for (const [key, entry] of Object.entries(entries)) {
    if (!entry?.stations || !Number.isFinite(entry.savedAt)) continue;
    if (Date.now() - entry.savedAt > DISK_TTL_MS) continue;
    memory.set(key, entry);
  }
}

async function persist() {
  const entries: Record<string, CacheEntry> = {};
  for (const [key, entry] of memory) entries[key] = entry;
  await writePoiDisk("fuel-stations.json", entries);
}

function freshEntry(key: string) {
  const entry = memory.get(key);
  if (!entry) return null;
  if (Date.now() - entry.savedAt > DISK_TTL_MS) return null;
  return entry;
}

async function refreshFuelStations(key: string, bounds: {
  west: number;
  south: number;
  east: number;
  north: number;
}) {
  const pending = inflight.get(key);
  if (pending) return pending;

  const task = (async () => {
    const seed = (await loadSeedStations()).filter((station) =>
      inBounds(station.latitude, station.longitude, bounds)
    );
    let live: FuelStation[] = [];
    try {
      live = await fetchOverpassStations(bounds);
    } catch {
      live = [];
    }
    const stations = mergeStations([live, seed]);
    memory.set(key, { savedAt: Date.now(), stations });
    await persist();
    bumpPlacesRevision();
    return stations;
  })().finally(() => {
    inflight.delete(key);
  });

  inflight.set(key, task);
  return task;
}

export async function peekFuelStations(bounds: {
  west: number;
  south: number;
  east: number;
  north: number;
}) {
  await loadDisk();
  const entry = freshEntry(boundsKey(bounds));
  return entry?.stations ?? null;
}

export async function fetchFuelStations(bounds: {
  west: number;
  south: number;
  east: number;
  north: number;
}) {
  const west = roundCoord(bounds.west);
  const south = roundCoord(bounds.south);
  const east = roundCoord(bounds.east);
  const north = roundCoord(bounds.north);
  const key = `${west},${south},${east},${north}`;
  const rounded = { west, south, east, north };

  await loadDisk();
  const cached = freshEntry(key);
  if (cached) {
    if (Date.now() - cached.savedAt > REFRESH_AFTER_MS) {
      void refreshFuelStations(key, rounded);
    }
    return cached.stations;
  }

  return refreshFuelStations(key, rounded);
}
