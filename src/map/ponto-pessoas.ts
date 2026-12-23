import type { PessoaDia, PontoPessoas } from "../../server/gerenciador";
import { formatWorkdayDuration } from "./workday";

/** Hora extra de cada pessoa da equipe na semana, pelo ponto do Gerenciador de Equipes. */

/** Limite de hora extra por dia (art. 59 da CLT), o mesmo do Ponto Diário. */
export const EXTRA_LIMIT_MIN = 120;
/** Acima de 6h de trabalho o almoço é obrigatório (art. 71); menos que isto descontado é "sem almoço". */
const LUNCH_REQUIRED_AFTER_MIN = 360;
const LUNCH_MISSING_MIN = 15;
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
  /** Jornada acima de 6h sem intervalo descontado. */
  noLunch: boolean;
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

function cellOf(day: string, punched: PessoaDia | undefined, pontoAte: string | null, today: string): PersonDay {
  const cell = (state: PersonDay["state"], text: string, more: Partial<PersonDay> = {}): PersonDay => ({ day, state, minutes: 0, text, clock: null, over: false, noLunch: false, ...more });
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
    noLunch: punched.trabalhado_min > LUNCH_REQUIRED_AFTER_MIN && punched.intervalo_min !== null && punched.intervalo_min < LUNCH_MISSING_MIN
  };
  if (!punched.completo) return cell("incomplete", extra ? `${extra}, falta batida` : "falta batida", facts);
  return extra ? cell("extra", extra, facts) : cell("none", "sem extra", facts);
}

export function peopleTable(data: PontoPessoas, week: string[], today: string): PeopleTable {
  const punchedOn = (day: string) => data.pessoas.some((person) => person.dias.some((item) => item.data === day));
  const days = week.filter((day, index) => index < 5 || punchedOn(day));
  const rows = data.pessoas.map((person): PersonRow => {
    const cells = days.map((day) => cellOf(day, person.dias.find((item) => item.data === day), data.ponto_ate, today));
    return {
      name: personName(person.nome),
      role: person.funcao ? capitalize(person.funcao.toLocaleLowerCase("pt-BR")) : "",
      cells,
      minutes: cells.reduce((sum, cell) => sum + cell.minutes, 0)
    };
  });
  rows.sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name, "pt-BR"));
  const dayTotals = days.map((_, index) => rows.reduce((sum, row) => sum + row.cells[index].minutes, 0));
  return { days, rows, dayTotals, minutes: dayTotals.reduce((sum, value) => sum + value, 0), ongoing: today <= week[6] };
}

const people = (count: number) => `${count} ${count === 1 ? "pessoa" : "pessoas"}`;

/** A semana em uma frase: quanto, onde pesou e o que vale conferir. */
export function weekSummary(table: PeopleTable): { total: string | null; text: string; check: string | null } {
  const missing = table.days.flatMap((day, index) => {
    const count = table.rows.filter((row) => row.cells[index].noLunch).length;
    return count ? [`${onWeekday(day)} (${people(count)})`] : [];
  });
  const check = missing.length ? `Sem almoço descontado ${missing.join(", ")}: confira se trabalharam direto ou se faltou registrar o intervalo.` : null;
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
