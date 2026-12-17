/** Situação do checklist de uma placa num dia. Placa fora do mapa = não fez e não tem justificativa. */
export type ChecklistMark =
  | { status: "ok" | "nc" | "blocking"; id: string; at: number; operator: string; nc: number; blocking: number; count: number }
  | { status: "justified"; reason: string };

export interface ChecklistDay {
  configured: boolean;
  day: string;
  plates: Record<string, ChecklistMark>;
}

/** Checklist completo, como o sistema de frota guarda. */
export interface ChecklistDetail {
  id: string;
  tipo: string;
  nome_operador: string;
  matricula: string;
  dados_veiculo: Record<string, string> | null;
  data_inspecao: string;
  respostas: Record<string, string> | null;
  observacoes: Record<string, string> | null;
  problemas: string | null;
  descricao_problema: string | null;
  nome_supervisor: string | null;
  evidencia_urls: string[] | null;
  created_at: string;
}

export const plateKey = (plate: string | null | undefined) => (plate ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export interface ChecklistBadge {
  tone: "ok" | "nc" | "blocking" | "justified" | "missing" | "idle";
  emoji: string;
  text: string;
}

const clock = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" });

/** O selo mostrado para um veículo. Sem marca: cobra de quem rodou, só informa de quem não rodou. */
export function checklistBadge(mark: ChecklistMark | undefined, moved: boolean): ChecklistBadge {
  if (!mark) return moved ? { tone: "missing", emoji: "❌", text: "Rodou sem checklist" } : { tone: "idle", emoji: "➖", text: "Sem checklist" };
  if (mark.status === "justified") {
    const reason = mark.reason.charAt(0).toUpperCase() + mark.reason.slice(1).toLocaleLowerCase("pt-BR");
    return { tone: "justified", emoji: "🔵", text: `Sem checklist · ${reason}` };
  }
  const time = clock.format(mark.at);
  if (mark.status === "blocking") return { tone: "blocking", emoji: "⛔", text: `NC impeditiva · ${time}` };
  if (mark.status === "nc") return { tone: "nc", emoji: "⚠️", text: `Checklist com ${mark.nc} NC · ${time}` };
  return { tone: "ok", emoji: "✅", text: `Checklist feito · ${time}` };
}

interface Schema {
  grupos: Array<{ titulo: string; itens: Array<{ id: string; label: string; imperativo?: boolean }> }>;
}

export interface ChecklistAnswer {
  id: string;
  label: string;
  imperative: boolean;
  answer: string;
  note: string;
}

/** Respostas de um checklist com os nomes dos itens do modelo, e as não conformidades à parte. */
export function checklistAnswers(
  respostas: Record<string, string> | null,
  observacoes: Record<string, string> | null,
  schema: Schema | undefined
) {
  const answers = respostas ?? {};
  const notes = observacoes ?? {};
  const known = new Set<string>();
  const groups: Array<{ title: string; items: ChecklistAnswer[] }> = [];
  for (const group of schema?.grupos ?? []) {
    const items = group.itens
      .filter((item) => item.id in answers)
      .map((item): ChecklistAnswer => {
        known.add(item.id);
        return { id: item.id, label: item.label, imperative: Boolean(item.imperativo), answer: answers[item.id], note: notes[item.id] ?? "" };
      });
    if (items.length) groups.push({ title: group.titulo, items });
  }
  const others = Object.keys(answers)
    .filter((id) => !known.has(id) && ["c", "nc", "na"].includes(answers[id]))
    .map((id): ChecklistAnswer => ({ id, label: id, imperative: false, answer: answers[id], note: notes[id] ?? "" }));
  if (others.length) groups.push({ title: "Outros itens", items: others });

  const all = groups.flatMap((group) => group.items);
  const count = (value: string) => all.filter((item) => item.answer === value).length;
  return {
    counts: { c: count("c"), nc: count("nc"), na: count("na") },
    problems: all.filter((item) => item.answer === "nc"),
    groups
  };
}
