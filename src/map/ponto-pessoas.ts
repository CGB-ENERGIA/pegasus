import type { PessoaDia, PontoPessoas } from "../../server/gerenciador";
import type { DaySi, SiDays } from "./si-rule";
import { formatWorkdayDuration } from "./workday";

/** Hora extra de cada pessoa da equipe na semana, pelo ponto do Gerenciador de Equipes. */

/** Limite de hora extra por dia (art. 59 da CLT), o mesmo do Ponto Diário. */
export const EXTRA_LIMIT_MIN = 120;
/** Regra da operação: em dia sem SI, 2h de almoço, com a mesma tolerância do Ponto Diário. */
const LUNCH_MIN = 120;
const LUNCH_TOLERANCE_MIN = 10;
/** Só se cobra almoço de quem trabalhou mais de 6h; menos que `LUNCH_NONE_MIN` descontado é "sem almoço". */
const LUNCH_REQUIRED_AFTER_MIN = 360;
const LUNCH_NONE_MIN = 15;
/** Um dia "concentrou" a semana quando tem pelo menos esta parte do total. */
const PEAK_SHARE = 0.45;

export interface PersonDay {
  day: string;
  /** `open`: hoje, ainda sem fechar. `waiting`: o Gerenciador ainda não tem o ponto do dia. */
  state: "extra" | "none" | "incomplete" | "open" | "absent" | "waiting" | "future";
  minutes: number;
  text: string;
  clock: string | null;
  /** Passou de 2h de hora extra no dia. */
  over: boolean;
  lunch: LunchNote | null;
}

export interface LunchNote {
  text: string;
  /** Minutos que faltaram para as 2h; 0 quando não dá para cobrar. */
  missing: number;
  /** Dia sem SI, com certeza: a falta de almoço é um problema. */
  alert: boolean;
}

/** O que aparece sob o dia: a SI, ou o que conferir no SGPO. */
export interface DayNote {
  text: string;
  title: string;
  check: boolean;
}

export interface PersonRow {
  name: string;
  role: string;
  cells: PersonDay[];
  minutes: number;
}

export interface PeopleTable {
  /** Segunda a sexta sempre; sábado e domingo só quando alguém bateu o ponto. */
  days: string[];
  dayNotes: Array<DayNote | null>;
  rows: PersonRow[];
  dayTotals: number[];
  minutes: number;
  /** A semana ainda não terminou. */
  ongoing: boolean;
}

// ---------------------------------------------------------------------------------------------
// Semana (AAAA-MM-DD, segunda a domingo)
// ---------------------------------------------------------------------------------------------

const DAY_MS = 86_400_000;
const noon = (day: string) => Date.parse(`${day}T12:00:00Z`);
const addDays = (day: string, count: number) => new Date(noon(day) + count * DAY_MS).toISOString().slice(0, 10);

