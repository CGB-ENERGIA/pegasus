import { useEffect, useState } from "react";
import type { Coordinate, StopPoint } from "../types";
import { pollWhileVisible } from "../map/poll";
import type { DayTrace } from "../map/trace-load";

const REFRESH_MS = 5 * 60_000;
export type TodayStops = ReadonlyMap<string, { route: Coordinate[]; stops: StopPoint[] }>;
const NONE: TodayStops = new Map();

/**
 * As paradas de hoje de alguns veículos, que o painel ao vivo não traz. Lê só o trajeto que a tarefa
 * agendada já guardou (`stored=1`), um de cada vez: não gasta consulta da TrackCEO.
 */
export function useTodayStops(imeis: readonly string[], enabled: boolean): TodayStops {
  const [found, setFound] = useState<TodayStops>(NONE);
  const key = enabled ? [...imeis].sort().join(",") : "";
  useEffect(() => {
    if (!key) {
      setFound(NONE);
      return;
    }
    const controller = new AbortController();
    let running = false;
    const load = async () => {
      if (running) return;
      running = true;
      const next = new Map<string, { route: Coordinate[]; stops: StopPoint[] }>();
      for (const imei of key.split(",")) {
        try {
          const response = await fetch(`/api/vehicle-day?stored=1&imei=${encodeURIComponent(imei)}`, { signal: controller.signal });
          const trace = response.ok ? ((await response.json()) as DayTrace | null) : null;
          if (trace?.stops?.length) next.set(imei, { route: trace.route, stops: trace.stops });
        } catch {
          // Um veículo sem resposta não impede os outros.
        }
        if (controller.signal.aborted) return;
      }
      running = false;
      // O que não respondeu agora continua com o que já se sabia.
      setFound((known) => new Map([...[...known].filter(([imei]) => key.includes(imei)), ...next]));
    };
    void load();
    const stop = pollWhileVisible(() => void load(), REFRESH_MS);
    return () => {
      controller.abort();
      stop();
    };
  }, [key]);
  return found;
}
