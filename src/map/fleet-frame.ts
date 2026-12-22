type Point = readonly [number, number];
type Frame = [[number, number], [number, number]];

/** Com menos que isto, todo veículo conta: é um filtro, e a pessoa quer ver todos. */
const MIN_FLEET = 20;
/** Fatia de cada ponta que não decide o tamanho do quadro. */
const TAIL = 0.03;
/** Folga além do miolo, em relação ao tamanho dele, para não cortar a borda da operação. */
const SLACK = 0.35;

function core(values: number[]): [number, number] {
  const sorted = [...values].sort((a, b) => a - b);
  const cut = Math.floor(sorted.length * TAIL);
  const low = sorted[cut];
  const high = sorted[sorted.length - 1 - cut];
  const slack = Math.max((high - low) * SLACK, 0.1);
  return [low - slack, high + slack];
}

/** Quadro [sudoeste, nordeste] da operação. Poucos veículos muito distantes ficam de fora. */
export function fleetFrame(points: readonly Point[]): Frame | null {
  if (!points.length) return null;
  let kept = points;
  if (points.length >= MIN_FLEET) {
    const [west, east] = core(points.map(([longitude]) => longitude));
    const [south, north] = core(points.map(([, latitude]) => latitude));
    kept = points.filter(([x, y]) => x >= west && x <= east && y >= south && y <= north);
  }
  const xs = kept.map(([x]) => x);
  const ys = kept.map(([, y]) => y);
  return [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]];
}
