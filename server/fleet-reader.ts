/** Leitura do Supabase do CGB Frota por função protegida por token, com a última resposta boa guardada na memória. */
export interface FleetSettings {
  url?: string;
  key?: string;
  token?: string;
}
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

const settingsFromEnv = (): FleetSettings => ({
  url: process.env.CHECKLIST_SUPABASE_URL?.trim(),
  key: process.env.CHECKLIST_SUPABASE_KEY?.trim(),
  token: process.env.CHECKLIST_TOKEN?.trim()
});

interface Options<T> {
  fn: string;
  args: (now: number) => Record<string, string>;
  parse: (payload: unknown) => T;
  cacheMs: number;
  timeoutMs: number;
}

/** Devolve null enquanto nunca houve uma leitura boa. Na falha, vale a anterior, e a próxima tentativa espera o prazo. */
export function createFleetReader<T>(
  { fn, args, parse, cacheMs, timeoutMs }: Options<T>,
  settings: () => FleetSettings = settingsFromEnv,
  fetcher: Fetcher = (url, init) => fetch(url, init),
  now: () => number = Date.now
): () => Promise<T | null> {
  let known: T | null = null;
  let checkedAt = Number.NEGATIVE_INFINITY;
  let reading: Promise<void> | null = null;

  async function read() {
    const { url, key, token } = settings();
    if (!url || !key || !token) return;
    const response = await fetcher(`${url.replace(/\/+$/, "")}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify({ p_token: token, ...args(now()) }),
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (response.ok) known = parse(await response.json());
  }

  return async () => {
    if (now() - checkedAt >= cacheMs) {
      reading ??= read()
        .catch(() => undefined)
        .finally(() => {
          checkedAt = now();
          reading = null;
        });
      await reading;
    }
    return known;
  };
}
