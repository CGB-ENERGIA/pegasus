import { writtenProblem } from "../src/map/checklist-repairs";
import { plateKey, type ChecklistDay, type ChecklistDetail, type ChecklistMark } from "../src/map/checklist";

/**
 * Checklists da frota (CGB Frota), lidos do Supabase por duas funções só de leitura
 * (`pegasus_checklists_dia` e `pegasus_checklist_detalhe`). O token fica só no servidor e nunca
 * entra em resposta, mensagem de erro ou log.
 */
interface Settings {
  url?: string;
  key?: string;
  token?: string;
}

const settingsFromEnv = (): Settings => ({
  url: process.env.CHECKLIST_SUPABASE_URL?.trim(),
  key: process.env.CHECKLIST_SUPABASE_KEY?.trim(),
  token: process.env.CHECKLIST_TOKEN?.trim()
});

const CACHE_MS = 60_000;
/** Dia que passou há mais de dois dias quase não muda: checklist atrasado aparece em até 10 minutos. */
const OLD_CACHE_MS = 10 * 60_000;
const OLD_AFTER_MS = 3 * 86_400_000;
const TIMEOUT_MS = 15_000;

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" ? (value as Record<string, unknown>) : null;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown) => (typeof value === "string" ? value : "");
const number = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);

export function summarizeChecklistDay(payload: unknown): Record<string, ChecklistMark> {
  const root = record(payload);
  const plates: Record<string, ChecklistMark> = {};
  if (!root) return plates;

  for (const raw of list(root.checklists)) {
    const row = record(raw);
    const plate = plateKey(text(row?.placa));
    if (!row || !plate) continue;
    const at = Date.parse(text(row.created_at)) || 0;
    const previous = plates[plate];
    const done = previous && previous.status !== "justified" ? previous : null;
    const nc = number(row.nc_count);
    if (done && done.at > at) {
      plates[plate] = { ...done, firstAt: Math.min(done.firstAt, at), count: done.count + 1, earlier: [...(done.earlier ?? []), { id: text(row.id), at, nc }] };
      continue;
    }
    const blocking = number(row.nc_imperativos);
    plates[plate] = {
      status: blocking > 0 ? "blocking" : nc > 0 ? "nc" : "ok",
      id: text(row.id),
      at,
      firstAt: done ? Math.min(done.firstAt, at) : at,
      operator: text(row.nome_operador),
      nc,
      blocking,
      count: (done?.count ?? 0) + 1,
      ...(done && { earlier: [...(done.earlier ?? []), { id: done.id, at: done.at, nc: done.nc }] })
    };
  }

  for (const raw of list(root.justificativas)) {
    const row = record(raw);
    const plate = plateKey(text(row?.placa));
    if (!row || !plate || plates[plate]) continue;
    plates[plate] = { status: "justified", reason: text(row.motivo) || "Justificado" };
  }
  for (const raw of list(root.ferias)) {
    const plate = plateKey(text(raw));
    if (plate && !plates[plate]) plates[plate] = { status: "justified", reason: "FÉRIAS" };
  }
  return plates;
}

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export function createChecklistSource(
  settings: () => Settings = settingsFromEnv,
  fetcher: Fetcher = (url, init) => fetch(url, init),
  now: () => number = Date.now
) {
  const days = new Map<string, { at: number; value: ChecklistDay }>();
  /** Checklist enviado não muda: o texto dele é lido uma vez só. */
  const problems = new Map<string, string | null>();

  async function call(fn: string, args: Record<string, string>): Promise<unknown> {
    const { url, key, token } = settings();
    if (!url || !key || !token) throw new Error("O sistema de checklist não está configurado.");
    let response: Response;
    try {
      response = await fetcher(`${url.replace(/\/+$/, "")}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: { apikey: key, "Content-Type": "application/json" },
        body: JSON.stringify({ p_token: token, ...args }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
    } catch {
      throw new Error("Não foi possível falar com o sistema de checklist.");
    }
    if (!response.ok) throw new Error(`O sistema de checklist respondeu HTTP ${response.status}.`);
    return response.json();
  }

  async function detail(id: string): Promise<ChecklistDetail | null> {
    const row = record(await call("pegasus_checklist_detalhe", { p_id: id }));
    return row && row.id ? (row as unknown as ChecklistDetail) : null;
  }

  return {
    configured() {
      const { url, key, token } = settings();
      return Boolean(url && key && token);
    },
    async day(day: string): Promise<ChecklistDay> {
      const { url, key, token } = settings();
      if (!url || !key || !token) return { configured: false, day, plates: {} };
      const cached = days.get(day);
      const keep = now() - Date.parse(`${day}T00:00:00-03:00`) > OLD_AFTER_MS ? OLD_CACHE_MS : CACHE_MS;
      if (cached && now() - cached.at < keep) return cached.value;
      const value = { configured: true, day, plates: summarizeChecklistDay(await call("pegasus_checklists_dia", { p_dia: day })) };
      if (days.size > 60) days.clear();
      days.set(day, { at: now(), value });
      return value;
    },
    detail,
    /** O defeito que o motorista escreveu no checklist, mesmo com tudo marcado conforme. */
    async problem(id: string): Promise<string | null> {
      const known = problems.get(id);
      if (known !== undefined) return known;
      const found = await detail(id);
      const value = writtenProblem(found?.problemas, found?.descricao_problema);
      if (problems.size > 2_000) problems.clear();
      problems.set(id, value);
      return value;
    }
  };
}

export const checklistSource = createChecklistSource();
