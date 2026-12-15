import { getJson, putJson } from "./storage";

let revision = 0;

export function placesRevision() {
  return revision;
}

export function bumpPlacesRevision() {
  revision += 1;
}

export async function readPoiDisk<T>(name: string): Promise<Record<string, T>> {
  const parsed = await getJson<{ entries?: Record<string, T> }>(`cache/${name}`);
  return parsed?.entries && typeof parsed.entries === "object" ? parsed.entries : {};
}

export async function writePoiDisk<T>(name: string, entries: Record<string, T>) {
  try {
    await putJson(`cache/${name}`, { entries });
  } catch {
    // O cache em memória continua valendo se o armazenamento falhar.
  }
}
