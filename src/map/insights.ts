import type { StopPoint } from "../types";
import type { FuelAudit } from "./fuel-audit";

/** Linhas e eventos da análise de tempo e combustível, no dia ou no período. */

export type AnalyticsEventRow = {
  day: string;
  placeName: string;
  arrivedAt: number;
  departedAt: number;
  durationMinutes: number;
  countedMinutes?: number;
  liters?: number;
  latitude?: number;
  longitude?: number;
  kind?: "stop" | "refill" | "moving-day" | "shift" | "odometer" | "first";
  /** Só no primeiro serviço: a distância em linha reta e o tempo de estrada dela. */
  straightKm?: number;
  roadMinutes?: number;
};

export type StopInsightRow = {
  vehicleId: string;
  plate: string;
  name: string;
  placeName: string;
  durationMinutes: number;
  totalMinutes: number;
  stopCount: number;
  timestamp: number;
  liters?: number;
  days?: number;
  metricLabel?: string;
  sortValue?: number;
  events: AnalyticsEventRow[];
};

/** O que cada veículo somou no recorte: é daqui que saem os totais de um grupo de equipes. */
export type VehicleTotals = {
  plate: string;
  movingMinutes: number;
  fuelMinutes: number;
  hotelMinutes: number;
  fieldMinutes: number;
  distanceKm: number;
  /** Km só dos dias com abastecimento da frota: é o que se divide pelos litros e pelo gasto. */
  cardKm: number;
  liters: number;
  spend: number;
  refills: number;
};

/** Soma por placa, criando o veículo na primeira vez que ele aparece. */
export function totalsByPlate() {
  const totals = new globalThis.Map<string, VehicleTotals>();
  return {
    add(plate: string, part: Partial<Omit<VehicleTotals, "plate">>) {
      const key = plate.toUpperCase().replace(/[^A-Z0-9]/g, "");
      const own = totals.get(key) ?? { plate: key, movingMinutes: 0, fuelMinutes: 0, hotelMinutes: 0, fieldMinutes: 0, distanceKm: 0, cardKm: 0, liters: 0, spend: 0, refills: 0 };
      for (const [name, value] of Object.entries(part) as Array<[Exclude<keyof VehicleTotals, "plate">, number]>) own[name] += value || 0;
      totals.set(key, own);
    },
    list: () => [...totals.values()]
  };
}

export type RangeAnalyticsPayload = {
  from: string;
  to: string;
  days: string[];
  dayCount: number;
  teamCount: number;
  alertCritical: number;
  alertWarning: number;
  alertInfo: number;
  totals: {
    movingMinutes: number;
    fuelMinutes: number;
    hotelMinutes: number;
    fieldMinutes: number;
    totalMinutes: number;
    distanceKm: number;
    cardKm: number;
    liters: number;
    spend: number;
    refillCount: number;
    fuelTeams: number;
    hotelTeams: number;
  };
  deslocamento?: StopInsightRow[];
  primeiroServico?: StopInsightRow[];
  postos: StopInsightRow[];
  hoteis: StopInsightRow[];
  paradas: StopInsightRow[];
  menosProdutivas?: StopInsightRow[];
  audit?: FuelAudit;
  perVehicle?: VehicleTotals[];
  placesReady?: boolean;
  availableMonths?: Array<{
    id: string;
    label: string;
    from: string;
    to: string;
    dayCount: number;
  }>;
};

/** Tudo o que a página Análises mostra, de um dia ou de um período. */
export type StopInsights = {
  deslocamento: StopInsightRow[];
  /** Da saída à primeira parada de serviço, um dia típico por carro. */
  primeiroServico: StopInsightRow[];
  postos: StopInsightRow[];
  hoteis: StopInsightRow[];
  paradas: StopInsightRow[];
  menosProdutivas: StopInsightRow[];
  foraDoCampo: StopInsightRow[];
  audit: FuelAudit;
  perVehicle: VehicleTotals[];
  totals: RangeAnalyticsPayload["totals"];
  meta: { teamCount: number; dayCount: number; from: string; to: string };
};

export function mergeOutsideField(postos: StopInsightRow[], hoteis: StopInsightRow[]): StopInsightRow[] {
  const rows = new globalThis.Map<string, StopInsightRow>();
  for (const source of [...postos, ...hoteis]) {
    const current = rows.get(source.vehicleId);
    if (!current) {
      rows.set(source.vehicleId, {
        ...source,
        events: [...(source.events ?? [])]
      });
      continue;
    }
    rows.set(source.vehicleId, {
      ...current,
      placeName: current.totalMinutes >= source.totalMinutes ? current.placeName : source.placeName,
      durationMinutes: Math.max(current.durationMinutes, source.durationMinutes),
      totalMinutes: current.totalMinutes + source.totalMinutes,
      stopCount: current.stopCount + source.stopCount,
      timestamp: Math.max(current.timestamp, source.timestamp),
      events: [...(current.events ?? []), ...(source.events ?? [])]
    });
  }
  return [...rows.values()]
    .map((row) => ({
      ...row,
      metricLabel:
        row.totalMinutes >= 60
          ? `${(row.totalMinutes / 60).toFixed(1).replace(".", ",")} h`
          : `${Math.round(row.totalMinutes)} min`,
      events: [...(row.events ?? [])].sort((a, b) => b.arrivedAt - a.arrivedAt)
    }))
    .sort((a, b) => b.totalMinutes - a.totalMinutes || b.durationMinutes - a.durationMinutes);
}

export function stayMinutes(stop: StopPoint) {
  return Math.max(stop.stayMinutes ?? stop.durationMinutes, 0);
}

export function eventFromStop(stop: StopPoint, day: string, placeName: string): AnalyticsEventRow {
  const stay = stayMinutes(stop);
  return {
    day,
    placeName,
    arrivedAt: stop.timestamp,
    departedAt: stop.timestamp + stay * 60_000,
    durationMinutes: stay,
    countedMinutes: stop.durationMinutes,
    liters: stop.fuelLiters ?? undefined,
    latitude: stop.latitude,
    longitude: stop.longitude,
    kind: "stop"
  };
}

export function insightVehicleLabel(plate: string, name: string) {
  const team = name.trim();
  if (!team) return plate;
  if (team.toUpperCase().startsWith(plate.toUpperCase())) return team;
  return `${plate} · ${team}`;
}

export type OrientationNote = {
  id: string;
  plate: string;
  /** Onde foi registrada: a lista de alertas ("todos") ou uma das análises. */
  slice: string;
  note: string;
  createdAt: number;
};

/** Onde as notas ficavam antes de irem para o servidor: só o navegador de quem escreveu as via. */
export const ORIENTATION_KEY = "pegasus-orientations";

export function loadOrientations(): OrientationNote[] {
  try {
    const raw = localStorage.getItem(ORIENTATION_KEY);
    const parsed = raw ? (JSON.parse(raw) as OrientationNote[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
