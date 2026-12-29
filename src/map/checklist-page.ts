import type { ChecklistRow } from "../../server/checklist-period";
import { deniesRunning, localDay, type ChecklistMark } from "./checklist";

/** O que a página de Checklists calcula a partir das linhas do servidor: situação, filtros e ordem. */

/** Na ordem em que pedem atenção. Só existem para dias em que o carro rodou. */
export const CHECKLIST_STATES = [
  { id: "missing", label: "Sem checklist" },
  { id: "denied", label: "Justificou que não rodou" },
  { id: "blocking", label: "Com item impeditivo" },
  { id: "late", label: "Enviado outro dia" },
  { id: "justified", label: "Com justificativa" },
  { id: "done", label: "Feito" }
] as const;
export type ChecklistState = (typeof CHECKLIST_STATES)[number]["id"];

export function cellState(day: string, mark: ChecklistMark | null): ChecklistState {
  if (!mark) return "missing";
  if (mark.status === "justified") return deniesRunning(mark) ? "denied" : "justified";
  if (mark.status === "blocking") return "blocking";
  return localDay.format(mark.firstAt) > day ? "late" : "done";
}

export interface ChecklistFilters {
  /** Um dia, ou "all" para o período inteiro. */
  day: string;
  state: ChecklistState | null;
  base: string | null;
  wholeFleet: boolean;
  term: string;
}

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const statesOf = (row: ChecklistRow, day: string) =>
  Object.entries(row.cells).flatMap(([each, cell]) => (day === "all" || each === day ? [cellState(each, cell.mark)] : []));
const rank = (state: ChecklistState) => CHECKLIST_STATES.findIndex((item) => item.id === state);

/** Em quantos dos dias em que rodou o carro ficou sem checklist. A justificativa que o GPS desmente conta como falta. */
export function missedDays(row: ChecklistRow): { missed: number; ran: number } {
  const states = statesOf(row, "all");
  return { missed: states.filter((state) => state === "missing" || state === "denied").length, ran: states.length };
}

export function listChecklistRows(rows: readonly ChecklistRow[], { day, state, base, wholeFleet, term }: ChecklistFilters): ChecklistRow[] {
  const wanted = plain(term.trim());
  const shown = rows.filter((row) => {
    if (!wholeFleet && !row.field) return false;
    if (base && row.base !== base) return false;
    if (wanted && !plain(`${row.prefix} ${row.plate} ${row.supervisor} ${row.type}`).includes(wanted)) return false;
    const states = statesOf(row, day);
    return states.length > 0 && (!state || states.includes(state));
  });
  const byName = (a: ChecklistRow, b: ChecklistRow) => a.prefix.localeCompare(b.prefix) || a.plate.localeCompare(b.plate);
  if (day !== "all") return shown.sort((a, b) => rank(statesOf(a, day)[0]) - rank(statesOf(b, day)[0]) || byName(a, b));
  // O que está filtrado manda na ordem; sem filtro, as faltas.
  const weight = (row: ChecklistRow) => (state ? statesOf(row, "all").filter((each) => each === state).length : missedDays(row).missed);
  return shown.sort((a, b) => weight(b) - weight(a) || missedDays(a).ran - missedDays(b).ran || byName(a, b));
}

/** Quantas vezes cada situação aconteceu; num dia só, é o número de carros. */
export function countStates(rows: readonly ChecklistRow[], day: string): Record<ChecklistState, number> {
  const counts: Record<ChecklistState, number> = { missing: 0, denied: 0, blocking: 0, late: 0, justified: 0, done: 0 };
  for (const row of rows) for (const state of statesOf(row, day)) counts[state] += 1;
  return counts;
}

export interface ChecklistChoices {
  period: 7 | 14;
  /** "all", "today" ou AAAA-MM-DD. */
  day: string;
  state: ChecklistState | null;
  base: string | null;
  wholeFleet: boolean;
}
export const CHECKLIST_CHOICES_KEY = "pegasus.checklists";

export function readChecklistChoices(storage: Pick<Storage, "getItem"> | undefined): ChecklistChoices {
  let saved: Record<string, unknown> = {};
  try {
    saved = (JSON.parse(storage?.getItem(CHECKLIST_CHOICES_KEY) ?? "{}") ?? {}) as Record<string, unknown>;
  } catch {
    // Sem armazenamento ou valor estragado: vale o padrão.
  }
  return {
    period: saved.period === 14 ? 14 : 7,
    day: typeof saved.day === "string" && /^(all|today|\d{4}-\d{2}-\d{2})$/.test(saved.day) ? saved.day : "today",
    // null é escolha: "todas as situações".
    state: saved.state === null ? null : (CHECKLIST_STATES.find((item) => item.id === saved.state)?.id ?? "missing"),
    base: typeof saved.base === "string" && saved.base ? saved.base : null,
    wholeFleet: saved.wholeFleet === true
  };
}
