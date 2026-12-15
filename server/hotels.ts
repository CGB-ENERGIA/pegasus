import { resolve } from "node:path";
import { bumpPlacesRevision, readPoiDisk, writePoiDisk } from "./poi-cache";

export interface Hotel {
  id: string;
  name: string;
  brand: string | null;
  latitude: number;
  longitude: number;
}

interface CacheEntry {
  savedAt: number;
  probeKey: string;
  hotels: Hotel[];
}

const DISK_TTL_MS = 12 * 60 * 60_000;
const REFRESH_AFTER_MS = 30 * 60_000;
const memory = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<Hotel[]>>();
let diskLoaded = false;
let seedCache: Hotel[] | null = null;

function roundCoord(value: number) {
  return Math.round(value * 100) / 100;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string) {
  return new Promise<T>((resolvePromise, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} excedeu ${ms}ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolvePromise(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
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

async function loadSeedHotels() {
  if (seedCache) return seedCache;
  try {
    const path = resolve(import.meta.dir, "../data/pois/hotels-seed.json");
    const file = Bun.file(path);
    if (!(await file.exists())) {
      seedCache = [];
      return seedCache;
    }
    seedCache = (await file.json()) as Hotel[];
    return seedCache;
  } catch {
    seedCache = [];
    return seedCache;
  }
}

function mergeHotels(groups: Hotel[][]) {
  const hotels: Hotel[] = [];
  const seen = new Set<string>();
  for (const group of groups) {
    for (const hotel of group) {
      const key = hotel.id || `${hotel.latitude.toFixed(5)},${hotel.longitude.toFixed(5)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hotels.push(hotel);
    }
  }
  return hotels;
}

async function fetchOverpassHotels(bounds: {
  west: number;
  south: number;
  east: number;
  north: number;
}) {
  const { west, south, east, north } = bounds;
  const span = Math.max(east - west, north - south);
  if (span > 2.5) {
    throw new Error("Área grande demais para Overpass.");
  }

  const query = `
    [out:json][timeout:12];
    (
      node["tourism"="hotel"](${south},${west},${north},${east});
      way["tourism"="hotel"](${south},${west},${north},${east});
      node["tourism"="motel"](${south},${west},${north},${east});
      way["tourism"="motel"](${south},${west},${north},${east});
      node["tourism"="guest_house"](${south},${west},${north},${east});
      way["tourism"="guest_house"](${south},${west},${north},${east});
    );
    out center tags;
  `;

  const endpoints = [
    "https://overpass.kumi.systems/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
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

  let lastError = "Falha ao consultar Overpass.";

  for (const endpoint of endpoints) {
    try {
      const response = await withTimeout(
        fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
            Accept: "application/json",
            "User-Agent": "PegasusOps/1.0 (fleet-hotels; local-ops-panel)"
          },
          body: `data=${encodeURIComponent(query)}`
        }),
        8_000,
        "Overpass"
      );
      if (!response.ok) {
        lastError = `Overpass respondeu ${response.status}`;
        continue;
      }
      const text = await response.text();
      if (!text.trim().startsWith("{")) {
        lastError = "Overpass devolveu resposta não-JSON.";
        continue;
      }
      const payload = JSON.parse(text) as OverpassPayload;
      const hotels: Hotel[] = [];
      const seen = new Set<string>();
      for (const element of payload.elements ?? []) {
        const latitude = element.lat ?? element.center?.lat;
        const longitude = element.lon ?? element.center?.lon;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
        const id = `osm-${element.type}-${element.id}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const tags = element.tags ?? {};
        hotels.push({
          id,
          name: tags.name || tags.brand || tags.operator || "Hotel",
          brand: tags.brand || tags.operator || tags.tourism || null,
          latitude: latitude!,
          longitude: longitude!
        });
      }
      return hotels;
    } catch (error) {
      lastError = error instanceof Error ? error.message : lastError;
    }
  }

  throw new Error(lastError);
}

async function fetchPhotonAround(
  latitude: number,
  longitude: number,
  bounds: { west: number; south: number; east: number; north: number },
  query: string
) {
  const params = new URLSearchParams({
    q: query,
    lat: String(latitude),
    lon: String(longitude),
    limit: "30",
    lang: "en"
  });

  const response = await withTimeout(
    fetch(`https://photon.komoot.io/api/?${params}`, {
      headers: {
        Accept: "application/json",
        "User-Agent": "PegasusOps/1.0 (fleet-hotels; local-ops-panel)"
      }
    }),
    8_000,
    "Photon"
  );
  if (!response.ok) return [] as Hotel[];

  const payload = (await response.json()) as {
    features?: Array<{
      geometry?: { coordinates?: [number, number] };
      properties?: {
        osm_id?: number;
        osm_type?: string;
        name?: string;
        city?: string;
        type?: string;
        osm_value?: string;
      };
    }>;
  };

  const hotels: Hotel[] = [];
  for (const feature of payload.features ?? []) {
    const coordinates = feature.geometry?.coordinates;
    if (!coordinates || coordinates.length < 2) continue;
    const [lon, lat] = coordinates;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (!inBounds(lat, lon, bounds)) continue;
    const props = feature.properties ?? {};
    const id = `photon-${props.osm_type ?? "n"}-${props.osm_id ?? `${lat},${lon}`}`;
    hotels.push({
      id,
      name: props.name || "Hotel",
      brand: props.osm_value || props.type || props.city || "hotel",
      latitude: lat,
      longitude: lon
    });
  }
  return hotels;
}

async function fetchPhotonHotels(
  bounds: {
    west: number;
    south: number;
    east: number;
    north: number;
  },
  probes: Array<{ latitude: number; longitude: number }> = []
) {
  const probePoints =
    probes.length > 0
      ? probes.slice(0, 5).map((point) => [point.latitude, point.longitude] as [number, number])
      : ([
          [(bounds.south + bounds.north) / 2, (bounds.west + bounds.east) / 2],
          [bounds.south + (bounds.north - bounds.south) * 0.3, bounds.west + (bounds.east - bounds.west) * 0.3],
          [bounds.south + (bounds.north - bounds.south) * 0.7, bounds.west + (bounds.east - bounds.west) * 0.7]
        ] as Array<[number, number]>);

  const hotels: Hotel[] = [];
  const seen = new Set<string>();
  const batches = await Promise.all(
    probePoints.map(async ([lat, lng]) => {
      try {
        return await fetchPhotonAround(lat, lng, bounds, "hotel");
      } catch {
        return [] as Hotel[];
      }
    })
  );

  for (const batch of batches) {
    for (const hotel of batch) {
      if (seen.has(hotel.id)) continue;
      seen.add(hotel.id);
      hotels.push(hotel);
    }
  }

  return hotels;
}

function boundsKey(bounds: { west: number; south: number; east: number; north: number }) {
  return `${roundCoord(bounds.west)},${roundCoord(bounds.south)},${roundCoord(bounds.east)},${roundCoord(bounds.north)}`;
}

function probeKeyOf(probes: Array<{ latitude: number; longitude: number }>) {
  return probes
    .slice(0, 6)
    .map((point) => `${roundCoord(point.latitude)},${roundCoord(point.longitude)}`)
    .join("|");
}

async function loadDisk() {
  if (diskLoaded) return;
  diskLoaded = true;
  const entries = await readPoiDisk<CacheEntry>("hotels.json");
  for (const [key, entry] of Object.entries(entries)) {
    if (!entry?.hotels || !Number.isFinite(entry.savedAt)) continue;
    if (Date.now() - entry.savedAt > DISK_TTL_MS) continue;
    memory.set(key, { ...entry, probeKey: entry.probeKey ?? "" });
  }
}

async function persist() {
  const entries: Record<string, CacheEntry> = {};
  for (const [key, entry] of memory) entries[key] = entry;
  await writePoiDisk("hotels.json", entries);
}

function freshEntry(key: string) {
  const entry = memory.get(key);
  if (!entry) return null;
  if (Date.now() - entry.savedAt > DISK_TTL_MS) return null;
  return entry;
}

async function refreshHotels(
  key: string,
  bounds: { west: number; south: number; east: number; north: number },
  probes: Array<{ latitude: number; longitude: number }>,
  probeKey: string
) {
  const inflightKey = `${key}|${probeKey}`;
  const pending = inflight.get(inflightKey);
  if (pending) return pending;

  const task = (async () => {
    const seed = (await loadSeedHotels()).filter((hotel) =>
      inBounds(hotel.latitude, hotel.longitude, bounds)
    );
    let live: Hotel[] = [];
    try {
      live = await fetchPhotonHotels(bounds, probes);
    } catch {
      live = [];
    }
    if (!live.length) {
      try {
        live = await fetchOverpassHotels(bounds);
      } catch {
        live = [];
      }
    }
    const hotels = mergeHotels([live, seed]);
    const previous = memory.get(key);
    if (!previous || !probeKey || previous.probeKey === probeKey || hotels.length >= previous.hotels.length) {
      memory.set(key, { savedAt: Date.now(), probeKey, hotels });
      await persist();
      bumpPlacesRevision();
    }
    return hotels;
  })().finally(() => {
    inflight.delete(inflightKey);
  });

  inflight.set(inflightKey, task);
  return task;
}

export async function peekHotels(bounds: {
  west: number;
  south: number;
  east: number;
  north: number;
}) {
  await loadDisk();
  const entry = freshEntry(boundsKey(bounds));
  return entry?.hotels ?? null;
}

export async function fetchHotels(
  bounds: {
    west: number;
    south: number;
    east: number;
    north: number;
  },
  probes: Array<{ latitude: number; longitude: number }> = []
) {
  const west = roundCoord(bounds.west);
  const south = roundCoord(bounds.south);
  const east = roundCoord(bounds.east);
  const north = roundCoord(bounds.north);
  const key = `${west},${south},${east},${north}`;
  const probeKey = probeKeyOf(probes);
  const rounded = { west, south, east, north };

  await loadDisk();
  const cached = freshEntry(key);
  if (cached && (!probeKey || cached.probeKey === probeKey || Boolean(cached.probeKey))) {
    if (Date.now() - cached.savedAt > REFRESH_AFTER_MS) {
      void refreshHotels(key, rounded, probes, probeKey || cached.probeKey);
    }
    return cached.hotels;
  }

  return refreshHotels(key, rounded, probes, probeKey);
}
