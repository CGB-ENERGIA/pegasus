import { BASE_RADIUS_M, type Base } from "./bases";
import { distanceMeters } from "./fuel";

/** Agrupa os veículos que se encobririam no mapa. Refeito a cada mudança de zoom. */

/** Situações na ordem em que ocupam as facetas do losango. */
export const FLEET_STATES = ["moving", "service", "stopped", "offline", "idle"] as const;
export type FleetState = (typeof FLEET_STATES)[number];

export const STATE_LABELS: Record<FleetState, string> = {
  moving: "Em movimento",
  service: "Em serviço",
  stopped: "Parado",
  offline: "Sem comunicação",
  idle: "Não rodou"
};

export const STATE_COLORS: Record<FleetState, string> = {
  moving: "#61c3d0",
  service: "#79b889",
  stopped: "#f2c94c",
  offline: "#877a7d",
  idle: "#b0abac"
};

export interface FleetSpot {
  id: string;
  longitude: number;
  latitude: number;
  state: FleetState;
  alert: boolean;
  /** Apagado pelo filtro: não entra em grupo. */
  dim: boolean;
}

export interface FleetGroup<S extends FleetSpot = FleetSpot> {
  id: string;
  longitude: number;
  latitude: number;
  /** Nome da base quando o grupo é o de quem está nela. */
  base: string | null;
  /** Nome da base quando o grupo é o de quem está fora dela, mas encoberto pelo pino no zoom atual. */
  near: string | null;
  members: S[];
  counts: Record<FleetState, number>;
  alerts: number;
}

/** A partir daqui cada veículo aparece sozinho, mesmo encostado em outro. */
export const GROUP_MAX_ZOOM = 16.5;
/** Distância, em pixels, a que duas marcas começam a se encobrir. */
const REACH = 34;
/** O pino da base é mais alto que um veículo. */
const BASE_REACH = 44;
/** Onde fica a contagem da base em relação à ponta do pino, em pixels. */
export const BASE_COUNT_OFFSET = { x: 41, y: -40 } as const;
/** Do outro lado do pino, a de quem só está por perto. */
export const NEAR_COUNT_OFFSET = { x: -41, y: -40 } as const;
const COUNT_REACH = 40;

export function toPixels(longitude: number, latitude: number, zoom: number): [number, number] {
  const world = 512 * 2 ** zoom;
  const sin = Math.sin((latitude * Math.PI) / 180);
  return [world * (longitude / 360 + 0.5), world * (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI))];
}

export function countStates(members: ReadonlyArray<Pick<FleetSpot, "state">>) {
  const counts = { moving: 0, service: 0, stopped: 0, offline: 0, idle: 0 } satisfies Record<FleetState, number>;
  for (const { state } of members) counts[state] += 1;
  return counts;
}

interface Node<S> {
  x: number;
  y: number;
  members: S[];
}

type Anchor = Pick<Base, "code" | "name" | "latitude" | "longitude">;

