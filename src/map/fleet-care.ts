/**
 * Documentos e preventiva de um carro, com as mesmas regras do CGB Frota (documentTypes.ts e preventiva/calculo.ts):
 * se a regra mudar lá, muda aqui, senão os dois sistemas dizem coisas diferentes do mesmo carro.
 */
export interface DocumentFile {
  id: string;
  name: string;
  size: number;
  /** Como o navegador mostra; null = só dá para baixar. */
  view: "pdf" | "image" | null;
}

export interface CareSource {
  documents: Array<{ type: string; title: string; due: string | null; created: string; file?: DocumentFile }>;
  /** Última preventiva registrada. */
  preventive: { day: string; km: number; next: number } | null;
  schedule: { type: string; day: string | null; base: string; reason: string | null } | null;
  /** Km do último checklist. */
  km: { value: number; day: string | null } | null;
}

export type DocumentState = "expired" | "soon" | "valid" | "noDue";
export type PreventiveState = "scheduled" | "alert" | "overdue" | "near" | "ok" | "noKm" | "unknown";

export interface VehicleCare {
  /** Só os que valem hoje, do que vence primeiro ao que não vence. */
  documents: Array<{ label: string; title: string; due: string | null; state: DocumentState; file?: DocumentFile }>;
  /** Essenciais (CRLV, seguro e IPVA) sem documento enviado. */
  missing: string[];
  preventive: {
    state: PreventiveState;
    lastDay: string | null;
    lastKm: number | null;
    next: number | null;
    current: number | null;
    currentDay: string | null;
    /** Negativo = passou do ponto. */
    remaining: number | null;
    scheduledFor: string | null;
    base: string | null;
    reason: string | null;
    /** O registro parece só para preencher a planilha, ou tem km impossível: a conta dele não quer dizer nada. */
    placeholder: boolean;
  };
}

const TYPES: Record<string, { label: string; renews: boolean }> = {
  CRLV: { label: "CRLV", renews: true },
  SEGURO: { label: "Seguro", renews: true },
  IPVA: { label: "IPVA", renews: true },
  CONTRATO: { label: "Contrato", renews: false },
  NOTA_FISCAL: { label: "Nota fiscal", renews: false },
  LAUDO: { label: "Laudo", renews: true },
  CERTIFICADO: { label: "Certificado", renews: true },
  MANUTENCAO: { label: "Manutenção", renews: false },
  OUTROS: { label: "Outros", renews: false }
};
const typeOf = (id: string) => TYPES[id] ?? TYPES.OUTROS;
const shownName = (label: string, title: string) => (label === TYPES.OUTROS.label && title ? title : label);
/** "Outros" não diz nada: nesse tipo, o nome é o título que deram a ele. */
export const documentName = (type: string, title: string) => shownName(typeOf(type).label, title.trim());
const ESSENTIAL = ["CRLV", "SEGURO", "IPVA"];
const SOON_DAYS = 30;
const NEAR_KM = 500;
/** Os registros de carga inicial do CGB Frota trazem km 0, 111… e a próxima logo em seguida. */
const PLACEHOLDER_KM = 1_000;
/** Ninguém roda isto por dia, dia após dia, desde a última preventiva: um dos dois km foi digitado errado. */
const MAX_KM_DAY = 600;
const FEW_KM = 3_000;

