/**
 * Encaixa o percurso do GPS nas ruas. Os sinais ficam a centenas de metros um do outro; ligados em linha reta, o carro
 * atravessaria as casas. Tudo é calculado aqui no navegador: nenhuma rota sai para serviço de fora.
 */

export interface TimedPlace {
  longitude: number;
  latitude: number;
  timestamp: number;
  /** Entre o ponto anterior e este não houve sinal. */
  gapBefore?: boolean;
}

interface Node {
  x: number;
  y: number;
  links: Array<{ to: number; meters: number }>;
}
interface Edge {
  a: number;
  b: number;
}
export interface RoadGraph {
  origin: { latitude: number; longitude: number };
  nodes: Node[];
  edges: Edge[];
  cells: Map<string, number[]>;
}
interface Candidate {
  edge: number;
  /** Metros até cada ponta da rua. */
  toA: number;
  toB: number;
  x: number;
  y: number;
  off: number;
}

const DEGREE_M = 111_195;
const CELL = 80;
/** Pontos a menos que isto são a mesma esquina, mesmo em blocos de mapa vizinhos. */
const JOIN = 2.5;
/** Até onde o GPS pode errar o lado da rua. */
const REACH = 45;
const CHOICES = 5;
/** Vizinhos mais próximos que isto são o carro parado ou manobrando. */
const SPACING = 25;
const MAX_LEG = 25_000;

const project = (origin: RoadGraph["origin"], longitude: number, latitude: number) => ({
  x: (longitude - origin.longitude) * DEGREE_M * Math.cos((origin.latitude * Math.PI) / 180),
  y: (latitude - origin.latitude) * DEGREE_M
});
const unproject = (origin: RoadGraph["origin"], x: number, y: number) => ({
  longitude: origin.longitude + x / (DEGREE_M * Math.cos((origin.latitude * Math.PI) / 180)),
  latitude: origin.latitude + y / DEGREE_M
});

function nearestOn(ax: number, ay: number, bx: number, by: number, x: number, y: number) {
  const [dx, dy] = [bx - ax, by - ay];
  const size = dx * dx + dy * dy;
  const part = size ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / size)) : 0;
  const [px, py] = [ax + dx * part, ay + dy * part];
  return { part, x: px, y: py, off: Math.hypot(x - px, y - py) };
}

function cellsAlong(ax: number, ay: number, bx: number, by: number, margin: number) {
  const keys: string[] = [];
  const [x0, x1] = [Math.floor((Math.min(ax, bx) - margin) / CELL), Math.floor((Math.max(ax, bx) + margin) / CELL)];
  const [y0, y1] = [Math.floor((Math.min(ay, by) - margin) / CELL), Math.floor((Math.max(ay, by) + margin) / CELL)];
  const long = Math.hypot(bx - ax, by - ay) > 4 * CELL;
  for (let cx = x0; cx <= x1; cx += 1)
    for (let cy = y0; cy <= y1; cy += 1) {
      // Rua comprida na diagonal: só as células por onde ela passa.
      if (long && nearestOn(ax, ay, bx, by, (cx + 0.5) * CELL, (cy + 0.5) * CELL).off > CELL * 0.75 + margin) continue;
      keys.push(`${cx}:${cy}`);
    }
  return keys;
}

const push = (cells: Map<string, number[]>, key: string, value: number) => {
  const list = cells.get(key);
  if (list) list.push(value);
  else cells.set(key, [value]);
};

