import { distanceMeters } from "../src/map/fuel";

/** Trecho do histórico, no formato do relatório de rotas. */
export interface Segment {
  state: "drive" | "park";
  startTime: string;
  endTime: string;
  distanceKm: number;
  durationMinutes: number;
  start: { latitude: number; longitude: number } | null;
  end: { latitude: number; longitude: number } | null;
}

/** Andar menos que isso entre duas paradas é manobra no pátio, não saída. */
export const MANEUVER_MAX_M = 200;
/** E as duas paradas precisam estar neste raio para serem o mesmo lugar. */
export const SAME_SPOT_M = 150;

const minutesBetween = (from: string, to: string) =>
  Math.round((Date.parse(to.replace(" ", "T")) - Date.parse(from.replace(" ", "T"))) / 60_000);

/**
 * Junta `parada, manobra, parada` numa parada só. Sem isso, andar 40 m dentro da base corta o tempo
 * parado em dois, e o pedaço com menos de 15 min some da tela.
 */
export function mergeSplitParks<T extends Segment>(segments: T[]): T[] {
  const out: T[] = [];
  for (const segment of segments) {
    const maneuver = out[out.length - 1];
    const previous = out[out.length - 2];
    if (
      segment.state === "park" &&
      maneuver?.state === "drive" &&
      maneuver.distanceKm * 1000 < MANEUVER_MAX_M &&
      previous?.state === "park" &&
      previous.start &&
      segment.start &&
      distanceMeters(previous.start.latitude, previous.start.longitude, segment.start.latitude, segment.start.longitude) <= SAME_SPOT_M
    ) {
      out.splice(-2, 2, {
        ...previous,
        endTime: segment.endTime,
        durationMinutes: minutesBetween(previous.startTime, segment.endTime),
        end: segment.end
      });
      continue;
    }
    out.push(segment);
  }
  return out;
}
