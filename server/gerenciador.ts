/**
 * Ponto real das equipes, vindo do Gerenciador de Equipes, por pessoa e dia. Os totais da equipe são
 * somados daqui, com a regra do almoço (`ponto-equipe.ts`).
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
  /** O intervalo foi batido, ou só descontado pelo previsto na Escala; null se o Gerenciador não informa. */
  almoco_batido: boolean | null;
  /** Jornada prevista do dia; null se não há ou não foi informada. */
  base_min: number | null;
  /** Descanso curto, dias seguidos e folga trabalhada, pelas regras do Ponto Diário. */
  alertas: PessoaAlerta[];
}

export interface PessoaAlerta {
  codigo: string;
  detalhe: string;
}

/** Por que a pessoa não bateu. O motivo da ausência não é informado, de propósito. */
export type SemPonto = "folga" | "feriado" | "sobreaviso" | "ausente" | "falta";

export interface PontoPessoas {
  ponto_ate: string | null;
  pessoas: Array<{ nome: string; funcao: string; dias: PessoaDia[]; sem_ponto: Array<{ data: string; motivo: SemPonto }> }>;
}

/** O que a CLT pede num dia, pelo ponto da véspera; `a_partir` (HH:MM) só no aviso de entrada. */
export interface EscalaAviso {
  tipo: "entrada" | "folga" | "jornada";
  motivo: string;
  a_partir: string | null;
}

export interface EscalaDia {
  data: string;
  /** null quando a pessoa não tem escala montada. */
  situacao: "trabalha" | SemPonto | null;
  entrada: string | null;
  saida: string | null;
  avisos: EscalaAviso[];
}

export interface EquipeDias {
  ponto_ate: string | null;
  pessoas: Array<{ nome: string; funcao: string; dias: EscalaDia[] }>;
}

type Falha = { ok: false; motivo: "nao-configurado" | "indisponivel" };
type Resultado<T> = { ok: true; ponto: T } | Falha;
export type PontoResultado = Resultado<PontoEquipe>;
export type PessoasResultado = Resultado<PontoPessoas>;
export type EquipeDiasResultado = Resultado<EquipeDias>;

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

const CLOCK = /^\d{2}:\d{2}$/;

const SEM_PONTO = new Set<unknown>(["folga", "feriado", "sobreaviso", "ausente", "falta"]);
const AVISOS = new Set<unknown>(["entrada", "folga", "jornada"]);
const list = (value: unknown): Array<Record<string, unknown>> => (Array.isArray(value) ? value.filter((item) => item !== null && typeof item === "object") : []);
const clock = (value: unknown) => (typeof value === "string" && CLOCK.test(value) ? value : null);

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
        trabalhado_min: d.trabalhado_min, extra_min: d.extra_min, intervalo_min: count(d.intervalo_min) ? d.intervalo_min : null,
        almoco_batido: typeof d.almoco_batido === "boolean" ? d.almoco_batido : null, base_min: count(d.base_min) ? d.base_min : null,
        alertas: list(d.alertas).flatMap(({ codigo, detalhe }) => (typeof codigo === "string" && typeof detalhe === "string" ? [{ codigo, detalhe }] : []))
      }];
    });
    const without = list(person.sem_ponto).flatMap(({ data, motivo }) => (typeof data === "string" && DAY.test(data) && SEM_PONTO.has(motivo) ? [{ data, motivo: motivo as SemPonto }] : []));
    return [{ nome: person.nome, funcao: typeof person.funcao === "string" ? person.funcao : "", dias: days, sem_ponto: without }];
  });
  return { ponto_ate: typeof raw.ponto_ate === "string" && DAY.test(raw.ponto_ate) ? raw.ponto_ate : null, pessoas: people };
}

export function parseEquipeDias(value: unknown): EquipeDias | null {
  const raw = value as Record<string, unknown> | null;
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.pessoas)) return null;
  const people = list(raw.pessoas).flatMap((person): EquipeDias["pessoas"] => {
    if (typeof person.nome !== "string") return [];
    const days = list(person.dias).flatMap((d): EscalaDia[] => {
      if (typeof d.data !== "string" || !DAY.test(d.data)) return [];
      const known = d.situacao === "trabalha" || SEM_PONTO.has(d.situacao);
      const notices = list(d.avisos).flatMap(({ tipo, motivo, a_partir }): EscalaAviso[] =>
        AVISOS.has(tipo) && typeof motivo === "string" ? [{ tipo: tipo as EscalaAviso["tipo"], motivo, a_partir: clock(a_partir) }] : []
      );
      return [{ data: d.data, situacao: known ? (d.situacao as EscalaDia["situacao"]) : null, entrada: clock(d.entrada), saida: clock(d.saida), avisos: notices }];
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

/** Hora extra de cada pessoa da equipe em cada dia. */
export const fetchPontoPessoas = (prefixo: string, from: string, to: string, options?: Options): Promise<PessoasResultado> =>
  consultar("ponto-pessoas", parsePessoas, prefixo, from, to, options);

/** Quem trabalha em cada dia, e a partir de que horas pode entrar. */
export const fetchEquipeDias = (prefixo: string, from: string, to: string, options?: Options): Promise<EquipeDiasResultado> =>
  consultar("equipe-dias", parseEquipeDias, prefixo, from, to, options);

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