export function groupVehicles<S extends FleetSpot>(spots: readonly S[], bases: readonly Anchor[], zoom: number) {
  const singles = spots.filter((spot) => spot.dim || zoom > GROUP_MAX_ZOOM);
  if (zoom > GROUP_MAX_ZOOM) return { groups: [] as FleetGroup<S>[], singles };

  const anchors = bases.map((base) => {
    const [x, y] = toPixels(base.longitude, base.latitude, zoom);
    return { base, x, y, members: [] as S[], near: [] as S[] };
  });
  let nodes: Node<S>[] = spots
    .filter((spot) => !spot.dim)
    .map((spot) => {
      const [x, y] = toPixels(spot.longitude, spot.latitude, zoom);
      return { x, y, members: [spot] };
    });

  // Junta e repete até nada mais se encostar: um grupo novo ocupa outro lugar e pode alcançar o vizinho.
  for (let changed = true; changed; ) {
    changed = false;
    nodes = nodes.filter((node) => {
      const covers = (item: (typeof anchors)[number]) => {
        const reaches = (offset: { x: number; y: number }, reach: number) => Math.hypot(item.x + offset.x - node.x, item.y + offset.y - node.y) < reach;
        return (
          reaches({ x: 0, y: 0 }, BASE_REACH) ||
          (item.members.length > 0 && reaches(BASE_COUNT_OFFSET, COUNT_REACH)) ||
          (item.near.length > 0 && reaches(NEAR_COUNT_OFFSET, COUNT_REACH))
        );
      };
      const anchor = anchors.find(covers);
      if (!anchor) return true;
      const before = [anchor.members.length, anchor.near.length];
      for (const member of node.members) {
        const meters = distanceMeters(anchor.base.latitude, anchor.base.longitude, member.latitude, member.longitude);
        (meters <= BASE_RADIUS_M ? anchor.members : anchor.near).push(member);
      }
      // Uma contagem que acabou de aparecer ocupa espaço: quem já passou precisa ser olhado de novo.
      if ((!before[0] && anchor.members.length) || (!before[1] && anchor.near.length)) changed = true;
      return false;
    });
    nodes.sort((a, b) => b.members.length - a.members.length || (a.members[0].id < b.members[0].id ? -1 : 1));
    const merged: Node<S>[] = [];
    for (const node of nodes) {
      const host = merged.find((item) => Math.hypot(item.x - node.x, item.y - node.y) < REACH);
      if (!host) {
        merged.push(node);
        continue;
      }
      const total = host.members.length + node.members.length;
      host.x = (host.x * host.members.length + node.x * node.members.length) / total;
      host.y = (host.y * host.members.length + node.y * node.members.length) / total;
      host.members = [...host.members, ...node.members];
      changed = true;
    }
    nodes = merged;
  }

  const describe = (members: S[], place: { base?: Anchor; near?: Anchor }): FleetGroup<S> => {
    const pin = place.base ?? place.near;
    return {
      id: place.base ? `base-${place.base.code}` : place.near ? `perto-${place.near.code}` : `grupo-${members.map((member) => member.id).sort()[0]}`,
      longitude: pin?.longitude ?? members.reduce((sum, member) => sum + member.longitude, 0) / members.length,
      latitude: pin?.latitude ?? members.reduce((sum, member) => sum + member.latitude, 0) / members.length,
      base: place.base?.name ?? null,
      near: place.near?.name ?? null,
      members,
      counts: countStates(members),
      alerts: members.filter((member) => member.alert).length
    };
  };

  const groups = anchors.flatMap(({ base, members, near }) => [
    ...(members.length ? [describe(members, { base })] : []),
    ...(near.length ? [describe(near, { near: base })] : [])
  ]);
  for (const node of nodes) {
    if (node.members.length > 1) groups.push(describe(node.members, {}));
    else singles.push(node.members[0]);
  }
  return { groups, singles };
}

/**
 * Primeiro zoom, a partir do atual, em que o grupo se divide; null quando os veículos estão no mesmo lugar. O de quem
 * está perto de uma base se abre quando o pino deixa de encobrir os veículos.
 */
export function splitZoom<S extends FleetSpot>(group: FleetGroup<S>, bases: readonly Anchor[], from: number) {
  for (let zoom = Math.floor(from * 2) / 2 + 0.5; zoom <= GROUP_MAX_ZOOM; zoom += 0.5) {
    const { groups, singles } = groupVehicles(group.members, bases, zoom);
    if (group.near ? !groups.some((item) => item.near) : groups.length + singles.length > 1) return zoom;
  }
  return null;
}

const FACETS = 8;

/** A situação de cada uma das oito facetas, na proporção do grupo; quem existe ocupa ao menos uma. */
export function facetShares(counts: Record<FleetState, number>): FleetState[] {
  const present = FLEET_STATES.filter((state) => counts[state] > 0);
  const total = present.reduce((sum, state) => sum + counts[state], 0);
  const shares = present.map((state) => {
    const exact = (counts[state] / total) * FACETS;
    return { state, exact, facets: Math.max(1, Math.round(exact)) };
  });
  const sum = () => shares.reduce((all, share) => all + share.facets, 0);
  while (sum() > FACETS)
    shares.filter((share) => share.facets > 1).sort((a, b) => b.facets - b.exact - (a.facets - a.exact))[0].facets -= 1;
  while (sum() < FACETS) [...shares].sort((a, b) => b.exact - b.facets - (a.exact - a.facets))[0].facets += 1;
  return shares.flatMap((share) => Array<FleetState>(share.facets).fill(share.state));
}
