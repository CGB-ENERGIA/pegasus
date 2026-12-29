import type { PlanVisitRow } from "../../server/plan-visits";
import type { VisitState } from "./plan-visit";
import { hours, moment } from "./repetition-page";
import { workshopReason } from "./workshop";

/** O que a página Programado x Realizado calcula a partir das linhas do servidor: filtros, resumo e textos. */

/** Na ordem em que pedem atenção. */
export const RESULTS = [
  { id: "away", label: "Não foi à obra" },
  { id: "passed", label: "Passou sem parar" },
  { id: "workshop", label: "Carro na oficina" },
  { id: "parked", label: "Carro sem percurso" },
  { id: "pending", label: "Ainda não chegou" },
  { id: "visited", label: "Foi à obra" },
  { id: "city", label: "Esteve na cidade" },
  { id: "unknown", label: "Sem como conferir" }
] as const;
export type ResultId = (typeof RESULTS)[number]["id"];

const RESULT_OF: Record<VisitState, ResultId> = {
  visited: "visited", passed: "passed", away: "away", workshop: "workshop", idle: "parked", noTrace: "parked", pending: "pending", city: "city", unplaced: "unknown", noVehicle: "unknown"
};
export const resultOf = (state: VisitState) => RESULT_OF[state];
export const resultLabel = (state: VisitState) => RESULTS.find((result) => result.id === RESULT_OF[state])!.label;
const rank = (row: PlanVisitRow) => RESULTS.findIndex((result) => result.id === RESULT_OF[row.state]);

export interface VisitFilters {
  /** Um dia, ou "all" para o período inteiro. */
  day: string;
  result: ResultId | null;
  base: string | null;
  /** Só obras; desligado, entram também emergência, custeio e PLA. */
  onlyWorks: boolean;
  term: string;
}

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function listRows(rows: readonly PlanVisitRow[], { day, result, base, onlyWorks, term }: VisitFilters): PlanVisitRow[] {
  const wanted = plain(term.trim());
  const shown = rows.filter(
    (row) =>
      (day === "all" || row.day === day) &&
      (!onlyWorks || row.category === "obra") &&
      (!base || row.base === base) &&
      (!result || RESULT_OF[row.state] === result) &&
      (!wanted || plain([row.prefix, row.plate, row.supervisor, row.city, row.note, row.pep].filter(Boolean).join(" ")).includes(wanted))
  );
  if (day !== "all") return shown.sort((a, b) => rank(a) - rank(b) || a.prefix.localeCompare(b.prefix) || a.id - b.id);
  const missed = new Map<string, number>();
  for (const row of shown) missed.set(row.prefix, (missed.get(row.prefix) ?? 0) + Number(row.state === "away"));
  return shown.sort((a, b) => missed.get(b.prefix)! - missed.get(a.prefix)! || a.prefix.localeCompare(b.prefix) || b.day.localeCompare(a.day) || a.id - b.id);
}

export interface VisitSummary {
  total: number;
  /** Obras em que o carro rodou e o local é conhecido: só nelas o GPS responde se a equipe foi. */
  checked: number;
  visited: number;
  /** Dadas como concluídas no SGPO sem o carro ter parado lá. */
  doneWithoutVisit: number;
  results: Record<ResultId, number>;
}

const isDone = (status: string) => /CONCLUIDA/i.test(status);

export function summaryOf(rows: readonly PlanVisitRow[]): VisitSummary {
  const results: Record<ResultId, number> = { away: 0, passed: 0, workshop: 0, parked: 0, pending: 0, visited: 0, city: 0, unknown: 0 };
  for (const row of rows) results[RESULT_OF[row.state]] += 1;
  return {
    total: rows.length,
    checked: results.visited + results.passed + results.away,
    visited: results.visited,
    doneWithoutVisit: rows.filter((row) => isDone(row.status) && (row.state === "away" || row.state === "passed")).length,
    results
  };
}

export const daySummaries = (days: readonly string[], rows: readonly PlanVisitRow[]) => days.map((day) => ({ day, ...summaryOf(rows.filter((row) => row.day === day)) }));

const distance = (meters: number) =>
  meters < 1000 ? `${Math.round(meters / 10) * 10} m` : `${(meters / 1000).toLocaleString("pt-BR", { maximumFractionDigits: meters < 10_000 ? 1 : 0 })} km`;

