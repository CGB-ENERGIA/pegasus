import { expect, test } from "bun:test";
import { IDLE_TRACE, loadTrace, needsRefresh, traceNotice, type DayTrace, type TraceState } from "./trace-load";

const now = Date.parse("2026-12-16T18:00:00-03:00");
const min = 60_000;
const point = (index: number) => ({ latitude: -4 - index, longitude: -44, timestamp: now - index, speed: 30 });
const trace = (ageMin: number, extra: Partial<DayTrace> = {}): DayTrace => ({
  route: [point(0), point(1)],
  stops: [],
  savedAt: now - ageMin * min,
  gpsAt: now - ageMin * min,
  ...extra
});

function run(answers: Record<string, unknown>, options: Partial<Parameters<typeof loadTrace>[0]> = {}) {
  const urls: string[] = [];
  const states: TraceState[] = [];
  const traces: DayTrace[] = [];
  const done = loadTrace({
    imei: "123",
    day: null,
    lastUpdate: now,
    known: null,
    signal: new AbortController().signal,
    now: () => now,
    slowAfterMs: 5,
    fetcher: async (url) => {
      urls.push(url);
      const kind = url.includes("stored=1") ? "stored" : url.includes("day=") ? "day" : "live";
      const answer = answers[kind];
      if (answer instanceof Promise) return Response.json(await answer);
      if (typeof answer === "number") return new Response("{}", { status: answer });
      return Response.json(answer ?? null);
    },
    onTrace: (value) => traces.push(value),
    onState: (value) => states.push(value),
    ...options
  });
  return { done, urls, states, traces };
}

test("mostra o guardado na hora e troca pelo novo quando a TrackCEO responde", async () => {
  const { done, states, traces } = run({ stored: trace(11), live: trace(0) });
  await done;
  expect(traces.map((item) => item.savedAt)).toEqual([now - 11 * min, now]);
  expect(states.map((state) => state.phase)).toEqual(["loading", "refreshing", "ready"]);
});

test("guardado recente, ou sem sinal novo desde então, não gasta consulta", async () => {
  const recent = run({ stored: trace(1) });
  await recent.done;
  expect(recent.urls).toHaveLength(1);
  const silent = run({ stored: trace(40) }, { lastUpdate: now - 40 * min });
  await silent.done;
  expect(silent.urls).toHaveLength(1);
  expect(silent.states.at(-1)?.phase).toBe("ready");
  expect(needsRefresh(trace(11), now, now)).toBe(true);
});

test("TrackCEO sem resposta: mantém o guardado e avisa a idade, com nova tentativa", async () => {
  const { done, states, traces } = run({ stored: trace(11), live: 503 });
  await done;
  expect(traces).toHaveLength(1);
  expect(traceNotice(states.at(-1)!, now)).toEqual({ text: "Percurso de há 11 min. A TrackCEO não respondeu.", retry: true });
});

test("sem guardado e sem resposta: diz que não carregou, com nova tentativa", async () => {
  const { done, states } = run({ stored: null, live: 503 });
  await done;
  expect(traceNotice(states.at(-1)!, now)).toEqual({ text: "A TrackCEO não respondeu. O percurso não foi carregado.", retry: true });
});

test("falha ao ler o guardado não impede a consulta", async () => {
  const { done, states } = run({ stored: 500, live: trace(0) });
  await done;
  expect(states.at(-1)?.phase).toBe("ready");
});

test("demora vira aviso", async () => {
  let answer!: (value: DayTrace) => void;
  const { done, states } = run({ stored: null, live: new Promise<DayTrace>((resolve) => (answer = resolve)) });
  await Bun.sleep(25);
  expect(traceNotice(states.at(-1)!, now)?.text).toBe("A TrackCEO está demorando para responder…");
  answer(trace(0));
  await done;
  expect(states.at(-1)).toMatchObject({ phase: "ready", slow: false });
});

test("dia do histórico faz uma consulta só; sem percurso é dito como tal, sem culpar a TrackCEO", async () => {
  const ok = run({ day: { route: [point(0), point(1)], stops: [] } }, { day: "2026-12-10" });
  await ok.done;
  expect(ok.urls).toHaveLength(1);
  expect(traceNotice(ok.states.at(-1)!, now)).toBeNull();
  const none = run({ day: 404 }, { day: "2026-12-10" });
  await none.done;
  expect(traceNotice(none.states.at(-1)!, now)).toEqual({ text: "Sem percurso registrado neste dia.", retry: false });
  const broken = run({ day: 502 }, { day: "2026-12-10" });
  await broken.done;
  expect(traceNotice(broken.states.at(-1)!, now)).toEqual({ text: "O percurso não foi carregado.", retry: true });
});

test("veículo que ainda não rodou hoje", async () => {
  const { done, states } = run({ stored: null, live: trace(0, { route: [] }) });
  await done;
  expect(traceNotice(states.at(-1)!, now)).toEqual({ text: "Sem percurso registrado hoje.", retry: false });
});

test("ao trocar de veículo, a resposta atrasada é ignorada", async () => {
  const controller = new AbortController();
  const { done, traces, states } = run({ stored: trace(11), live: trace(0) }, { signal: controller.signal });
  controller.abort();
  await done;
  expect(traces).toHaveLength(0);
  expect(states.map((state) => state.phase)).toEqual(["loading"]);
});

test("percurso já aberto antes reaparece sem reler o guardado", async () => {
  const { done, urls, traces } = run({ live: trace(0) }, { known: trace(1) });
  await done;
  expect(urls).toHaveLength(0);
  expect(traces).toHaveLength(1);
});

test("nada a dizer sem veículo aberto ou com percurso atual", () => {
  expect(traceNotice(IDLE_TRACE, now)).toBeNull();
  expect(traceNotice({ phase: "refreshing", slow: false, savedAt: now - 11 * min, live: true, hasRoute: true }, now)).toEqual({
    text: "Percurso de há 11 min · atualizando…",
    retry: false
  });
});
