/** Situação do checklist de uma placa num dia. Placa fora do mapa = não fez e não tem justificativa. `at` é o último envio; `firstAt`, o primeiro. */
export type ChecklistMark =
  | { status: "ok" | "nc" | "blocking"; id: string; at: number; firstAt: number; operator: string; nc: number; blocking: number; count: number; /** Os outros envios do dia, quando houve mais de um. */ earlier?: Array<{ id: string; at: number; nc: number }> }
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

/** Placa de verdade, antiga ou Mercosul. No rastreador, o campo da placa às vezes traz o modelo do carro. */
export const isPlate = (plate: string | null | undefined) => /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(plateKey(plate));

export interface ChecklistBadge {
  tone: "ok" | "nc" | "blocking" | "justified" | "missing" | "idle";
  emoji: string;
  text: string;
}

const clock = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" });

const DENIED_TEXT = "Justificou “não rodou”, mas rodou";
/** A justificativa diz que o carro não rodou, e o GPS mostra que rodou. */
export const deniesRunning = (mark: ChecklistMark | null | undefined) =>
  mark?.status === "justified" && /^N[ÃA]O\s+RODOU/i.test(mark.reason.trim());

/** O selo mostrado para um veículo. Sem marca: cobra de quem rodou, só informa de quem não rodou. */
export function checklistBadge(mark: ChecklistMark | undefined, moved: boolean): ChecklistBadge {
  if (!mark) return moved ? { tone: "missing", emoji: "❌", text: "Rodou sem checklist" } : { tone: "idle", emoji: "➖", text: "Sem checklist" };
  if (moved && deniesRunning(mark)) return { tone: "missing", emoji: "❌", text: DENIED_TEXT };
  if (mark.status === "justified") {
    const reason = mark.reason.charAt(0).toUpperCase() + mark.reason.slice(1).toLocaleLowerCase("pt-BR");
    return { tone: "justified", emoji: "🔵", text: `Sem checklist · ${reason}` };
  }
  const time = clock.format(mark.at);
  if (mark.status === "blocking") return { tone: "blocking", emoji: "⛔", text: `NC impeditiva · ${time}` };
  if (mark.status === "nc") return { tone: "nc", emoji: "⚠️", text: `Checklist com ${mark.nc} NC · ${time}` };
  return { tone: "ok", emoji: "✅", text: `Checklist feito · ${time}` };
}

export interface DayChecklist {
  look: "done" | "late" | "problem" | "blocking" | "justified" | "missing" | "none";
  text: string;
  /** Checklist que o botão abre; null quando não há o que abrir. */
  id: string | null;
}

/** O dia (AAAA-MM-DD) no horário local. */
export const localDay = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "America/Fortaleza" });
const sentence = (value: string) => value.charAt(0).toUpperCase() + value.slice(1).toLocaleLowerCase("pt-BR");

/** O checklist de um dia que já passou: se foi feito, se foi no próprio dia, e o que abrir. */
export function checklistOfDay(day: string, mark: ChecklistMark | undefined, moved: boolean): DayChecklist {
  if (!mark) return moved ? { look: "missing", text: "Rodou sem checklist", id: null } : { look: "none", text: "Sem checklist neste dia", id: null };
  if (moved && deniesRunning(mark)) return { look: "missing", text: DENIED_TEXT, id: null };
  if (mark.status === "justified") return { look: "justified", text: `Sem checklist. Justificativa: ${sentence(mark.reason)}`, id: null };
  const sentOn = localDay.format(mark.firstAt);
  const late = sentOn > day;
  const when = late ? `Checklist enviado só em ${sentOn.slice(8, 10)}/${sentOn.slice(5, 7)} às ${clock.format(mark.firstAt)}` : `Checklist feito às ${clock.format(mark.firstAt)}`;
  const found = mark.status === "blocking" ? ", com item impeditivo" : mark.status === "nc" ? `, com ${mark.nc} ${mark.nc === 1 ? "não conformidade" : "não conformidades"}` : "";
  return {
    look: mark.status === "blocking" ? "blocking" : mark.status === "nc" ? "problem" : late ? "late" : "done",
    text: `${when}${found}${mark.count > 1 ? ` (${mark.count} enviados, abre o último)` : ""}`,
    id: mark.id
  };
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
