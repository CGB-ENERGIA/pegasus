import type { TrailPoint, Vehicle } from "../types";
import { distanceMeters } from "./fuel";
import { plausibleMeters } from "./travel";

/**
 * Onde desenhar cada veículo a cada instante. O sinal chega de tempos em tempos; entre um e outro o carro desliza do
 * lugar antigo ao novo, pelos pontos do rastro. Fica sempre um pouco atrás do último sinal, nunca à frente dele.
 */

export type GlideSpot = Pick<Vehicle, "id" | "longitude" | "latitude" | "heading" | "lastUpdate" | "status" | "trail">;
export interface Pose {
  longitude: number;
  latitude: number;
  heading: number;
}
/** Veículo que acabou de sair ou de parar. */
export interface MotionEvent {
  id: string;
  status: "moving" | "stopped";
}

type Point = [number, number];

interface Track {
  spot: GlideSpot;
  /** Caminho a percorrer, do ponto em que o carro estava ao último sinal. */
  points: Point[];
  /** Metros do começo até cada ponto. */
  reached: number[];
  startedAt: number;
  duration: number;
  fromHeading: number;
  /** Decidido na partida: mudar no meio do trecho faria o carro pular. */
  braking: boolean;
}

/** Sem sinal por mais que isto, não se sabe por onde ele foi: vai direto. */
const MAX_GAP_MS = 5 * 60_000;
const MIN_MS = 6_000;
const MAX_MS = 60_000;
const FIRST_MS = 20_000;
/** Antes e depois da esquina, a frente do carro vira ao longo deste trecho. */
const TURN_M = 14;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const angleBetween = (from: number, to: number) => ((to - from + 540) % 360) - 180;
const samePoint = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];

function bearing([fromX, fromY]: Point, [toX, toY]: Point) {
  const x = (toX - fromX) * Math.cos((fromY * Math.PI) / 180);
  return ((Math.atan2(x, toY - fromY) * 180) / Math.PI + 360) % 360;
}

function measure(points: Point[]) {
  const reached = [0];
  for (let index = 1; index < points.length; index += 1) {
    const [a, b] = [points[index - 1], points[index]];
    reached.push(reached[index - 1] + distanceMeters(a[1], a[0], b[1], b[0]));
  }
  return reached;
}

function pointAlong({ points, reached }: Pick<Track, "points" | "reached">, meters: number): Point {
  const next = reached.findIndex((value) => value >= meters);
  if (next < 0) return points[points.length - 1];
  if (next === 0) return points[0];
  const part = (meters - reached[next - 1]) / (reached[next] - reached[next - 1] || 1);
  const [a, b] = [points[next - 1], points[next]];
  return [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part];
}

const still = (spot: GlideSpot, now: number): Track => ({
  spot,
  points: [[spot.longitude, spot.latitude]],
  reached: [0],
  startedAt: now,
  duration: 0,
  fromHeading: spot.heading || 0,
  braking: false
});

const progress = (track: Track, now: number) => {
  if (!track.duration) return 1;
  const linear = clamp((now - track.startedAt) / track.duration, 0, 1);
  // Quem parou chega freando; quem segue rodando mantém o passo até o próximo sinal.
  return track.braking ? 1 - (1 - linear) ** 2 : linear;
};

function poseOf(track: Track, now: number): Pose {
  const { spot, points, reached, fromHeading } = track;
  const part = progress(track, now);
  if (part >= 1) return { longitude: spot.longitude, latitude: spot.latitude, heading: spot.heading || 0 };
  const total = reached[reached.length - 1];
  const meters = total * part;
  const [longitude, latitude] = pointAlong(track, meters);
  const reach = Math.min(TURN_M, total / 4);
  const ahead = bearing(pointAlong(track, Math.max(0, meters - reach)), pointAlong(track, Math.min(total, meters + reach)));
  // Sai na direção em que estava e chega na que o aparelho informou.
  const turnIn = clamp(meters / (reach || 1), 0, 1);
  const turnOut = clamp((total - meters) / (reach || 1), 0, 1);
  let heading = fromHeading + angleBetween(fromHeading, ahead) * turnIn;
  heading += angleBetween(spot.heading || 0, heading) * (turnOut - 1);
  return { longitude, latitude, heading: (heading + 360) % 360 };
}

