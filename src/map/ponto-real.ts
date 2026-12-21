import type { PontoResultado } from "../../server/gerenciador";

/** Ponto e GPS que diferem por esta quantidade de minutos (ou mais) num dia ganham um aviso. */
export const DIVERGENCIA_MIN = 30;

export type PontoDiaEstado =
  | { kind: "com-ponto"; extraMedio: number; extraTotal: number; pessoas: number; divergencia: number | null }
  | { kind: "nao-carregado"; pontoAte: string | null }
  | { kind: "sem-batida" }
  | { kind: "indisponivel" };

/** O que mostrar do ponto num dia, ao lado do GPS (`gpsExtra`: null = dia ainda em andamento). */
export function pontoDoDia(result: PontoResultado | null, day: string, gpsExtra: number | null): PontoDiaEstado {
  if (!result || !result.ok || result.ponto.equipe.pessoas === 0) return { kind: "indisponivel" };
  const { ponto } = result;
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

export function pontoNoTotal(result: PontoResultado | null, days: string[], gpsByDay: ReadonlyMap<string, number | null>): PontoTotal | null {
  if (!result || !result.ok || result.ponto.equipe.pessoas === 0) return null;
  const rows = result.ponto.dias.filter((row) => days.includes(row.data) && (!result.ponto.ponto_ate || row.data <= result.ponto.ponto_ate));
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
