import type { PlannedWork } from "../types";
import { isDayOff } from "./si-rule";

/** O que o SGPO informa de uma obra, pronto para ler no cartão. */
export interface WorkInfo {
  /** "Folga (DSR)": o planejamento lança folga e feriado como se fosse obra. */
  dayOff: string | null;
  pep: string | null;
  note: string | null;
  /** O resto, em pares; só o que veio preenchido. */
  details: Array<[label: string, value: string]>;
}

const PERIODS: Record<string, string> = { INTEGRAL: "Dia inteiro", MANHA: "Manhã", TARDE: "Tarde", NOITE: "Noite" };

/** "LINHA VIVA" vira "Linha viva"; o que está entre parênteses é sigla e fica. */
const sentence = (value: string) => {
  const lower = value.toLocaleLowerCase("pt-BR").replace(/\(.*?\)/g, (part) => part.toLocaleUpperCase("pt-BR"));
  return lower.charAt(0).toLocaleUpperCase("pt-BR") + lower.slice(1);
};
const period = (value: string) => PERIODS[value.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase()] ?? sentence(value);

function siText(work: PlannedWork): string | null {
  if (work.si === undefined) return null;
  if (work.siRejected) return work.si ? `${work.si}, rejeitada` : "Rejeitada";
  return work.si ?? (work.siPending ? "A marcar" : "Não tem");
}

export function workInfo(work: PlannedWork): WorkInfo {
  if (isDayOff(work.note)) return { dayOff: sentence(work.note!.trim()), pep: null, note: null, details: [] };
  const codes = [...new Set(work.points.map((point) => point.code).filter(Boolean))];
  const pairs: Array<[string, string | null | undefined]> = [
    ["SI", siText(work)],
    ["Período", work.period && period(work.period)],
    ["Tipo", work.kind && sentence(work.kind)],
    ["Alimentador", work.feeder],
    [codes.length > 1 ? "Pontos (PG)" : "Ponto (PG)", codes.join(", ")]
  ];
  return { dayOff: null, pep: work.pep, note: work.note, details: pairs.filter((pair): pair is [string, string] => Boolean(pair[1])) };
}
