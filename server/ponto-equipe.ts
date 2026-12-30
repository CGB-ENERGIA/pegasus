import { countWithLunch } from "../src/map/lunch-rule";
import type { SiDays, SiResultado } from "../src/map/si-rule";
import { fetchPontoPessoas, type PontoDia, type PontoPessoas, type PontoResultado } from "./gerenciador";
import { fetchSiEquipe } from "./sgpo-si";

/**
 * Totais da equipe por dia, somados das pessoas com a regra do almoço: a mesma conta da tabela "Hora
 * extra por pessoa", para as telas darem o mesmo número. Os nomes não saem do servidor por aqui.
 */
export function totaisDaEquipe({ pessoas }: PontoPessoas, si: SiDays | null): PontoDia[] {
  const dias = new Map<string, { pessoas: number; trabalhado: number; extra: number }>();
  for (const pessoa of pessoas) {
    for (const dia of pessoa.dias) {
      const { extra, worked } = countWithLunch(dia, si ? (si[dia.data] ?? { kind: "unplanned" }) : null);
      const soma = dias.get(dia.data) ?? { pessoas: 0, trabalhado: 0, extra: 0 };
      dias.set(dia.data, { pessoas: soma.pessoas + 1, trabalhado: soma.trabalhado + worked, extra: soma.extra + extra });
    }
  }
  return [...dias]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([data, soma]) => ({
      data,
      pessoas_com_ponto: soma.pessoas,
      trabalhado_medio_min: Math.round(soma.trabalhado / soma.pessoas),
      extras_total_min: soma.extra,
      extras_medio_min: Math.round(soma.extra / soma.pessoas)
    }));
}

const DAY_MS = 86_400_000;
/** O SGPO aceita até 31 dias por consulta. */
const SI_MAX_DAYS = 31;

/** A SI do período inteiro. Se uma parte não respondeu, vale a falha: metade dos dias com a regra e metade sem confundiria. */
export async function siDaEquipe(prefixo: string, from: string, to: string, read: typeof fetchSiEquipe = fetchSiEquipe): Promise<SiResultado> {
  const partes: Array<Promise<SiResultado>> = [];
  for (let start = Date.parse(`${from}T12:00:00Z`); start <= Date.parse(`${to}T12:00:00Z`); start += SI_MAX_DAYS * DAY_MS) {
    const end = new Date(start + (SI_MAX_DAYS - 1) * DAY_MS).toISOString().slice(0, 10);
    partes.push(read(prefixo, new Date(start).toISOString().slice(0, 10), end < to ? end : to));
  }
  const respostas = await Promise.all(partes);
  const dias: SiDays = {};
  for (const resposta of respostas) {
    if (!resposta.ok) return resposta;
    Object.assign(dias, resposta.dias);
  }
  return { ok: true, dias };
}

export async function pontoDaEquipe(prefixo: string, from: string, to: string, deps: { pessoas?: typeof fetchPontoPessoas; si?: typeof fetchSiEquipe } = {}): Promise<PontoResultado> {
  const [ponto, si] = await Promise.all([(deps.pessoas ?? fetchPontoPessoas)(prefixo, from, to), siDaEquipe(prefixo, from, to, deps.si)]);
  if (!ponto.ok) return ponto;
  return { ok: true, ponto: { equipe: { prefixo, pessoas: ponto.ponto.pessoas.length }, ponto_ate: ponto.ponto.ponto_ate, dias: totaisDaEquipe(ponto.ponto, si.ok ? si.dias : null) } };
}