/** Pontos do caminho que o carro ainda não alcançou. */
const remaining = (track: Track, now: number) => {
  const part = progress(track, now);
  if (part >= 1) return [];
  const meters = track.reached[track.reached.length - 1] * part;
  return track.points.filter((_, index) => index > 0 && track.reached[index] > meters);
};

function depart(from: Pose, path: Point[], spot: GlideSpot, now: number, duration: number): Track {
  const points: Point[] = [[from.longitude, from.latitude]];
  for (const point of path) if (!samePoint(points[points.length - 1], point)) points.push(point);
  return {
    spot,
    points,
    reached: measure(points),
    startedAt: now,
    duration: points.length > 1 ? duration : 0,
    fromHeading: from.heading,
    braking: spot.status !== "moving"
  };
}

const trailBetween = (trail: readonly TrailPoint[] | undefined, after: number, before: number): Point[] =>
  (trail ?? []).filter(([, , at]) => at > after && at < before).map(([x, y]) => [x, y]);

function firstTrack(spot: GlideSpot, now: number): Track {
  const from = spot.trail?.[spot.trail.length - 2];
  if (!from || spot.status !== "moving" || spot.lastUpdate - from[2] > MAX_GAP_MS) return still(spot, now);
  const target: Point = [spot.longitude, spot.latitude];
  const heading = bearing([from[0], from[1]], target);
  return depart({ longitude: from[0], latitude: from[1], heading }, [target], spot, now, FIRST_MS);
}

export function createGlider(motionless = false) {
  let tracks = new Map<string, Track>();

  return {
    /** Recebe as posições novas; devolve quem acabou de sair ou de parar. */
    update(spots: readonly GlideSpot[], now: number): MotionEvent[] {
      const events: MotionEvent[] = [];
      const next = new Map<string, Track>();
      for (const spot of spots) {
        const track = tracks.get(spot.id);
        if (motionless || !track) {
          next.set(spot.id, motionless ? still(spot, now) : firstTrack(spot, now));
          continue;
        }
        const before = track.spot;
        const pair = `${before.status}>${spot.status}`;
        if (pair === "stopped>moving" || pair === "moving>stopped") events.push({ id: spot.id, status: spot.status as MotionEvent["status"] });

        if (before.longitude === spot.longitude && before.latitude === spot.latitude) {
          next.set(spot.id, { ...track, spot });
          continue;
        }
        const gap = spot.lastUpdate - before.lastUpdate;
        const possible =
          gap > 0 &&
          gap <= MAX_GAP_MS &&
          plausibleMeters({ ...before, timestamp: before.lastUpdate }, { ...spot, timestamp: spot.lastUpdate }) > 0;
        next.set(
          spot.id,
          possible
            ? depart(
                poseOf(track, now),
                [...remaining(track, now), ...trailBetween(spot.trail, before.lastUpdate, spot.lastUpdate), [spot.longitude, spot.latitude]],
                spot,
                now,
                clamp(gap, MIN_MS, MAX_MS)
              )
            : still(spot, now)
        );
      }
      tracks = next;
      return events;
    },

    at(id: string, now: number): Pose | null {
      const track = tracks.get(id);
      return track ? poseOf(track, now) : null;
    },

    /** Ainda há alguém a caminho? */
    active: (now: number) => [...tracks.values()].some((track) => now - track.startedAt < track.duration),

    /** Quem está a caminho agora, ou chegou há menos de `tail` ms. */
    travelling: (now: number, tail = 0) =>
      [...tracks].filter(([, track]) => track.duration && now - track.startedAt < track.duration + tail).map(([id]) => id),

    /** O rastro até onde o carro aparece: o trecho que falta percorrer na tela ainda não acendeu. */
    travelled(spot: GlideSpot, now: number): TrailPoint[] {
      const track = tracks.get(spot.id);
      const trail = spot.trail ?? [];
      const ahead = track ? remaining(track, now) : [];
      return ahead.length ? trail.filter(([x, y]) => !ahead.some((point) => samePoint(point, [x, y]))) : trail;
    }
  };
}
export type Glider = ReturnType<typeof createGlider>;
