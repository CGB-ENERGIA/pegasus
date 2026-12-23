/**
 * SI das programações do SGPO e a regra do almoço da operação:
 * dia com SI, a equipe não tira almoço; dia de programação normal, 2 horas são obrigatórias.
 * O campo é texto livre no SGPO, então só número de 6 dígitos vale como SI. Na dúvida, o dia fica
 * "para conferir": nunca se cobra almoço de uma equipe sem ter certeza de que o dia não tinha SI.
 */

export interface SiWork {
  status: string;
  nota: string | null;
  si: string | null;
  siRejeitada: boolean;
  siAMarcar: boolean;
  reprogramadaParaId: number | null;
}

export type DaySi =
  | { kind: "si"; numbers: string[] }
  | { kind: "normal" }
  | { kind: "check"; label: string; detail: string | null }
  /** Sem programação de trabalho no dia: a regra não se aplica. */
  | { kind: "unplanned" };

export type SiDays = Record<string, DaySi>;
export type SiResultado = { ok: true; dias: SiDays } | { ok: false; motivo: "nao-configurado" | "indisponivel" };

const SI_TEXT = /^(SI\W*)?\d{6}(\W+(SI\W*)?\d{6})*$/i;
const INACTIVE = new Set(["CANCELADA", "CANCELAR", "REPROGRAMAR"]);
/** O que o planejamento escreve na nota quando a equipe não tem obra no dia. */
const NOT_WORK = /^(FOLGA|INTERJORNADA|FERIADO|SOBREAVISO|S[ÁA]BADO|DOMINGO)/i;

/** Os números de SI escritos no campo; vazio quando o texto é outra coisa. */
export function siNumbers(text: string | null): string[] {
  const value = (text ?? "").trim();
  return SI_TEXT.test(value) ? (value.match(/\d{6}/g) ?? []) : [];
}

export const isDayOff = (nota: string | null) => NOT_WORK.test((nota ?? "").trim());

export function siOfDay(works: SiWork[]): DaySi {
  const active = works.filter((work) => !INACTIVE.has(work.status) && work.reprogramadaParaId === null && !isDayOff(work.nota));
  if (!active.length) return { kind: "unplanned" };

  const numbers = [...new Set(active.flatMap((work) => (work.siRejeitada ? [] : siNumbers(work.si))))];
  if (numbers.length) return { kind: "si", numbers };

  const rejected = active.find((work) => work.siRejeitada);
  if (rejected) return { kind: "check", label: "SI rejeitada", detail: rejected.si?.trim() || null };
  if (active.some((work) => work.siAMarcar)) return { kind: "check", label: "SI a marcar", detail: null };
  const other = active.find((work) => work.si?.trim());
  if (other) return { kind: "check", label: "conferir SI", detail: other.si!.trim() };
  return { kind: "normal" };
}