export function buildRoadGraph(lines: ReadonlyArray<ReadonlyArray<readonly [number, number]>>, origin: RoadGraph["origin"]): RoadGraph {
  const segments: Array<{ ax: number; ay: number; bx: number; by: number; cuts: Array<{ part: number; x: number; y: number }> }> = [];
  const ends: Array<{ x: number; y: number }> = [];
  for (const line of lines) {
    const points = line.map(([longitude, latitude]) => project(origin, longitude, latitude));
    if (points.length < 2) continue;
    ends.push(points[0], points[points.length - 1]);
    for (let index = 1; index < points.length; index += 1) {
      const [a, b] = [points[index - 1], points[index]];
      if (Math.hypot(b.x - a.x, b.y - a.y) > 0.05) segments.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, cuts: [] });
    }
  }

  // Rua que termina no meio de outra: parte a outra ali, para as duas se ligarem.
  const segmentCells = new Map<string, number[]>();
  segments.forEach((item, index) => {
    for (const key of cellsAlong(item.ax, item.ay, item.bx, item.by, JOIN)) push(segmentCells, key, index);
  });
  for (const end of ends)
    for (const index of segmentCells.get(`${Math.floor(end.x / CELL)}:${Math.floor(end.y / CELL)}`) ?? []) {
      const item = segments[index];
      const hit = nearestOn(item.ax, item.ay, item.bx, item.by, end.x, end.y);
      if (hit.off <= JOIN && hit.part > 0 && hit.part < 1) item.cuts.push(hit);
    }

  const nodes: Node[] = [];
  const nodeCells = new Map<string, number[]>();
  const nodeAt = (x: number, y: number) => {
    const [cx, cy] = [Math.floor(x / JOIN), Math.floor(y / JOIN)];
    for (let dx = -1; dx <= 1; dx += 1)
      for (let dy = -1; dy <= 1; dy += 1)
        for (const id of nodeCells.get(`${cx + dx}:${cy + dy}`) ?? []) if (Math.hypot(nodes[id].x - x, nodes[id].y - y) <= JOIN) return id;
    nodes.push({ x, y, links: [] });
    push(nodeCells, `${cx}:${cy}`, nodes.length - 1);
    return nodes.length - 1;
  };

  const edges: Edge[] = [];
  const cells = new Map<string, number[]>();
  const known = new Set<string>();
  for (const { ax, ay, bx, by, cuts } of segments) {
    const stops = [{ x: ax, y: ay }, ...cuts.sort((a, b) => a.part - b.part), { x: bx, y: by }].map(({ x, y }) => nodeAt(x, y));
    for (let index = 1; index < stops.length; index += 1) {
      const [a, b] = [stops[index - 1], stops[index]];
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (a === b || known.has(key)) continue;
      known.add(key);
      const meters = Math.hypot(nodes[b].x - nodes[a].x, nodes[b].y - nodes[a].y);
      nodes[a].links.push({ to: b, meters });
      nodes[b].links.push({ to: a, meters });
      for (const cell of cellsAlong(nodes[a].x, nodes[a].y, nodes[b].x, nodes[b].y, REACH)) push(cells, cell, edges.length);
      edges.push({ a, b });
    }
  }
  return { origin, nodes, edges, cells };
}

function candidates({ nodes, edges, cells }: RoadGraph, x: number, y: number): Candidate[] {
  return (cells.get(`${Math.floor(x / CELL)}:${Math.floor(y / CELL)}`) ?? [])
    .map((edge) => {
      const [a, b] = [nodes[edges[edge].a], nodes[edges[edge].b]];
      const hit = nearestOn(a.x, a.y, b.x, b.y, x, y);
      const meters = Math.hypot(b.x - a.x, b.y - a.y);
      return { edge, toA: meters * hit.part, toB: meters * (1 - hit.part), x: hit.x, y: hit.y, off: hit.off };
    })
    .filter(({ off }) => off <= REACH)
    .sort((a, b) => a.off - b.off)
    .slice(0, CHOICES);
}

/** Distâncias pelas ruas a partir de um ponto, até `limit` metros. */
function spread({ nodes, edges }: RoadGraph, from: Candidate, limit: number) {
  const best = new Map<number, number>();
  const came = new Map<number, number>();
  // Fila de prioridade (heap binário).
  const heap: Array<[number, number]> = [];
  const add = (meters: number, node: number, previous: number) => {
    if (meters > limit || meters >= (best.get(node) ?? Infinity)) return;
    best.set(node, meters);
    came.set(node, previous);
    let index = heap.push([meters, node]) - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (heap[parent][0] <= heap[index][0]) break;
      [heap[parent], heap[index]] = [heap[index], heap[parent]];
      index = parent;
    }
  };
  add(from.toA, edges[from.edge].a, -1);
  add(from.toB, edges[from.edge].b, -1);
  while (heap.length) {
    const [meters, node] = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let index = 0; ; ) {
        const [left, right] = [2 * index + 1, 2 * index + 2];
        let least = index;
        if (left < heap.length && heap[left][0] < heap[least][0]) least = left;
        if (right < heap.length && heap[right][0] < heap[least][0]) least = right;
        if (least === index) break;
        [heap[least], heap[index]] = [heap[index], heap[least]];
        index = least;
      }
    }
    if (meters > (best.get(node) ?? Infinity)) continue;
    for (const link of nodes[node].links) add(meters + link.meters, link.to, node);
  }
  return { best, came };
}

