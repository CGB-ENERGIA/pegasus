/**
 * Quanto tempo um carro nosso leva entre dois pontos, pela distância em linha reta. Medido em 6.396 viagens entre
 * paradas de 8 dias úteis de dezembro de 2026, só o tempo rodando: [km em linha reta, minutos típicos, um quarto fez em
 * menos que isto, um quarto levou mais que isto]. A curva da estrada já está na medida.
 */
const MEASURED: ReadonlyArray<readonly [km: number, typical: number, low: number, high: number]> = [
  [0, 0, 0, 0], [0.7, 3, 2, 4], [1.5, 5, 4, 7], [2.4, 8, 6, 10], [3.8, 11, 8, 13], [6.1, 15, 11, 19], [9.6, 20, 16, 25],
  [16.4, 29, 24, 36], [23.9, 41, 34, 50], [34.8, 52, 45, 65], [52, 82, 70, 96], [86.2, 118, 104, 147], [122, 167, 142, 210]
];

export interface TripTime {
  typical: number;
  low: number;
  high: number;
}

function minutesAt(km: number, column: 1 | 2 | 3): number {
  const last = MEASURED[MEASURED.length - 1];
  if (km >= last[0]) return (last[column] * km) / last[0];
  const index = MEASURED.findIndex((row) => row[0] > km);
  const [from, to] = [MEASURED[index - 1], MEASURED[index]];
  return from[column] + ((to[column] - from[column]) * (km - from[0])) / (to[0] - from[0]);
}

/** Minutos para fazer os trechos (metros em linha reta), um depois do outro; null sem trecho. */
export function tripTime(meters: readonly number[]): TripTime | null {
  if (!meters.length) return null;
  const sum = (column: 1 | 2 | 3) => meters.reduce((total, value) => total + minutesAt(value / 1000, column), 0);
  return { typical: sum(1), low: sum(2), high: sum(3) };
}

/** Acima de 20 min, de 5 em 5: é estimativa. */
export function durationText(minutes: number): string {
  const rounded = minutes < 20 ? Math.max(1, Math.round(minutes)) : Math.round(minutes / 5) * 5;
  return rounded < 60 ? `${rounded} min` : `${Math.floor(rounded / 60)}h${String(rounded % 60).padStart(2, "0")}`;
}
