import { distanceMeters } from "../fuel";
import type { TimedPlace } from "./road-graph";

/** O percurso como um passeio: onde está o carro a cada metro de tela, para onde olha, a que horas e a que velocidade. */

export interface RidePose {
  longitude: number;
  latitude: number;
  heading: number;
  timestamp: number;
  kmh: number;
  /** Minutos da parada em que está, ou 0 rodando. */
  stoppedMinutes: number;
  /** Acabou de passar por um trecho sem sinal. */
  jumped: boolean;
}

interface Step {
  kind: "drive" | "stop" | "jump";
  from: number;
  length: number;
  a: TimedPlace;
  b: TimedPlace;
  heading: number;
}

/** Parada: sem sair deste raio por pelo menos estes minutos. */
const STOP_M = 60;
const STOP_MS = 5 * 60_000;
/** Quanto de tela uma parada ou um buraco ocupam, em metros de passeio. */
const STOP_LENGTH = 180;
const JUMP_LENGTH = 90;
const MIN_METERS = 60;
/** A frente do carro vira ao longo deste trecho, antes e depois da esquina. */
const TURN_M = 14;

const angleBetween = (from: number, to: number) => ((to - from + 540) % 360) - 180;

function bearing(a: TimedPlace, b: TimedPlace) {
  const x = (b.longitude - a.longitude) * Math.cos((a.latitude * Math.PI) / 180);
  return ((Math.atan2(x, b.latitude - a.latitude) * 180) / Math.PI + 360) % 360;
}

export function buildRide(route: readonly TimedPlace[]) {
  const steps: Step[] = [];
  let length = 0;
  let driven = 0;
  const add = (kind: Step["kind"], size: number, a: TimedPlace, b: TimedPlace, heading: number) => {
    steps.push({ kind, from: length, length: size, a, b, heading });
    length += size;
  };
  const heading = () => steps[steps.length - 1]?.heading ?? 0;

  for (let index = 0; index < route.length - 1; ) {
    const a = route[index];
    // Junta os sinais de quem não saiu do lugar.
    let end = index;
    while (
      end + 1 < route.length &&
      !route[end + 1].gapBefore &&
      distanceMeters(a.latitude, a.longitude, route[end + 1].latitude, route[end + 1].longitude) <= STOP_M
    )
      end += 1;
    if (end > index && route[end].timestamp - a.timestamp >= STOP_MS) {
      add("stop", STOP_LENGTH, a, route[end], heading());
      index = end;
      continue;
    }
    const b = route[index + 1];
    const meters = distanceMeters(a.latitude, a.longitude, b.latitude, b.longitude);
    if (b.gapBefore) add("jump", JUMP_LENGTH, a, b, bearing(a, b));
    else if (meters > 0.5) {
      add("drive", meters, a, b, bearing(a, b));
      driven += meters;
    }
    index += 1;
  }
  if (driven < MIN_METERS) return null;

  const locate = (distance: number) => {
    let [low, high] = [0, steps.length - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (steps[middle].from <= distance) low = middle;
      else high = middle - 1;
    }
    return low;
  };

  const at = (value: number): RidePose => {
    const distance = Math.min(length, Math.max(0, value));
    const index = locate(distance);
    const step = steps[index];
    const { kind, a, b } = step;
    const inside = distance - step.from;
    const part = step.length ? inside / step.length : 1;
    const timestamp = a.timestamp + (b.timestamp - a.timestamp) * part;
    const shared = { timestamp, stoppedMinutes: 0, jumped: false, kmh: 0 };
    if (kind === "stop")
      return { ...shared, longitude: a.longitude, latitude: a.latitude, heading: step.heading, stoppedMinutes: Math.round((b.timestamp - a.timestamp) / 60_000) };
    if (kind === "jump") {
      const place = part < 0.5 ? a : b;
      return { ...shared, longitude: place.longitude, latitude: place.latitude, heading: part < 0.5 ? (steps[index - 1]?.heading ?? step.heading) : (steps[index + 1]?.heading ?? step.heading), jumped: true };
    }
    // Curva: mistura com a direção do trecho vizinho, meio a meio na esquina.
    const reach = Math.min(TURN_M, step.length / 2);
    const [before, after] = [steps[index - 1], steps[index + 1]];
    let turn = 0;
    if (before?.kind === "drive" && inside < reach) turn = angleBetween(step.heading, before.heading) * 0.5 * (1 - inside / reach);
    else if (after?.kind === "drive" && step.length - inside < reach) turn = angleBetween(step.heading, after.heading) * 0.5 * (1 - (step.length - inside) / reach);
    const hours = (b.timestamp - a.timestamp) / 3_600_000;
    return {
      ...shared,
      longitude: a.longitude + (b.longitude - a.longitude) * part,
      latitude: a.latitude + (b.latitude - a.latitude) * part,
      heading: (step.heading + turn + 360) % 360,
      kmh: hours > 0 ? step.length / 1000 / hours : 0
    };
  };

  return {
    length,
    at,
    /** Onde e quando parou, para pular direto. */
    stops: () =>
      steps.flatMap((step) =>
        step.kind === "stop"
          ? [{ distance: step.from + 1, timestamp: step.a.timestamp, minutes: Math.round((step.b.timestamp - step.a.timestamp) / 60_000) }]
          : []
      ),
    /** Em que ponto do passeio estava a esta hora. */
    when(timestamp: number) {
      const step = steps.find(({ b }) => timestamp <= b.timestamp);
      if (!step) return length;
      const span = step.b.timestamp - step.a.timestamp;
      return step.from + step.length * Math.min(1, Math.max(0, span ? (timestamp - step.a.timestamp) / span : 0));
    },
    /** O traçado, em pedaços separados pelos buracos de sinal, até `distance`. */
    lines(distance = length): Array<Array<[number, number]>> {
      const lines: Array<Array<[number, number]>> = [];
      let line: Array<[number, number]> = [];
      for (const step of steps) {
        if (step.from >= distance) break;
        if (step.kind === "jump") {
          if (line.length > 1) lines.push(line);
          line = [];
          continue;
        }
        if (step.kind === "stop") continue;
        if (!line.length) line.push([step.a.longitude, step.a.latitude]);
        const part = Math.min(1, (distance - step.from) / step.length);
        line.push([
          step.a.longitude + (step.b.longitude - step.a.longitude) * part,
          step.a.latitude + (step.b.latitude - step.a.latitude) * part
        ]);
      }
      if (line.length > 1) lines.push(line);
      return lines;
    }
  };
}
export type Ride = NonNullable<ReturnType<typeof buildRide>>;