interface Option {
  spot: Candidate | null;
  cost: number;
  previous: number;
  /** Esquinas entre o ponto anterior e este. */
  via: number[];
}

/** Quantos metros de desvio pelas ruas custam o mesmo que um metro longe da rua. */
const DETOUR = 0.25;
/** Ficar fora das ruas é permitido, mas só quando não há rua que sirva; quanto mais longo o trecho, mais caro. */
const OFF_ROAD = 60;

/** O percurso pelas ruas, com o horário repartido pela distância. */
export function matchRoute(route: readonly TimedPlace[], graph: RoadGraph): TimedPlace[] {
  const points = route.map((point) => ({ ...point, ...project(graph.origin, point.longitude, point.latitude) }));
  if (points.length < 2) return [...route];

  // Carro parado soma dezenas de sinais no mesmo lugar: fica o primeiro e o último.
  const kept = points.filter((point, index) => {
    const [before, after] = [points[index - 1], points[index + 1]];
    if (!before || !after || point.gapBefore || after.gapBefore) return true;
    return Math.hypot(point.x - before.x, point.y - before.y) >= SPACING || Math.hypot(point.x - after.x, point.y - after.y) >= SPACING;
  });

  const layers: Option[][] = [];
  kept.forEach((point, index) => {
    const free: Option = { spot: null, cost: OFF_ROAD, previous: 0, via: [] };
    const options: Option[] = [...candidates(graph, point.x, point.y).map((spot) => ({ spot, cost: spot.off, previous: 0, via: [] })), free];
    const before = layers[index - 1];
    if (before) {
      const last = kept[index - 1];
      const straight = Math.hypot(point.x - last.x, point.y - last.y);
      const limit = straight * 2 + 250;
      const reachable = before.map(({ spot }) => (spot && !point.gapBefore && straight <= MAX_LEG ? spread(graph, spot, limit) : null));
      for (const option of options) {
        const own = option.cost;
        option.cost = Infinity;
        before.forEach((from, position) => {
          let [cost, via]: [number, number[]] = [from.cost + own + (point.gapBefore ? 0 : OFF_ROAD + straight * DETOUR), []];
          const road = reachable[position];
          if (from.spot && option.spot && road) {
            const { edge, toA, toB } = option.spot;
            const { a, b } = graph.edges[edge];
            let [meters, node] = [Infinity, -1];
            if (from.spot.edge === edge) meters = Math.abs(from.spot.toA - toA);
            for (const [corner, rest] of [[a, toA], [b, toB]] as const) {
              const total = (road.best.get(corner) ?? Infinity) + rest;
              if (total < meters) [meters, node] = [total, corner];
            }
            if (meters <= limit) {
              const byRoad = from.cost + own + Math.abs(meters - straight) * DETOUR;
              if (byRoad < cost) {
                cost = byRoad;
                via = [];
                for (let corner = node; corner >= 0; corner = road.came.get(corner) ?? -1) via.unshift(corner);
              }
            }
          }
          if (cost < option.cost) Object.assign(option, { cost, previous: position, via });
        });
      }
    }
    layers.push(options);
  });

  // Volta do fim ao começo pelas melhores escolhas.
  let choice = layers[layers.length - 1].reduce((best, option, index, all) => (option.cost < all[best].cost ? index : best), 0);
  const chosen: Option[] = [];
  for (let index = layers.length - 1; index >= 0; index -= 1) {
    chosen.unshift(layers[index][choice]);
    choice = layers[index][choice].previous;
  }

  const result: TimedPlace[] = [];
  let [lastX, lastY] = [0, 0];
  chosen.forEach((option, index) => {
    const point = kept[index];
    const { x, y } = option.spot ?? point;
    if (index) {
      const corners = option.via.map((id) => graph.nodes[id]);
      const reached: number[] = [];
      let total = 0;
      let from = { x: lastX, y: lastY };
      for (const next of [...corners, { x, y }]) {
        total += Math.hypot(next.x - from.x, next.y - from.y);
        reached.push(total);
        from = next;
      }
      const start = kept[index - 1].timestamp;
      corners.forEach((corner, step) =>
        result.push({ ...unproject(graph.origin, corner.x, corner.y), timestamp: start + ((point.timestamp - start) * reached[step]) / (total || 1) })
      );
    }
    result.push({ ...unproject(graph.origin, x, y), timestamp: point.timestamp, ...(point.gapBefore ? { gapBefore: true } : {}) });
    [lastX, lastY] = [x, y];
  });
  return result;
}
