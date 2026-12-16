/** Estado do modo ao vivo e da seleção de veículo. Funções puras, sem React. */

/** O ao vivo fica disponível quando a fonte é a Open API ou quando o servidor diz que ela está configurada. */
export function liveAvailableFrom(dashboard: { source: string; liveAvailable?: boolean }): boolean {
  return dashboard.source === "trackceo" || dashboard.liveAvailable === true;
}

/**
 * Veículo selecionado depois de carregar ou atualizar. Mantém o atual enquanto ele existir.
 * Ao vivo nunca escolhe sozinho; histórico escolhe o primeiro só até 40 veículos.
 */
export function nextSelection(
  current: string | null,
  vehicles: Array<{ id: string }>,
  source: string
): string | null {
  if (current && vehicles.some((vehicle) => vehicle.id === current)) return current;
  if (source === "trackceo") return null;
  if (source === "import" && vehicles.length > 40) return null;
  return vehicles[0]?.id ?? null;
}

/** Título do veículo: prefixo da equipe e placa (MA-PDS-M001M · UHY0D09); sem equipe, o nome. */
export function vehicleTitle(vehicle: { name: string; plate: string; team?: { prefix?: string } }): string {
  const prefix = vehicle.team?.prefix?.trim();
  return prefix ? `${prefix} · ${vehicle.plate}` : vehicle.name;
}
