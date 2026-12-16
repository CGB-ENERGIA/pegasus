/** Status marcados no painel "Filtros". Todos marcados = sem filtro; nenhum marcado = lista vazia. */
export const STATUS_OPTIONS = [
  { id: "moving", label: "Em movimento" },
  { id: "stopped", label: "Parado" },
  { id: "service", label: "Em atendimento" },
  { id: "offline", label: "Sem comunicação" }
] as const;

export type StatusId = (typeof STATUS_OPTIONS)[number]["id"];
export const ALL_STATUS_IDS: readonly StatusId[] = STATUS_OPTIONS.map((option) => option.id);

export function filterByStatus<T extends { status: string }>(vehicles: T[], selected: readonly string[]): T[] {
  return vehicles.filter((vehicle) => selected.includes(vehicle.status));
}

export function isAllStatusSelected(selected: readonly string[]): boolean {
  return ALL_STATUS_IDS.every((id) => selected.includes(id));
}
