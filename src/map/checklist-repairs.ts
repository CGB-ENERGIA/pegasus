import { sentence } from "./fleet-care";

/** Idas à oficina por defeito, com o que o checklist de antes dizia. */
export interface ChecklistRepair {
  plate: string;
  prefix: string;
  supervisor: string;
  base: string;
  type: string;
  field: boolean;
  os: string | null;
  /** Entrada na oficina. */
  from: number;
  reason: string | null;
  /** flagged: item não conforme; written: tudo conforme, com um problema escrito no texto; silent: nenhum aviso. */
  warning: "flagged" | "written" | "silent";
  /** O que o motorista escreveu. */
  text: string | null;
  /** O checklist que avisou ou, sem aviso, o último antes da entrada. */
  checklist: { id: string; day: string; at: number };
}

export interface ChecklistRepairs {
  repairs: ChecklistRepair[];
  /** Idas em que o checklist não pôde ser lido: não entram na conta. */
  failed: number;
}

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[.!\s]+/g, " ").trim();

/** "Nenhum", "não", "tudo certo": o campo foi preenchido para dizer que não há problema. */
const NOTHING = /^([-–/ ]*|n\/?a|ok|nada|normal|conforme|nenhum[a]?( problema| defeito)?|nao( ha| tem| houve| existe)?( nenhum)?( problemas?| defeitos?)?|(esta )?tudo (certo|ok|bem|normal|conforme|em ordem)|sem (p\w*blemas?|defeitos?|avarias?|alterac(ao|oes)|observac(ao|oes)))$/;

/** O texto digitado, sem quebras de linha nem tudo em maiúsculas. */
export function oneLine(text: string): string {
  const line = sentence(text.split(/\r?\n/).map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean).join("; ").replace(/; (?=e\s)/gi, " "));
  return line.charAt(0).toLocaleUpperCase("pt-BR") + line.slice(1);
}

/** O defeito que o motorista escreveu; null quando os campos estão vazios ou dizem que não há nada. */
export function writtenProblem(...fields: Array<string | null | undefined>): string | null {
  const found = fields.find((field) => field && !NOTHING.test(plain(field)));
  return found ? oneLine(found) : null;
}

/** Revisão é programada: não é defeito que o checklist pudesse avisar. */
export const isRoutine = (reason: string | null) => /^revisao( geral| periodica| preventiva)?$/.test(plain(reason ?? ""));

export function listRepairs(repairs: readonly ChecklistRepair[], { base, wholeFleet, term }: { base: string | null; wholeFleet: boolean; term: string }): ChecklistRepair[] {
  const wanted = plain(term);
  return repairs
    .filter((item) => (wholeFleet || item.field) && (!base || item.base === base) && (!wanted || plain(`${item.prefix} ${item.plate} ${item.supervisor} ${item.type}`).includes(wanted)))
    .sort((a, b) => b.from - a.from);
}

/** A linha da página; null quando não há o que dizer. */
export function repairsLine(repairs: readonly ChecklistRepair[]): { main: string; rest: string | null } | null {
  const total = repairs.length;
  if (!total) return null;
  const silent = repairs.filter((item) => item.warning === "silent").length;
  const written = repairs.filter((item) => item.warning === "written").length;
  const main =
    total === 1
      ? `A única ida à oficina por defeito ${silent ? "não tinha" : "tinha"} aviso no checklist`
      : silent
        ? `${silent} de ${total} idas à oficina por defeito não ${silent === 1 ? "tinha" : "tinham"} aviso no checklist`
        : `As ${total} idas à oficina por defeito tinham aviso no checklist`;
  return { main, rest: written ? `Em ${written} o motorista escreveu um problema, mas marcou tudo conforme.` : null };
}
