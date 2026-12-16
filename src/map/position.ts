/** Posição GPS válida: número finito e diferente de 0,0 (veículo da frota sem sinal fica em 0,0). */
export function hasPosition(point: { latitude: number; longitude: number }): boolean {
  return (
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    !(point.latitude === 0 && point.longitude === 0)
  );
}
