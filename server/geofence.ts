/** Cerca virtual cadastrada na TrackCEO, lida pela listagem (/api/geofence/list). Só leitura. */
export interface GeofenceRecord {
  id: string | number;
  name: string;
  type: number;
  parameter: string;
}

export type Geofence =
  | { id: string; name: string; kind: "circle"; lon: number; lat: number; radiusM: number }
  | { id: string; name: string; kind: "polygon"; points: Array<[number, number]> }
  | { id: string; name: string; kind: "unknown"; raw: string };

const validLon = (v: number) => Number.isFinite(v) && Math.abs(v) <= 180;
const validLat = (v: number) => Number.isFinite(v) && Math.abs(v) <= 90;
const MAX_RADIUS_M = 5000;

/** Tipo 2 = círculo ("lon,lat,raio_m"); tipo 3 = polígono ("lon,lat;lon,lat;…"). Entrada inválida vira "unknown". */
export function parseGeofence(record: GeofenceRecord): Geofence {
  const id = String(record.id);
  const name = String(record.name ?? "").trim();
  const raw = String(record.parameter ?? "");
  const unknown: Geofence = { id, name, kind: "unknown", raw };

  if (record.type === 2) {
    const [lon, lat, radius] = raw.split(",").map((part) => Number(part.trim()));
    if (!validLon(lon) || !validLat(lat) || !Number.isFinite(radius) || radius <= 0 || radius > MAX_RADIUS_M) return unknown;
    return { id, name, kind: "circle", lon, lat, radiusM: radius };
  }

  if (record.type === 3) {
    const points: Array<[number, number]> = [];
    for (const pair of raw.split(";")) {
      const [lon, lat] = pair.split(",").map((part) => Number(part.trim()));
      if (!validLon(lon) || !validLat(lat)) return unknown;
      points.push([lon, lat]);
    }
    return points.length >= 3 ? { id, name, kind: "polygon", points } : unknown;
  }

  return unknown;
}
