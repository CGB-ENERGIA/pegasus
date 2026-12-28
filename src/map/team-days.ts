import type { EquipeDias, EscalaAviso, EscalaDia } from "../../server/gerenciador";
import { personName } from "./ponto-pessoas";

/** Quem da equipe trabalha hoje e amanhã, pela Escala do Gerenciador, e quem precisa entrar mais tarde. */

export interface TeamDay {
  text: string;
  works: boolean;
  notices: Array<{ text: string; title: string }>;
}

export interface TeamDaysView {
  /** Quantos trabalham, "4 de 5", hoje e amanhã. */
  headings: [string, string];
  rows: Array<{ name: string; role: string; days: [TeamDay, TeamDay] }>;
  /** O que não pode esperar a página da equipe: alguém ainda sem as 11h de descanso. */
  notice: string | null;
}

const NOTICE: Record<EscalaAviso["tipo"], (notice: EscalaAviso) => string> = {
  entrada: ({ a_partir }) => (a_partir ? `só a partir de ${a_partir}` : "descanso curto"),
  folga: () => "precisa de folga",
  jornada: () => "reduzir a jornada"
};

function dayOf(day: EscalaDia | undefined): TeamDay {
  if (!day) return { text: "sem escala", works: false, notices: [] };
  const works = day.situacao === "trabalha";
  return {
    text: works ? (day.entrada ?? "trabalha") : (day.situacao ?? "sem escala"),
    works,
    notices: day.avisos.map((notice) => ({ text: NOTICE[notice.tipo](notice), title: notice.motivo }))
  };
}

/** "Josenilton Mariano Lima Junior" cabe no aviso como "Josenilton Junior". */
const shortName = (name: string) => {
  const parts = personName(name).split(" ");
  return parts.length > 2 ? `${parts[0]} ${parts[parts.length - 1]}` : parts.join(" ");
};

/** `clock`: a hora de agora (HH:MM), para o aviso de hoje sair quando a pessoa já pode entrar. */
export function teamDays({ pessoas }: EquipeDias, today: string, tomorrow: string, clock: string): TeamDaysView | null {
  const on = (person: EquipeDias["pessoas"][number], day: string) => person.dias.find((item) => item.data === day);
  if (!pessoas.some((person) => on(person, today)?.situacao || on(person, tomorrow)?.situacao)) return null;

  const heading = (day: string) => `${pessoas.filter((person) => on(person, day)?.situacao === "trabalha").length} de ${pessoas.length}`;
  const late = (day: string) =>
    pessoas.flatMap((person) => {
      const from = on(person, day)?.avisos.find((notice) => notice.tipo === "entrada")?.a_partir;
      return from && (day !== today || clock < from) ? [{ name: shortName(person.nome), from }] : [];
    });
  const noticeOf = (day: string, when: string) => {
    const found = late(day);
    if (!found.length) return null;
    return found.length === 1 ? `${found[0].name} só pode entrar às ${found[0].from} ${when}` : `${found.length} pessoas precisam entrar mais tarde ${when}`;
  };
  return {
    headings: [heading(today), heading(tomorrow)],
    rows: pessoas.map((person) => ({
      name: personName(person.nome),
      role: person.funcao ? person.funcao.charAt(0).toLocaleUpperCase("pt-BR") + person.funcao.slice(1).toLocaleLowerCase("pt-BR") : "",
      days: [dayOf(on(person, today)), dayOf(on(person, tomorrow))]
    })),
    notice: noticeOf(today, "hoje") ?? noticeOf(tomorrow, "amanhã")
  };
}
