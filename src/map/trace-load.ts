import type { Coordinate, StopPoint } from "../types";

/**
 * Carrega o percurso de um veículo. No ao vivo mostra primeiro o que já está guardado e só consulta a TrackCEO se
 * houver sinal novo: ela sustenta ~1 consulta/s na conta toda e pode demorar ou não responder.
 */

export interface DayTrace {
  route: Coordinate[];
  stops: StopPoint[];
  movingMinutes?: number;
  distanceKm?: number;
  /** Quando o percurso foi baixado da TrackCEO (só no ao vivo). */
  savedAt?: number;
  /** Sinal de GPS mais novo do veículo quando foi baixado. */
  gpsAt?: number;
}

export interface TraceState {
  /** `refreshing`: há percurso na tela e um mais novo a caminho. `failed`: a última consulta não respondeu. */
  phase: "idle" | "loading" | "refreshing" | "ready" | "failed";
  slow: boolean;
  savedAt: number | null;
  live: boolean;
  hasRoute: boolean;
}

export const IDLE_TRACE: TraceState = { phase: "idle", slow: false, savedAt: null, live: true, hasRoute: false };

const FRESH_MS = 2 * 60_000;
const SLOW_MS = 5_000;

/** Vale consultar de novo? Não, se foi baixado há pouco ou se o veículo não deu sinal desde então. */
export const needsRefresh = (trace: DayTrace, lastUpdate: number, now: number) =>
  lastUpdate > (trace.gpsAt ?? 0) && now - (trace.savedAt ?? 0) > FRESH_MS;

export interface LoadTraceOptions {
  imei: string;
  /** Dia do histórico; null no ao vivo. */
  day: string | null;
  /** Último sinal do veículo no painel. */
  lastUpdate: number;
  /** Percurso já carregado nesta sessão. */
  known: DayTrace | null;
  signal: AbortSignal;
  onTrace(trace: DayTrace): void;
  onState(state: TraceState): void;
  fetcher?(url: string, init: { signal: AbortSignal }): Promise<Response>;
  now?(): number;
  slowAfterMs?: number;
}

export async function loadTrace({
  imei,
  day,
  lastUpdate,
  known,
  signal,
  onTrace,
  onState,
  fetcher = (url, init) => fetch(url, init),
  now = Date.now,
  slowAfterMs = SLOW_MS
}: LoadTraceOptions): Promise<void> {
  const live = !day;
  const url = `/api/vehicle-day?imei=${encodeURIComponent(imei)}`;
  let shown: DayTrace | null = null;
  const state = (phase: TraceState["phase"], slow = false) => {
    if (signal.aborted) return;
    onState({ phase, slow, savedAt: shown?.savedAt ?? null, live, hasRoute: (shown?.route.length ?? 0) >= 2 });
  };
  const show = (trace: DayTrace) => {
    if (signal.aborted) return;
    shown = trace;
    onTrace(trace);
  };

  if (known) show(known);
  else {
    state("loading");
    if (live) {
      try {
        const response = await fetcher(`${url}&stored=1`, { signal });
        const stored = response.ok ? ((await response.json()) as DayTrace | null) : null;
        if (stored && stored.route.length >= 2) show(stored);
      } catch {
        // Sem o guardado, segue para a consulta.
      }
      if (signal.aborted) return;
    }
  }

  const current = shown as DayTrace | null;
  if (current && (!live || !needsRefresh(current, lastUpdate, now()))) return state("ready");

  if (current) state("refreshing");
  const slow = setTimeout(() => state(shown ? "refreshing" : "loading", true), slowAfterMs);
  try {
    const response = await fetcher(day ? `${url}&day=${encodeURIComponent(day)}` : url, { signal });
    // No histórico, 404 é resposta: o veículo não tem percurso naquele dia.
    if (!response.ok && !(day && response.status === 404)) throw new Error();
    const fresh = response.ok ? ((await response.json()) as DayTrace) : { route: [], stops: [] };
    clearTimeout(slow);
    show(fresh);
    state("ready");
  } catch {
    clearTimeout(slow);
    state("failed");
  }
}

function age(timestamp: number, now: number) {
  const minutes = Math.max(1, Math.round((now - timestamp) / 60_000));
  return minutes < 60 ? `há ${minutes} min` : `há ${Math.floor(minutes / 60)} h`;
}

/** O que dizer sobre o carregamento, ou null se não há nada a dizer. */
export function traceNotice(state: TraceState, now: number): { text: string; retry: boolean } | null {
  const kept = state.hasRoute && state.savedAt ? `Percurso de ${age(state.savedAt, now)}` : null;
  switch (state.phase) {
    case "loading":
      return state.slow ? { text: state.live ? "A TrackCEO está demorando para responder…" : "Está demorando mais que o normal…", retry: false } : null;
    case "refreshing":
      return kept ? { text: `${kept} · atualizando…`, retry: false } : null;
    case "failed":
      if (kept) return { text: `${kept}. A TrackCEO não respondeu.`, retry: true };
      return { text: state.live ? "A TrackCEO não respondeu. O percurso não foi carregado." : "O percurso não foi carregado.", retry: true };
    case "ready":
      return state.hasRoute ? null : { text: state.live ? "Sem percurso registrado hoje." : "Sem percurso registrado neste dia.", retry: false };
    default:
      return null;
  }
}