export function detailOf(row: PlanVisitRow): string {
  const { state, nearestM, where, shared } = row;
  switch (state) {
    case "visited":
      return shared ? "A mesma parada vale para outra obra ao lado." : "";
    case "passed":
      return `Passou ${nearestM === null ? "pela região" : `a ${distance(nearestM)}`}, sem parar 15 min.`;
    case "away": {
      const near = nearestM === null ? "" : `O mais perto que chegou: ${distance(nearestM)}.`;
      if (!where) return near;
      const place = where.label ? (where.label.startsWith("a ") ? where.label : `em ${where.label}`) : "em outro lugar";
      return `${near} Ficou mais tempo ${place}, ${hours(where.minutes)}.`.trim();
    }
    case "workshop": {
      if (!row.workshop) return "";
      const { from, to, forecast } = row.workshop;
      const when = (at: number) => { const { date, time } = moment(at); return date === `${row.day.slice(8, 10)}/${row.day.slice(5, 7)}` ? `às ${time}` : `em ${date} às ${time}`; };
      const until = to !== null ? `, saiu ${when(to)}` : forecast !== null ? `, previsão ${when(forecast).replace(/^(às|em) /, "")}` : "";
      return `${workshopReason(row.workshop)}. Entrou ${when(from)}${until}.`;
    }
    case "idle":
      return "O carro não rodou neste dia.";
    case "noTrace":
      return "Não rodou ou ficou sem sinal neste dia.";
    case "pending":
      return nearestM === null ? "O percurso de hoje ainda não chegou." : `O mais perto até agora: ${distance(nearestM)}.`;
    case "city":
      return `${row.suspect ? "Local errado" : "Sem local"} no SGPO: não dá para dizer se foi na obra.${shared ? " A parada também vale para outra obra da equipe." : ""}`;
    case "unplaced":
      return row.suspect ? "O local no SGPO está errado: fica longe demais do município." : "Sem local no SGPO.";
    case "noVehicle":
      return "Equipe sem veículo no cadastro.";
  }
}

const STATUS: Record<string, string> = { CONCLUIDA: "Concluída", OBRA_CONCLUIDA: "Obra concluída", ANDAMENTO: "Em andamento", PROGRAMADA: "Programada" };
export const statusText = (status: string) => {
  const text = status.trim().replace(/_/g, " ").toLocaleLowerCase("pt-BR");
  return STATUS[status.trim().toUpperCase()] ?? text.charAt(0).toLocaleUpperCase("pt-BR") + text.slice(1);
};

// ---- Escolhas guardadas ----

export const VISIT_PERIODS = [7, 14] as const;
export interface VisitChoices {
  period: (typeof VISIT_PERIODS)[number];
  /** "all", "today", "last" (último dia fechado com obra) ou AAAA-MM-DD. */
  day: string;
  result: ResultId | null;
  base: string | null;
  onlyWorks: boolean;
}
export const VISIT_CHOICES_KEY = "pegasus.planVisits";

export function readVisitChoices(storage: Pick<Storage, "getItem"> | undefined): VisitChoices {
  let saved: Record<string, unknown> = {};
  try {
    saved = (JSON.parse(storage?.getItem(VISIT_CHOICES_KEY) ?? "{}") ?? {}) as Record<string, unknown>;
  } catch {
    // Sem armazenamento ou valor estragado: vale o padrão.
  }
  return {
    period: saved.period === 14 ? 14 : 7,
    day: typeof saved.day === "string" && /^(all|today|last|\d{4}-\d{2}-\d{2})$/.test(saved.day) ? saved.day : "last",
    result: RESULTS.find((result) => result.id === saved.result)?.id ?? null,
    base: typeof saved.base === "string" && saved.base ? saved.base : null,
    onlyWorks: saved.onlyWorks !== false
  };
}

const lastWorked = (days: readonly string[], today: string, rows: readonly PlanVisitRow[]) => {
  const closed = days.filter((day) => day !== today);
  const worked = new Set(rows.filter((row) => row.category === "obra").map((row) => row.day));
  return [...closed].reverse().find((day) => worked.has(day)) ?? closed[closed.length - 1] ?? today;
};

/** O dia salvo, no calendário de agora. */
export function savedDay(saved: string, days: readonly string[], today: string, rows: readonly PlanVisitRow[]): string {
  if (saved === "all") return "all";
  const day = saved === "today" ? today : saved;
  return days.includes(day) ? day : lastWorked(days, today, rows);
}

/** O que guardar: hoje e o último dia são lembrados pelo sentido, não pela data. */
export function dayToSave(day: string, days: readonly string[], today: string, rows: readonly PlanVisitRow[]): string {
  if (day === "all") return "all";
  if (day === today) return "today";
  return day === lastWorked(days, today, rows) ? "last" : day;
}
