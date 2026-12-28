import type { PessoaAlerta, PessoaDia, PontoPessoas, SemPonto } from "../../server/gerenciador";
import { countWithLunch, LUNCH_MIN, LUNCH_REQUIRED_AFTER_MIN, LUNCH_TOLERANCE_MIN } from "./lunch-rule";
import type { DaySi, SiDays } from "./si-rule";
import { formatWorkdayDuration } from "./workday";

/** Hora extra de cada pessoa da equipe na semana, pelo ponto do Gerenciador de Equipes. */

/** Limites do dia (art. 59 da CLT), os mesmos do Ponto Diário: 2h extras ou 10h de trabalho. */
export const EXTRA_LIMIT_MIN = 120;
const WORK_LIMIT_MIN = 600;
/** Menos que isto descontado é "sem almoço". */
const LUNCH_NONE_MIN = 15;
/** Um dia "concentrou" a semana quando tem pelo menos esta parte do total. */
const PEAK_SHARE = 0.45;

export interface PersonDay {
  day: string;
  /** `open`: hoje, ainda sem fechar. `waiting`: o Gerenciador ainda não tem o ponto do dia. */
  state: "extra" | "none" | "incomplete" | "open" | "absent" | "off" | "missed" | "waiting" | "future";
  minutes: number;
  text: string;
  clock: string | null;
  /** Passou de 2h de hora extra ou de 10h de trabalho no dia. */
  over: boolean;
  /** Descanso curto, dias seguidos e folga trabalhada. */
  alerts: RestAlert[];
  lunch: LunchNote | null;
  /** Hora extra que a regra do almoço tirou (dia normal com menos de 2h) ou devolveu (dia com SI). */
  removed: number;
  restored: number;
}

export interface RestAlert {
  code: "interjornada" | "dias_seguidos" | "folga_trabalhada";
  text: string;
  title: string;
}

export interface LunchNote {
  text: string;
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
  if (taken === null || punched.trabalhado_min <= LUNCH_REQUIRED_AFTER_MIN ) return null;
  const none = taken < LUNCH_NONE_MIN;
  // Com SI não há almoço: só vale dizer quando alguém bateu uma pausa mesmo assim.
  if (si?.kind === "si") return punched.almoco_batido && !none ? { text: `pausa batida ${formatWorkdayDuration(taken)}`, alert: false } : null;
  // Sem saber se o dia tinha SI, só se diz que não houve almoço.
  if (si?.kind !== "normal") return none ? { text: "sem almoço", alert: false } : null;
  if (taken >= LUNCH_MIN - LUNCH_TOLERANCE_MIN) return null;
  return { text: none ? "sem almoço" : `almoço ${formatWorkdayDuration(taken)}`, alert: true };
}

/** Do Ponto Diário para a célula: "9h57 entre as jornadas (mínimo 11h00)." vira "descanso 9h57". */
function alertsOf(found: readonly PessoaAlerta[]): RestAlert[] {
  return found.flatMap(({ codigo, detalhe }): RestAlert[] => {
    const start = (pattern: RegExp) => detalhe.match(pattern)?.[0];
    if (codigo === "interjornada") return [{ code: codigo, text: `descanso ${start(/^\d+h\d+/) ?? "curto"}`, title: detalhe }];
    if (codigo === "dias_seguidos") return [{ code: codigo, text: start(/^\d+º dia seguido/) ?? "sem folga na semana", title: detalhe }];
    if (codigo === "folga_trabalhada") return [{ code: codigo, text: "era folga", title: detalhe }];
    return [];
  });
}

const WITHOUT_PUNCH: Record<SemPonto, Pick<PersonDay, "state" | "text">> = {
  folga: { state: "off", text: "folga" }, feriado: { state: "off", text: "feriado" }, sobreaviso: { state: "off", text: "sobreaviso" },
  ausente: { state: "off", text: "ausente" }, falta: { state: "missed", text: "falta" }
};

function noteOf(si: DaySi | null, worked: boolean): DayNote | null {
  if (si?.kind === "si") {
    const more = si.numbers.length > 1 ? ` +${si.numbers.length - 1}` : "";
    return { text: `SI ${si.numbers[0]}${more}`, title: `SI ${si.numbers.join(", ")}: a equipe não tira almoço`, check: false };
  }
  if (si?.kind === "check") return { text: si.label, title: si.detail ? `No SGPO: ${si.detail}` : "Marcada assim no SGPO", check: true };
  if (si?.kind === "unplanned" && worked) return { text: "sem programação", title: "O SGPO não tem programação ativa da equipe neste dia", check: false };
  return null;
}