const daysUntil = (due: string, today: string) => Math.round((Date.parse(`${due}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);

function stateOf(due: string | null, today: string): DocumentState {
  if (!due) return "noDue";
  const days = daysUntil(due, today);
  return days < 0 ? "expired" : days <= SOON_DAYS ? "soon" : "valid";
}

export function dueText(due: string, today: string): string {
  const days = daysUntil(due, today);
  if (days === 0) return "vence hoje";
  if (days === 1) return "vence amanhã";
  if (days > 1) return `vence em ${days} dias`;
  return days === -1 ? "venceu ontem" : `vencido há ${-days} dias`;
}

export function careOf({ documents, preventive, schedule, km }: CareSource, today: string): VehicleCare {
  const newest = new Map<string, CareSource["documents"][number]>();
  for (const item of documents) {
    if (!item.due || !typeOf(item.type).renews) continue;
    const other = newest.get(item.type);
    if (!other || item.due > other.due! || (item.due === other.due && item.created > other.created)) newest.set(item.type, item);
  }
  const seen = new Set<string>();
  const current = [...documents].sort((a, b) => b.created.localeCompare(a.created)).filter((item) => {
    if (item.due) return !typeOf(item.type).renews || newest.get(item.type) === item;
    // Sem validade não há o que vencer: um por tipo basta, e nenhum quando já há um com validade.
    if (newest.has(item.type) || seen.has(item.type)) return false;
    seen.add(item.type);
    return true;
  });
  const remaining = preventive && km ? preventive.next - km.value : null;
  const ran = preventive && km?.day ? km.value - preventive.km : 0;
  const impossible = ran > FEW_KM && ran / Math.max(1, daysUntil(km!.day!, preventive!.day)) > MAX_KM_DAY;
  const byKm: PreventiveState = !preventive ? "unknown" : remaining === null ? "noKm" : remaining < 0 ? "overdue" : remaining <= NEAR_KM ? "near" : "ok";
  return {
    documents: current
      .map((item) => ({ label: typeOf(item.type).label, title: item.title.trim(), due: item.due, state: stateOf(item.due, today), ...(item.file && { file: item.file }) }))
      .sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.label.localeCompare(b.label)),
    missing: ESSENTIAL.filter((type) => !documents.some((item) => item.type === type)).map((type) => typeOf(type).label),
    preventive: {
      state: schedule ? (schedule.type === "AGENDADO" ? "scheduled" : "alert") : byKm,
      lastDay: preventive?.day ?? null,
      lastKm: preventive?.km ?? null,
      next: preventive?.next ?? null,
      current: km?.value ?? null,
      currentDay: km?.day ?? null,
      remaining,
      scheduledFor: schedule?.day ?? null,
      base: schedule?.base ?? null,
      reason: schedule?.reason ?? null,
      placeholder: Boolean(preventive && preventive.next < PLACEHOLDER_KM) || impossible
    }
  };
}

export const labelOf = ({ label, title }: { label: string; title: string }) => shownName(label, title);

/** O que o botão dos documentos diz sem precisar abrir: quantos são e o que pede atenção. */
export function documentsSummary({ documents }: Pick<VehicleCare, "documents">, today: string): { tone: "bad" | "warn" | "ok" | "none"; text: string } {
  if (!documents.length) return { tone: "none", text: "Nenhum documento enviado" };
  const expired = documents.filter((item) => item.state === "expired");
  const soon = documents.filter((item) => item.state === "soon");
  const total = `${documents.length} ${documents.length === 1 ? "documento" : "documentos"}`;
  const parts = [
    expired.length ? `${expired.length} ${expired.length === 1 ? "vencido" : "vencidos"}` : "",
    soon.length === 1 ? `1 ${dueText(soon[0].due!, today)}` : soon.length ? `${soon.length} vencem em até ${SOON_DAYS} dias` : ""
  ].filter(Boolean);
  if (parts.length) return { tone: expired.length ? "bad" : "warn", text: `${total}, ${parts.join(" e ")}` };
  return { tone: "ok", text: `${total}, ${documents.length === 1 ? "em dia" : "todos em dia"}` };
}

/** O texto do CGB Frota costuma vir todo em maiúsculas. */
export const sentence = (text: string) => (text === text.toLocaleUpperCase("pt-BR") ? text.charAt(0) + text.slice(1).toLocaleLowerCase("pt-BR") : text);
const km = (value: number) => `${Math.abs(value).toLocaleString("pt-BR")} km`;
const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

export interface CareNotice {
  tone: "bad" | "warn" | "info";
  text: string;
}
/** No cartão, só o que vence nesta semana; o resto fica na janela do resumo. */
const CARD_DAYS = 7;

/** O que o cartão do carro avisa. Nada a fazer, nada na tela. */
export function careNotices(care: VehicleCare, today: string): CareNotice[] {
  const notices: CareNotice[] = care.documents
    .filter((item) => item.due !== null && daysUntil(item.due, today) <= CARD_DAYS)
    .map((item) => ({ tone: item.state === "expired" ? "bad" : "warn", text: `${labelOf(item)} ${dueText(item.due!, today)}` }));
  const { state, remaining, scheduledFor, placeholder } = care.preventive;
  if (state === "scheduled" && scheduledFor) notices.push({ tone: scheduledFor < today ? "warn" : "info", text: `Preventiva ${scheduledFor < today ? "era" : "agendada"} para ${shortDay(scheduledFor)}` });
  if (state === "alert") notices.push({ tone: "warn", text: "Preventiva em alerta" });
  if (state === "overdue" && !placeholder) notices.push({ tone: "bad", text: `Preventiva passou ${km(remaining!)}` });
  if (state === "near" && !placeholder) notices.push({ tone: "warn", text: `Preventiva em ${km(remaining!)}` });
  return notices;
}

/** A preventiva em uma linha, para a janela do resumo. */
export function preventiveText({ preventive }: VehicleCare): { title: string; detail: string } {
  const { state, remaining, next, current, currentDay, lastDay, scheduledFor, base, reason, placeholder } = preventive;
  const last = lastDay ? `última em ${shortDay(lastDay)}/${lastDay.slice(0, 4)}` : null;
  const now = current !== null ? `está com ${km(current)}${currentDay ? ` no checklist de ${shortDay(currentDay)}` : ""}` : null;
  const plan = next !== null && !placeholder ? `próxima aos ${km(next)}` : placeholder ? "km provisório ou digitado errado no CGB Frota: conferir" : null;
  const detail = [reason && sentence(reason), base && state === "scheduled" ? `base ${base}` : null, plan, now, last].filter(Boolean).join(" · ");
  const titles: Record<PreventiveState, string> = {
    scheduled: scheduledFor ? `Agendada para ${shortDay(scheduledFor)}` : "Agendada",
    alert: "Em alerta",
    overdue: placeholder ? "Sem km confiável" : `Vencida, passou ${km(remaining ?? 0)}`,
    near: placeholder ? "Sem km confiável" : `Faltam ${km(remaining ?? 0)}`,
    ok: `Em dia, faltam ${km(remaining ?? 0)}`,
    noKm: "Sem km de checklist",
    unknown: "Sem preventiva registrada"
  };
  return { title: titles[state], detail };
}
