import type { Mesh, Scene } from "three";
import { buildHouses, type PlacedHouse } from "./houses";
import { TILE_ZOOM, loadHouses, tilePlace, type Building } from "./open-tiles";
import { photoColor } from "./satellite";

/** Ergue a cidade em volta de quem olha, um quarteirão por quadro, e desmonta o que ficou para trás. */

/** Lado de cada pedaço: um décimo do bloco, uns 240 m. */
const PIECES = 10;
const RISE_MS = 700;

interface Piece {
  /** Centro, em metros da cena. */
  x: number;
  y: number;
  buildings: Building[];
  state: "waiting" | "painting" | "ready" | "standing";
  photos: PlacedHouse["photo"][];
  mesh: Mesh | null;
  builtAt: number;
}

export interface TownOptions {
  scene: Scene;
  reach: number;
  motionless: boolean;
  place(longitude: number, latitude: number): { x: number; y: number };
  /** Altitude do chão, ou null se o relevo dali ainda não chegou. */
  ground(longitude: number, latitude: number): number | null;
}

export function createTown({ scene, reach, motionless, place, ground }: TownOptions) {
  const asked = new Set<string>();
  const pieces = new Map<string, Piece>();
  let closed = false;

  const ask = (x: number, y: number) => {
    const key = `${x}/${y}`;
    if (asked.has(key)) return;
    asked.add(key);
    loadHouses({ x, y })
      .then((buildings) => {
        if (closed) return;
        for (const building of buildings) {
          const [longitude, latitude] = building.ring[0];
          const at = tilePlace(longitude, latitude);
          const id = `${Math.floor(at.x * PIECES)}/${Math.floor(at.y * PIECES)}`;
          let piece = pieces.get(id);
          if (!piece) {
            const spot = place(longitude, latitude);
            pieces.set(id, (piece = { ...spot, buildings: [], state: "waiting", photos: [], mesh: null, builtAt: 0 }));
          }
          piece.buildings.push(building);
        }
      })
      // Sem contornos aqui: fica só a foto. Uma nova volta tenta outra vez.
      .catch(() => asked.delete(key));
  };

  const drop = (piece: Piece) => {
    if (piece.mesh) {
      scene.remove(piece.mesh);
      piece.mesh.geometry.dispose();
    }
    piece.mesh = null;
    if (piece.state === "standing") piece.state = "ready";
  };

  const raise = (piece: Piece, now: number) => {
    const placed: PlacedHouse[] = [];
    let floor = Infinity;
    for (const [index, building] of piece.buildings.entries()) {
      const height = ground(...building.ring[0]);
      if (height === null) return false;
      floor = Math.min(floor, height);
      placed.push({
        building,
        ring: building.ring.map(([longitude, latitude]) => {
          const at = place(longitude, latitude);
          return [at.x - piece.x, at.y - piece.y] as const;
        }),
        ground: height,
        photo: piece.photos[index] ?? null
      });
    }
    for (const house of placed) house.ground -= floor;
    piece.mesh = buildHouses(placed);
    piece.state = "standing";
    piece.builtAt = now;
    if (piece.mesh) {
      piece.mesh.position.set(piece.x, piece.y, floor);
      if (!motionless) piece.mesh.scale.z = 0.01;
      scene.add(piece.mesh);
    }
    return true;
  };

  return {
    /** Chamado a cada quadro com o lugar para onde se olha. */
    update(longitude: number, latitude: number, now: number) {
      const at = tilePlace(longitude, latitude);
      const span = (reach / (40_075_017 * Math.cos((latitude * Math.PI) / 180))) * 2 ** TILE_ZOOM;
      for (let x = Math.floor(at.x - span); x <= Math.floor(at.x + span); x += 1)
        for (let y = Math.floor(at.y - span); y <= Math.floor(at.y + span); y += 1) ask(x, y);

      const eye = place(longitude, latitude);
      let next: Piece | null = null;
      let nearest = reach;
      for (const piece of pieces.values()) {
        const away = Math.hypot(piece.x - eye.x, piece.y - eye.y);
        if (piece.state === "standing") {
          if (away > reach * 1.5) drop(piece);
          else if (piece.mesh && piece.mesh.scale.z < 1) {
            const part = Math.min(1, (now - piece.builtAt) / RISE_MS);
            piece.mesh.scale.z = Math.max(0.01, 1 - (1 - part) ** 4);
          }
          continue;
        }
        if (away > reach) continue;
        if (piece.state === "waiting") {
          piece.state = "painting";
          void Promise.all(
            piece.buildings.map(({ ring }) =>
              photoColor(ring.reduce((sum, [x]) => sum + x, 0) / ring.length, ring.reduce((sum, [, y]) => sum + y, 0) / ring.length)
            )
          ).then((photos) => {
            piece.photos = photos;
            piece.state = "ready";
          });
        } else if (piece.state === "ready" && away < nearest) [next, nearest] = [piece, away];
      }
      if (next) raise(next, now);
    },
    close() {
      closed = true;
      for (const piece of pieces.values()) drop(piece);
      pieces.clear();
    }
  };
}
