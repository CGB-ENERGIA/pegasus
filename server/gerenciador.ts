/**
 * Ponto real das equipes, vindo do Gerenciador de Equipes: os totais por equipe e dia e, em
 * outra rota, a hora extra de cada pessoa (só buscada quando alguém abre essa visão).
 * A chave fica no servidor (GERENCIADOR_TOKEN) e nunca chega ao navegador. Qualquer falha
 * vira `{ ok: false }`: a tela segue sem a linha do ponto.
 */

export interface PontoDia {
  data: string;
  pessoas_com_ponto: number;
  trabalhado_medio_min: number;
  extras_total_min: number;
  extras_medio_min: number;
}

export interface PontoEquipe {
  equipe: { prefixo: string; pessoas: number };
  /** Último dia com batida carregada; null se o Gerenciador ainda não tem ponto. */
  ponto_ate: string | null;
  ultima_carga: string | null;
  dias: PontoDia[];
}

/** Um dia de uma pessoa. `extra_min` já respeita a tolerância; horários em HH:MM. */
export interface PessoaDia {
  data: string;
  entrada: string;
  /** null quando falta uma batida. */
  saida: string | null;
  vira_a_noite: boolean;
  completo: boolean;
  trabalhado_min: number;
  extra_min: number;
  /** Entre a entrada e a saída, o que não contou como trabalho; null se falta batida ou se o Gerenciador não informa. */
  intervalo_min: number | null;
}

export interface PontoPessoas {
  ponto_ate: string | null;
  pessoas: Array<{ nome: string; funcao: string; dias: PessoaDia[] }>;
}

type Falha = { ok: false; motivo: "nao-configurado" | "indisponivel" };
type Resultado<T> = { ok: true; ponto: T } | Falha;
export type PontoResultado = Resultado<PontoEquipe>;
export type PessoasResultado = Resultado<PontoPessoas>;

interface Options {
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
  now?: () => number;
}

const OK_TTL_MS = 10 * 60_000;
const FAIL_TTL_MS = 60_000;
const TIMEOUT_MS = 8_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const cache = new Map<string, { until: number; result: Resultado<unknown> }>();
export const resetPontoCache = () => cache.clear();

const count = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

/** Confere o formato da resposta; o que estiver fora do esperado é descartado. */
export function parsePonto(value: unknown): PontoEquipe | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const team = raw.equipe as Record<string, unknown> | null | undefined;
  if (!team || typeof team.prefixo !== "string" || !count(team.pessoas) || !Array.isArray(raw.dias)) return null;
  const days = raw.dias.flatMap((item): PontoDia[] => {
    const d = item as Record<string, unknown> | null;
    if (!d || typeof d.data !== "string" || !DAY.test(d.data)) return [];
    if (![d.pessoas_com_ponto, d.trabalhado_medio_min, d.extras_total_min, d.extras_medio_min].every(count)) return [];
    return [{
      data: d.data,
      pessoas_com_ponto: d.pessoas_com_ponto as number,
      trabalhado_medio_min: d.trabalhado_medio_min as number,
      extras_total_min: d.extras_total_min as number,
      extras_medio_min: d.extras_medio_min as number
    }];
  });
  return {
    equipe: { prefixo: team.prefixo, pessoas: team.pessoas },
    ponto_ate: typeof raw.ponto_ate === "string" && DAY.test(raw.ponto_ate) ? raw.ponto_ate : null,
    ultima_carga: typeof raw.ultima_carga === "string" ? raw.ultima_carga : null,
    dias: days
  };
}

const CLOCK = /^\d{2}:\d{2}$/;

/** Só o que a tela usa passa adiante; pessoa ou dia fora do formato é descartado. */
export function parsePessoas(value: unknown): PontoPessoas | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw.pessoas)) return null;
  const people = raw.pessoas.flatMap((item): PontoPessoas["pessoas"] => {
    const person = item as Record<string, unknown> | null;
    if (!person || typeof person.nome !== "string" || !Array.isArray(person.dias)) return [];
    const days = person.dias.flatMap((entry): PessoaDia[] => {
      const d = entry as Record<string, unknown> | null;
      if (!d || typeof d.data !== "string" || !DAY.test(d.data) || typeof d.entrada !== "string" || !CLOCK.test(d.entrada)) return [];
      if (!count(d.trabalhado_min) || !count(d.extra_min)) return [];
      const exit = typeof d.saida === "string" && CLOCK.test(d.saida) ? d.saida : null;
      return [{
        data: d.data, entrada: d.entrada, saida: exit, vira_a_noite: d.vira_a_noite === true, completo: d.completo === true && exit !== null,
        trabalhado_min: d.trabalhado_min, extra_min: d.extra_min, intervalo_min: count(d.intervalo_min) ? d.intervalo_min : null
      }];
    });
    return [{ nome: person.nome, funcao: typeof person.funcao === "string" ? person.funcao : "", dias: days }];
  });
  return { ponto_ate: typeof raw.ponto_ate === "string" && DAY.test(raw.ponto_ate) ? raw.ponto_ate : null, pessoas: people };
}

/** Só https, ou http no próprio computador (desenvolvimento). */
function baseUrl(raw: string | undefined): URL | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    return url.protocol === "https:" || (url.protocol === "http:" && local) ? url : null;
  } catch {
    return null;
  }
}

export const fetchPontoEquipe = (prefixo: string, from: string, to: string, options?: Options): Promise<PontoResultado> =>
  consultar("ponto-equipe", parsePonto, prefixo, from, to, options);

/** Hora extra de cada pessoa da equipe em cada dia. */
export const fetchPontoPessoas = (prefixo: string, from: string, to: string, options?: Options): Promise<PessoasResultado> =>
  consultar("ponto-pessoas", parsePessoas, prefixo, from, to, options);

async function consultar<T>(rota: string, parse: (value: unknown) => T | null, prefixo: string, from: string, to: string, options: Options = {}): Promise<Resultado<T>> {
  const env = options.env ?? process.env;
  const base = baseUrl(env.GERENCIADOR_URL);
  const token = env.GERENCIADOR_TOKEN;
  if (!base || !token) return { ok: false, motivo: "nao-configurado" };

  const now = (options.now ?? Date.now)();
  const key = `${rota}|${prefixo}|${from}|${to}`;
  const cached = cache.get(key);
  if (cached && cached.until > now) return cached.result as Resultado<T>;

  const remember = (result: Resultado<T>) => {
    cache.set(key, { until: now + (result.ok ? OK_TTL_MS : FAIL_TTL_MS), result });
    return result;
  };
  const failure = (): Falha => ({ ok: false, motivo: "indisponivel" });

  const url = new URL(`/api/integracao/${rota}`, base);
  url.searchParams.set("prefixo", prefixo);
  url.searchParams.set("de", from);
  url.searchParams.set("ate", to);
  try {
    const response = await (options.fetch ?? fetch)(url.toString(), {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!response.ok) {
      console.warn(`Gerenciador respondeu ${response.status} ao ponto da equipe.`);
      return remember(failure());
    }
    const ponto = parse(await response.json());
    return remember(ponto ? { ok: true, ponto } : failure());
  } catch {
    console.warn("Não foi possível consultar o ponto no Gerenciador.");
    return remember(failure());
  }
}
