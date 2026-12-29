import type { Coordinate, PlannedWork, StopPoint, WorkshopOrder } from "../types";
import { distanceMeters } from "./fuel";
import { workReachMeters } from "./plan-areas";
import { distanceToRouteMeters } from "./plan-deviation";
import { placeCenter } from "./place-name";
import { isDayOff } from "./si-rule";

/**
 * Programado x Realizado: a equipe foi à obra? Vale a mesma região que o mapa desenha. É a posição do
 * carro que responde, então "não foi" pode ser também local errado no SGPO ou equipe remanejada.
 */
export type VisitState =
  /** Parou na região da obra. */
  | "visited"
  /** O percurso cruza a região, sem parada de serviço nela. */
  | "passed"
  | "away"
  /** O carro não rodou no dia. */
  | "idle"
  /** Não há percurso do carro no dia. */
  | "noTrace"
  /** Sem local confiável no SGPO, mas o carro parou a serviço na cidade da obra. Não é o mesmo que ter ido à obra. */
  | "city"
  /** A obra não tem local confiável no SGPO. */
  | "unplaced"
  | "noVehicle"
  /** O carro estava na oficina: é a razão de não ter ido. */
  | "workshop"
  /** Hoje: ainda não chegou à obra. */
  | "pending";

export interface VisitTrace {
  route: Coordinate[];
  /** Paradas já com base e jornada marcadas. */
  stops: StopPoint[];
  moved: boolean;
}

export interface WorkVisit {
  work: PlannedWork;
  state: VisitState;
  arriveAt: number | null;
  leaveAt: number | null;
  /** Tempo parado na região da obra (ou na cidade dela), somando as paradas. */
  minutes: number;
  /** Hoje: o último sinal ainda é de dentro da região. */
  still: boolean;
  /** A mesma parada vale para outra obra da equipe, tão perto que o GPS não separa as duas. */
  shared: boolean;
  /** Menor distância do percurso até a obra. */
  nearestM: number | null;
  /** Onde a equipe mais ficou, quando não foi à obra. */
  longest: { latitude: number; longitude: number; minutes: number } | null;
}

/** Menos que isto é semáforo, porteira ou pergunta de caminho. */
const VISIT_MIN = 15;
/** Até aqui do centro ainda é a cidade. Mais longe, na zona rural, não dá para dizer de qual município é. */
const CITY_M = 10_000;
const MIN = 60_000;

type Place = { latitude: number; longitude: number };
const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** O local da obra: a coordenada dela ou, sem coordenada, o meio dos pontos (PG). */
function placeOf(work: PlannedWork): Place | null {
  if (work.suspect) return null;
  const { latitude, longitude, points } = work;
  if (latitude !== null && longitude !== null && Number.isFinite(latitude) && Number.isFinite(longitude) && !(latitude === 0 && longitude === 0)) return { latitude, longitude };
  return points.length ? { latitude: average(points.map((point) => point.latitude)), longitude: average(points.map((point) => point.longitude)) } : null;
}

/** Parada em que a equipe podia estar em serviço. O almoço conta: quem almoça na obra está nela. */
const present = (stop: StopPoint) =>
  stop.kind === "stop" && !stop.anchor && !stop.brief && !stop.rest && !stop.support && !stop.baseName && stop.durationMinutes >= VISIT_MIN;

/** Da primeira chegada à última saída, e o tempo parado entre elas. As paradas vêm em ordem. */
const stay = (stops: readonly StopPoint[]) => ({
  arriveAt: stops[0].timestamp,
  leaveAt: Math.max(...stops.map((stop) => stop.timestamp + stop.durationMinutes * MIN)),
  minutes: stops.reduce((sum, stop) => sum + stop.durationMinutes, 0)
});

interface VisitContext {
  vehicle: boolean;
  trace: VisitTrace | null;
  /** Hoje, com o dia ainda correndo. */
  open: boolean;
  /** A OS que tirou o carro do serviço no dia, se houve. */
  workshop?: WorkshopOrder | null;
}

export function visitsOf(works: readonly PlannedWork[], { vehicle, trace, open, workshop = null }: VisitContext): WorkVisit[] {
  const stops = (trace?.stops ?? []).filter(present).sort((a, b) => a.timestamp - b.timestamp);
  const longest = stops.reduce<StopPoint | null>((best, stop) => (!best || stop.durationMinutes > best.durationMinutes ? stop : best), null);
  const claimed = new Map<StopPoint, number>();

  const found = works.filter((work) => !isDayOff(work.note)).map((work) => {
    const base = { work, arriveAt: null, leaveAt: null, minutes: 0, still: false, shared: false, nearestM: null, longest: null, own: [] as StopPoint[] };
    const place = placeOf(work);
    if (!place) {
      const town = placeCenter(work.city);
      // O almoço não conta: na cidade da base, quase toda equipe almoça nela. Com o carro na oficina, a parada é dela.
      const there = town && trace?.moved && !workshop ? stops.filter((stop) => !stop.meal && distanceMeters(town.latitude, town.longitude, stop.latitude, stop.longitude) <= CITY_M) : [];
      if (!there.length) return { ...base, state: "unplaced" as const };
      return { ...base, ...stay(there), own: there, state: "city" as const };
    }
    if (!vehicle) return { ...base, state: "noVehicle" as const };
    if (!trace) return { ...base, state: workshop ? ("workshop" as const) : open ? ("pending" as const) : ("noTrace" as const) };

    const reach = workReachMeters(work, place.latitude, place.longitude);
    const inside = (point: Place) => distanceMeters(place.latitude, place.longitude, point.latitude, point.longitude) <= reach;
    const own = trace.moved ? stops.filter(inside) : [];
    if (own.length) {
      for (const stop of own) claimed.set(stop, (claimed.get(stop) ?? 0) + 1);
      const last = trace.route[trace.route.length - 1];
      return {
        ...base,
        own,
        state: "visited" as const,
        ...stay(own),
        still: open && Boolean(last) && inside(last)
      };
    }
    const nearest = distanceToRouteMeters(trace.route, place.latitude, place.longitude);
    const nearestM = nearest === null ? null : Math.round(nearest);
    const where = longest && { latitude: longest.latitude, longitude: longest.longitude, minutes: longest.durationMinutes };
    if (workshop) return { ...base, state: "workshop" as const, nearestM };
    if (open) return { ...base, state: "pending" as const, nearestM };
    if (!trace.moved) return { ...base, state: "idle" as const, nearestM };
    if (nearestM === null) return { ...base, state: "noTrace" as const };
    return { ...base, state: nearestM <= reach ? ("passed" as const) : ("away" as const), nearestM, longest: where };
  });
  // Na cidade basta a parada já ser de uma obra com local conhecido; entre duas dessas, só se for a mesma.
  return found.map(({ own, ...visit }) => ({ ...visit, shared: own.some((stop) => (claimed.get(stop) ?? 0) > (visit.state === "city" ? 0 : 1)) }));
}