function cellOf(day: string, punched: PessoaDia | undefined, pontoAte: string | null, today: string, si: DaySi | null, reason: SemPonto | null): PersonDay {
  const cell = (state: PersonDay["state"], text: string, more: Partial<PersonDay> = {}): PersonDay => ({ day, state, minutes: 0, text, clock: null, over: false, alerts: [], lunch: null, removed: 0, restored: 0, ...more });
  if (day > today) return cell("future", "");
  if (!punched) {
    if (reason) return cell(WITHOUT_PUNCH[reason].state, WITHOUT_PUNCH[reason].text);
    if (day === today) return cell("open", "em aberto");
    return !pontoAte || day > pontoAte ? cell("waiting", "sem ponto ainda") : cell("absent", "não bateu");
  }
  const clock = punched.saida ? `${punched.entrada} às ${punched.saida}${punched.vira_a_noite ? " (+1)" : ""}` : `entrou ${punched.entrada}`;
  if (day === today) return cell("open", "em aberto", { clock });
  const { extra: minutes, worked, removed, restored } = countWithLunch(punched, si);
  const extra = minutes > 0 ? formatWorkdayDuration(minutes) : null;
  const facts = {
    clock,
    minutes,
    over: minutes > EXTRA_LIMIT_MIN || worked > WORK_LIMIT_MIN,
    alerts: alertsOf(punched.alertas),
    lunch: lunchOf(punched, si),
    removed,
    restored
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
    const cells = days.map((day) => cellOf(day, person.dias.find((item) => item.data === day), data.ponto_ate, today, siOn(day), person.sem_ponto.find((item) => item.data === day)?.motivo ?? null));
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

const dayName = (day: string) => WEEKDAYS[weekdayOf(day)].toLocaleLowerCase("pt-BR");
const sumOf = (table: PeopleTable, pick: (cell: PersonDay) => number) => table.rows.flatMap((row) => row.cells).reduce((sum, cell) => sum + pick(cell), 0);

/** Quem ficou sem as 2h de almoço em dia sem SI, e quanto saiu da hora extra por isso. */
function lunchCheck(table: PeopleTable): string | null {
  const found = table.days.flatMap((day, index) => {
    const count = table.rows.filter((row) => row.cells[index].lunch?.alert).length;
    return count ? [{ name: dayName(day), count }] : [];
  });
  if (!found.length) return null;
  const same = found.length > 1 && found.every((item) => item.count === found[0].count);
  const days = same ? `${listed(found.map((item) => item.name))} (${people(found[0].count)} em cada)` : listed(found.map((item) => `${item.name} (${people(item.count)})`));
  const removed = sumOf(table, (cell) => cell.removed);
  return `Menos de 2h de almoço em dia sem SI: ${days}.${removed ? ` A conta usa as 2h, e ${formatWorkdayDuration(removed)} saíram da hora extra.` : ""}`;
}

/** Em dia com SI o almoço só previsto não é descontado: quanto entrou na hora extra por isso. */
function siCheck(table: PeopleTable): string | null {
  const restored = sumOf(table, (cell) => cell.restored);
  if (!restored) return null;
  const days = table.days.filter((_, index) => table.rows.some((row) => row.cells[index].restored > 0));
  return `Dia com SI não tem almoço: ${listed(days.map(dayName))}. Sem esse desconto, ${formatWorkdayDuration(restored)} entraram na hora extra.`;
}

/** Quantas pessoas descansaram pouco, passaram de 6 dias seguidos ou trabalharam na folga. */
function restCheck(table: PeopleTable): string | null {
  const count = (code: RestAlert["code"]) => table.rows.filter((row) => row.cells.some((cell) => cell.alerts.some((alert) => alert.code === code))).length;
  const facts = [
    [count("interjornada"), "com menos de 11h entre as jornadas"], [count("dias_seguidos"), "com mais de 6 dias seguidos"], [count("folga_trabalhada"), count("folga_trabalhada") === 1 ? "que trabalhou na folga" : "que trabalharam na folga"]
  ] as const;
  const found = facts.filter(([total]) => total > 0).map(([total, what]) => `${people(total)} ${what}`);
  return found.length ? `Descanso: ${listed(found)}.` : null;
}

/** A semana em uma frase: quanto, onde pesou e o que vale conferir. */
export function weekSummary(table: PeopleTable): { total: string | null; text: string; check: string | null; si: string | null; rest: string | null } {
  const check = lunchCheck(table);
  const si = siCheck(table);
  const rest = restCheck(table);
  const soFar = table.ongoing ? ", até agora" : "";
  if (!table.minutes) return { total: null, text: `Sem hora extra na semana${soFar}.`, check, si, rest };

  const top = Math.max(...table.dayTotals);
  const topDay = table.days[table.dayTotals.indexOf(top)];
  const peak =
    top === table.minutes
      ? `Foi tudo ${onWeekday(topDay)}`
      : top >= table.minutes * PEAK_SHARE
        ? `${WEEKDAYS[weekdayOf(topDay)]} concentrou ${formatWorkdayDuration(top)}`
        : null;
  const overCount = table.rows.filter((row) => row.cells.some((cell) => cell.over)).length;
  const over = overCount ? `${people(overCount)} ${overCount === 1 ? "passou" : "passaram"} do limite do dia (2h extras ou 10h de trabalho)` : null;
  const facts = [peak, over].filter(Boolean).join(", e ");
  return { total: formatWorkdayDuration(table.minutes), text: `de hora extra da equipe na semana${soFar}.${facts ? ` ${facts}.` : ""}`, check, si, rest };
}
