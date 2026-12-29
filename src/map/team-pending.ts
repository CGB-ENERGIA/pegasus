import type { ControlRow, Field, FieldValues } from "../../server/team-overrides";

/** Pendências do cadastro que fazem um carro sumir de um filtro ou ficar sem programação. */
export const PENDING = [
  { id: "gerencia", label: "Sem gerência", hint: "Somem quando se filtra por gerência" },
  { id: "programada", label: "Programada sem carro", hint: "O SGPO programa a equipe, e nenhum carro tem o prefixo dela" },
  { id: "repetido", label: "Prefixo em dois carros", hint: "A programação não sabe qual dos dois seguir" },
  { id: "incompleto", label: "Cadastro incompleto", hint: "Falta algum campo que define o grupo ou a equipe" }
] as const;
export type PendingId = (typeof PENDING)[number]["id"];

/** A gerência tem lista própria; o responsável não muda nada na tela. */
const NEEDED: Array<[Field, string]> = [
  ["prefixo", "prefixo"], ["supervisor", "supervisor"], ["coordenador", "coordenador"], ["base", "base"], ["processo", "processo"], ["setor", "setor"], ["tipo", "tipo de veículo"]
];
export const missingFields = (values: FieldValues) => NEEDED.filter(([field]) => !values[field].trim()).map(([, label]) => label);

const prefixKey = (value: string) => value.trim().toUpperCase();
/** Prefixo de equipe tem número (MA-STI-O007M); LEVANTADOR e RESERVA são cargos, e se repetem. */
const isTeam = (prefix: string) => /^MA-.*\d/.test(prefix);

export function pendingRows(rows: readonly ControlRow[]): Record<Exclude<PendingId, "programada">, ControlRow[]> {
  const byPrefix = new Map<string, number>();
  for (const row of rows) byPrefix.set(prefixKey(row.values.prefixo), (byPrefix.get(prefixKey(row.values.prefixo)) ?? 0) + 1);
  return {
    gerencia: rows.filter((row) => !row.values.gerencia.trim()),
    incompleto: rows.filter((row) => missingFields(row.values).length > 0),
    repetido: rows.filter((row) => isTeam(prefixKey(row.values.prefixo)) && byPrefix.get(prefixKey(row.values.prefixo))! > 1)
  };
}

/** Os carros sem gerência, juntos por coordenador: a gerência é a mesma para todos os dele. */
export function gerenciaGroups(rows: readonly ControlRow[]): Array<{ coordenador: string; plates: string[] }> {
  const groups = new Map<string, string[]>();
  for (const row of rows) {
    if (row.values.gerencia.trim()) continue;
    const name = row.values.coordenador.trim();
    groups.set(name, [...(groups.get(name) ?? []), row.plate]);
  }
  return [...groups].map(([coordenador, plates]) => ({ coordenador, plates })).sort((a, b) => b.plates.length - a.plates.length || a.coordenador.localeCompare(b.coordenador));
}

export interface ControlChoices {
  processo: string;
  base: string;
  onlyEdited: boolean;
  pending: PendingId | null;
}
export const CONTROL_CHOICES_KEY = "pegasus.teamControl";

export function readControlChoices(storage: Pick<Storage, "getItem"> | undefined): ControlChoices {
  let saved: Record<string, unknown> = {};
  try {
    saved = (JSON.parse(storage?.getItem(CONTROL_CHOICES_KEY) ?? "{}") ?? {}) as Record<string, unknown>;
  } catch {
    // Sem armazenamento ou valor estragado: vale o padrão.
  }
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return {
    processo: text(saved.processo),
    base: text(saved.base),
    onlyEdited: saved.onlyEdited === true,
    pending: PENDING.find((item) => item.id === saved.pending)?.id ?? null
  };
}