export function weekOf(day: string): string[] {
  const monday = addDays(day, -((new Date(noon(day)).getUTCDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}
export const shiftWeek = (week: string[], weeks: number) => weekOf(addDays(week[0], weeks * 7));

const MONTHS = ["jan.", "fev.", "mar.", "abr.", "mai.", "jun.", "jul.", "ago.", "set.", "out.", "nov.", "dez."];
const month = (day: string) => MONTHS[Number(day.slice(5, 7)) - 1];
export function weekLabel(week: string[]): string {
  const [from, to] = [week[0], week[6]];
  const start = from.slice(0, 7) === to.slice(0, 7) ? from.slice(8) : `${from.slice(8)} de ${month(from)}`;
  return `${start} a ${to.slice(8)} de ${month(to)}`;
}

const WEEKDAYS = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
const weekdayOf = (day: string) => new Date(noon(day)).getUTCDay();
const onWeekday = (day: string) => `${weekdayOf(day) % 6 === 0 ? "no" : "na"} ${WEEKDAYS[weekdayOf(day)].toLocaleLowerCase("pt-BR")}`;

// ---------------------------------------------------------------------------------------------
// Tabela
// ---------------------------------------------------------------------------------------------

const PARTICLES = new Set(["da", "de", "do", "das", "dos", "e"]);
const capitalize = (word: string) => word.charAt(0).toLocaleUpperCase("pt-BR") + word.slice(1);
export const personName = (value: string) =>
  value
    .trim()
    .toLocaleLowerCase("pt-BR")
    .split(/\s+/)
    .map((word, index) => (index && PARTICLES.has(word) ? word : capitalize(word)))
    .join(" ");

function lunchOf(punched: PessoaDia, si: DaySi | null): LunchNote | null {
  const taken = punched.intervalo_min;
  if (taken === null || punched.trabalhado_min <= LUNCH_REQUIRED_AFTER_MIN || si?.kind === "si") return null;
  const none = taken < LUNCH_NONE_MIN;
  // Sem saber se o dia tinha SI, só se diz que não houve almoço.
  if (si?.kind !== "normal") return none ? { text: "sem almoço", missing: 0, alert: false } : null;
  if (taken >= LUNCH_MIN - LUNCH_TOLERANCE_MIN) return null;
  return { text: none ? "sem almoço" : `almoço ${formatWorkdayDuration(taken)}`, missing: LUNCH_MIN - taken, alert: true };
}

function noteOf(si: DaySi | null, worked: boolean): DayNote | null {
  if (si?.kind === "si") {
    const more = si.numbers.length > 1 ? ` +${si.numbers.length - 1}` : "";
    return { text: `SI ${si.numbers[0]}${more}`, title: `SI ${si.numbers.join(", ")}: a equipe não tira almoço`, check: false };
  }
  if (si?.kind === "check") return { text: si.label, title: si.detail ? `No SGPO: ${si.detail}` : "Marcada assim no SGPO", check: true };
  if (si?.kind === "unplanned" && worked) return { text: "sem programação", title: "O SGPO não tem programação ativa da equipe neste dia", check: false };
  return null;
}

function cellOf(day: string, punched: PessoaDia | undefined, pontoAte: string | null, today: string, si: DaySi | null): PersonDay {
  const cell = (state: PersonDay["state"], text: string, more: Partial<PersonDay> = {}): PersonDay => ({ day, state, minutes: 0, text, clock: null, over: false, lunch: null, ...more });
  if (day > today) return cell("future", "");
  if (!punched) {
    if (day === today) return cell("open", "em aberto");
    return !pontoAte || day > pontoAte ? cell("waiting", "sem ponto ainda") : cell("absent", "não bateu");
  }
  const clock = punched.saida ? `${punched.entrada} às ${punched.saida}${punched.vira_a_noite ? " (+1)" : ""}` : `entrou ${punched.entrada}`;
  if (day === today) return cell("open", "em aberto", { clock });
  const minutes = punched.extra_min;
  const extra = minutes > 0 ? formatWorkdayDuration(minutes) : null;
  const facts = {
    clock,
    minutes,
    over: minutes > EXTRA_LIMIT_MIN,
    lunch: lunchOf(punched, si)
  };
  if (!punched.completo) return cell("incomplete", extra ? `${extra}, falta batida` : "falta batida", facts);
  return extra ? cell("extra", extra, facts) : cell("none", "sem extra", facts);
}

/** `si`: a SI de cada dia, do SGPO; null quando não foi possível saber. */
export function peopleTable(data: PontoPessoas, week: string[], today: string, si: SiDays | null = null): PeopleTable {
  const siOn = (day: string): DaySi | null => (si ? (si[day] ?? { kind: "unplanned" }) : null);
  const punchedOn = (day: string) => data.pessoas.some((person) => person.dias.some((item) => item.data === day));
  const days = week.filter((day, index) => index < 5 || punchedOn(day));
  const rows = data.pessoas.map((person): PersonRow => {
    const cells = days.map((day) => cellOf(day, person.dias.find((item) => item.data === day), data.ponto_ate, today, siOn(day)));
    return {
      name: personName(person.nome),
      role: person.funcao ? capitalize(person.funcao.toLocaleLowerCase("pt-BR")) : "",
      cells,
      minutes: cells.reduce((sum, cell) => sum + cell.minutes, 0)
    };
  });
  rows.sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name, "pt-BR"));
  const dayTotals = days.map((_, index) => rows.reduce((sum, row) => sum + row.cells[index].minutes, 0));
  return { days, dayNotes: days.map((day) => noteOf(siOn(day), punchedOn(day))), rows, dayTotals, minutes: dayTotals.reduce((sum, value) => sum + value, 0), ongoing: today <= week[6] };
}

const people = (count: number) => `${count} ${count === 1 ? "pessoa" : "pessoas"}`;

const listed = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}` : items[0]);

/** Quem ficou sem as 2h de almoço em dia sem SI, e quanto da hora extra vem disso. */
function lunchCheck(table: PeopleTable): string | null {
  const found = table.days.flatMap((day, index) => {
    const count = table.rows.filter((row) => row.cells[index].lunch?.alert).length;
    return count ? [{ name: WEEKDAYS[weekdayOf(day)].toLocaleLowerCase("pt-BR"), count }] : [];
  });
  if (!found.length) return null;
  const same = found.length > 1 && found.every((item) => item.count === found[0].count);
  const days = same ? `${listed(found.map((item) => item.name))} (${people(found[0].count)} em cada)` : listed(found.map((item) => `${item.name} (${people(item.count)})`));
  const extra = table.rows.flatMap((row) => row.cells).reduce((sum, cell) => sum + Math.min(cell.minutes, cell.lunch?.missing ?? 0), 0);
  return `Menos de 2h de almoço em dia sem SI: ${days}.${extra ? ` ${formatWorkdayDuration(extra)} dessas horas extras vêm disso.` : ""}`;
}

/** A semana em uma frase: quanto, onde pesou e o que vale conferir. */
export function weekSummary(table: PeopleTable): { total: string | null; text: string; check: string | null } {
  const check = lunchCheck(table);
  const soFar = table.ongoing ? ", até agora" : "";
  if (!table.minutes) return { total: null, text: `Sem hora extra na semana${soFar}.`, check };

  const top = Math.max(...table.dayTotals);
  const topDay = table.days[table.dayTotals.indexOf(top)];
  const peak =
    top === table.minutes
      ? `Foi tudo ${onWeekday(topDay)}`
      : top >= table.minutes * PEAK_SHARE
        ? `${WEEKDAYS[weekdayOf(topDay)]} concentrou ${formatWorkdayDuration(top)}`
        : null;
  const overCount = table.rows.filter((row) => row.cells.some((cell) => cell.over)).length;
  const over = overCount ? `${people(overCount)} ${overCount === 1 ? "passou" : "passaram"} de 2h em algum dia` : null;
  const facts = [peak, over].filter(Boolean).join(", e ");
  return { total: formatWorkdayDuration(table.minutes), text: `de hora extra da equipe na semana${soFar}.${facts ? ` ${facts}.` : ""}`, check };
}
