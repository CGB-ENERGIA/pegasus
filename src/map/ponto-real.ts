import type { PontoResultado } from "../../server/gerenciador";
import { formatWorkdayDuration } from "./workday";

/** Ponto e GPS que diferem por esta quantidade de minutos (ou mais) num dia ganham um aviso. */
export const DIVERGENCIA_MIN = 30;

export type PontoDiaEstado =
  | { kind: "com-ponto"; extraMedio: number; extraTotal: number; pessoas: number; divergencia: number | null }
  /** Hoje: quem ainda não saiu não pode contar como "sem hora extra". */
  | { kind: "em-andamento" }
  | { kind: "nao-carregado"; pontoAte: string | null }
  | { kind: "sem-batida" }
  | { kind: "indisponivel" };

/** O que mostrar do ponto num dia, ao lado do GPS (`gpsExtra`: null = dia ainda em andamento). */
export function pontoDoDia(result: PontoResultado | null, day: string, gpsExtra: number | null, today?: string): PontoDiaEstado {
  if (!result || !result.ok || result.ponto.equipe.pessoas === 0) return { kind: "indisponivel" };
  const { ponto } = result;
  if (today && day >= today) return { kind: "em-andamento" };
  if (!ponto.ponto_ate || day > ponto.ponto_ate) return { kind: "nao-carregado", pontoAte: ponto.ponto_ate };
  const row = ponto.dias.find((item) => item.data === day);
  if (!row) return { kind: "sem-batida" };
  const gap = gpsExtra === null ? 0 : Math.abs(gpsExtra - row.extras_medio_min);
  return {
    kind: "com-ponto",
    extraMedio: row.extras_medio_min,
    extraTotal: row.extras_total_min,
    pessoas: row.pessoas_com_ponto,
    divergencia: gap >= DIVERGENCIA_MIN ? gap : null
  };
}

export interface PontoTotal {
  /** Dias escolhidos que têm ponto, e quantos foram escolhidos. */
  dias: number;
  de: number;
  /** Soma, nesses dias, da hora extra média por pessoa. */
  extraMedio: number;
  /** Soma, nesses dias, das horas extras de todas as pessoas. */
  extraTotal: number;
  /** O GPS nos mesmos dias, para comparar o que é comparável. */
  gpsNosMesmosDias: number;
  pontoAte: string | null;
}

export function pontoNoTotal(result: PontoResultado | null, days: string[], gpsByDay: ReadonlyMap<string, number | null>, today?: string): PontoTotal | null {
  if (!result || !result.ok || result.ponto.equipe.pessoas === 0) return null;
  const rows = result.ponto.dias.filter((row) => days.includes(row.data) && (!today || row.data < today) && (!result.ponto.ponto_ate || row.data <= result.ponto.ponto_ate));
  if (!rows.length) return null;
  return {
    dias: rows.length,
    de: days.length,
    extraMedio: rows.reduce((sum, row) => sum + row.extras_medio_min, 0),
    extraTotal: rows.reduce((sum, row) => sum + row.extras_total_min, 0),
    gpsNosMesmosDias: rows.reduce((sum, row) => sum + (gpsByDay.get(row.data) ?? 0), 0),
    pontoAte: result.ponto.ponto_ate
  };
}

export interface ExtraLinha {
  /** O número em destaque; null quando não há hora extra a mostrar. */
  value: string | null;
  text: string;
}

/** A hora extra de um dia, em palavras, para Comparar dias. null: sem integração ou equipe sem cadastro. */
export function extraDoDia(result: PontoResultado | null, day: string, gpsExtra: number | null, today: string): (ExtraLinha & { gps: string | null }) | null {
  const state = pontoDoDia(result, day, gpsExtra, today);
  switch (state.kind) {
    case "indisponivel":
      return null;
    case "em-andamento":
      return { value: null, text: "Ponto de hoje ainda em aberto", gps: null };
    case "nao-carregado":
      return { value: null, text: "Ponto ainda não carregado", gps: null };
    case "sem-batida":
      return { value: null, text: "Ninguém bateu o ponto", gps: null };
  }
  const team = result?.ok ? result.ponto.equipe.pessoas : state.pessoas;
  const people = state.pessoas < team ? ` (${state.pessoas} de ${team} no ponto)` : "";
  const gps = state.divergencia === null ? null : gpsExtra ? `Pelo GPS, seriam ${formatWorkdayDuration(gpsExtra)} por pessoa` : "Pelo GPS, não haveria hora extra";
  if (!state.extraTotal) return { value: null, text: `Sem hora extra${people}`, gps };
  return { value: formatWorkdayDuration(state.extraTotal), text: `de hora extra na equipe, ${formatWorkdayDuration(state.extraMedio)} por pessoa${people}`, gps };
}

/** Quanto a equipe gerou de hora extra nos dias escolhidos que já têm ponto. */
export function extraNoTotal(result: PontoResultado | null, days: string[], today: string): ExtraLinha | null {
  const total = pontoNoTotal(result, days, new Map(), today);
  if (!total) return null;
  if (!total.extraTotal) return { value: null, text: "Sem hora extra pelo ponto" };
  const count = `${total.dias} ${total.dias === 1 ? "dia" : "dias"}`;
  const covered = total.dias === total.de ? count : `${count} com ponto, dos ${total.de} escolhidos`;
  return { value: formatWorkdayDuration(total.extraTotal), text: `de hora extra na equipe em ${covered}, ${formatWorkdayDuration(total.extraMedio)} por pessoa` };
}
