import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const cacheDirectory = resolve(import.meta.dir, "../data/cache");

let revision = 0;

export function placesRevision() {
  return revision;
}

export function bumpPlacesRevision() {
  revision += 1;
}

export async function readPoiDisk<T>(name: string): Promise<Record<string, T>> {
  try {
    const file = Bun.file(resolve(cacheDirectory, name));
    if (!(await file.exists())) return {};
    const parsed = (await file.json()) as { entries?: Record<string, T> };
    return parsed.entries && typeof parsed.entries === "object" ? parsed.entries : {};
  } catch {
    return {};
  }
}

export async function writePoiDisk<T>(name: string, entries: Record<string, T>) {
  try {
    await mkdir(cacheDirectory, { recursive: true });
    const path = resolve(cacheDirectory, name);
    await Bun.write(path, JSON.stringify({ entries }));
  } catch {
    // O cache em memória continua valendo se o disco falhar.
  }
}
