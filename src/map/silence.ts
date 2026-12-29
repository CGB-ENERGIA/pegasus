/** Períodos do dia em que o rastreador não mandou nada: nem percurso, nem parada. Ali não se sabe o que o carro fez. */
export type SilentSpan = [from: number, to: number];

const MIN = 60_000;
export const SILENT_MIN = 30;

interface Stay {
  kind: string;
  timestamp: number;
  durationMinutes: number;
  stayMinutes?: number;
}

/** Precisa do percurso completo: o resumido pula pontos e parece mudo o tempo todo. */
export function silentSpans(route: ReadonlyArray<{ timestamp: number }>, stops: readonly Stay[]): SilentSpan[] {
  const known = [
    ...route.map((point) => [point.timestamp, point.timestamp] as const),
    ...stops.filter((stop) => stop.kind === "stop").map((stop) => [stop.timestamp, stop.timestamp + (stop.stayMinutes ?? stop.durationMinutes) * MIN] as const)
  ].sort((a, b) => a[0] - b[0]);
  const spans: SilentSpan[] = [];
  let until = known[0]?.[1] ?? 0;
  for (const [from, to] of known) {
    if (from - until >= SILENT_MIN * MIN) spans.push([until, from]);
    until = Math.max(until, to);
  }
  return spans;
}
