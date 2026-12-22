import type { PontoPessoas } from "../../server/gerenciador";
import { formatWorkdayDuration } from "./workday";

/** Hora extra de cada pessoa da equipe, em cada dia, pelo ponto do Gerenciador de Equipes. */
export interface PersonDay {
  day: string;
  /** `open`: hoje, ainda sem fechar. `waiting`: o Gerenciador ainda não tem o ponto do dia. */
  state: "extra" | "none" | "incomplete" | "open" | "absent" | "waiting";
  text: string;
  clock: string | null;
}

export interface PeopleTable {
  rows: Array<{ name: string; role: string; cells: PersonDay[]; total: string | null }>;
  /** Total de cada dia, na ordem pedida; null quando ninguém gerou. */
  dayTotals: Array<string | null>;
  total: string | null;
}

const PARTICLES = new Set(["da", "de", "do", "das", "dos", "e"]);
const capitalize = (word: string) => word.charAt(0).toLocaleUpperCase("pt-BR") + word.slice(1);
export const personName = (value: string) =>
  value
    .trim()
    .toLocaleLowerCase("pt-BR")
    .split(/\s+/)
    .map((word, index) => (index && PARTICLES.has(word) ? word : capitalize(word)))
    .join(" ");

const duration = (minutes: number) => (minutes > 0 ? formatWorkdayDuration(minutes) : null);

export function peopleTable(data: PontoPessoas, days: string[], today: string): PeopleTable {
  const dayTotals = days.map(() => 0);
  const people = data.pessoas.map((person) => {
    let total = 0;
    const cells = days.map((day, index): PersonDay => {
      const punched = person.dias.find((item) => item.data === day);
      if (!punched) {
        if (day >= today) return { day, state: "open", text: "em aberto", clock: null };
        if (!data.ponto_ate || day > data.ponto_ate) return { day, state: "waiting", text: "sem ponto ainda", clock: null };
        return { day, state: "absent", text: "não bateu", clock: null };
      }
      const clock = punched.saida ? `${punched.entrada} às ${punched.saida}${punched.vira_a_noite ? " (+1)" : ""}` : `entrou ${punched.entrada}`;
      if (day >= today) return { day, state: "open", text: "em aberto", clock };
      total += punched.extra_min;
      dayTotals[index] += punched.extra_min;
      const extra = duration(punched.extra_min);
      if (!punched.completo) return { day, state: "incomplete", text: extra ? `${extra}, falta batida` : "falta batida", clock };
      return extra ? { day, state: "extra", text: extra, clock } : { day, state: "none", text: "sem extra", clock };
    });
    return { name: personName(person.nome), role: person.funcao ? capitalize(person.funcao.toLocaleLowerCase("pt-BR")) : "", cells, minutes: total };
  });
  people.sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name, "pt-BR"));
  return {
    rows: people.map(({ minutes, ...person }) => ({ ...person, total: duration(minutes) })),
    dayTotals: dayTotals.map(duration),
    total: duration(dayTotals.reduce((sum, value) => sum + value, 0))
  };
}
