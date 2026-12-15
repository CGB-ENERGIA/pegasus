import type { DashboardData, Vehicle } from "../src/types";

const now = Date.now();

function route(
  points: Array<[number, number, number]>,
  minutesAgo = 85
): Vehicle["route"] {
  return points.map(([longitude, latitude, speed], index) => ({
    longitude,
    latitude,
    speed,
    timestamp: now - (minutesAgo - index * 8) * 60_000
  }));
}

export const demoDashboard: DashboardData = {
  source: "demo",
  generatedAt: now,
  vehicles: [
    {
      id: "norte-04",
      imei: "DEMO-001",
      name: "Equipe Norte 04",
      plate: "PGS-204",
      driver: "Marcos Lima",
      status: "moving",
      speed: 42,
      latitude: -23.5124,
      longitude: -46.6255,
      heading: 118,
      lastUpdate: now - 24_000,
      stoppedMinutes: 7,
      distanceTodayKm: 38.2,
      repeatedSegments: 2,
      stops: [],
      route: route([
        [-46.651, -23.497, 31],
        [-46.646, -23.501, 38],
        [-46.641, -23.504, 27],
        [-46.635, -23.507, 44],
        [-46.63, -23.509, 36],
        [-46.6255, -23.5124, 42]
      ])
    },
    {
      id: "leste-07",
      imei: "DEMO-002",
      name: "Equipe Leste 07",
      plate: "PGS-718",
      driver: "Carla Dias",
      status: "stopped",
      speed: 0,
      latitude: -23.5484,
      longitude: -46.5861,
      heading: 264,
      lastUpdate: now - 78_000,
      stoppedMinutes: 48,
      distanceTodayKm: 29.7,
      repeatedSegments: 4,
      stops: [],
      route: route([
        [-46.623, -23.563, 34],
        [-46.616, -23.559, 30],
        [-46.607, -23.556, 42],
        [-46.598, -23.553, 39],
        [-46.59, -23.55, 18],
        [-46.5861, -23.5484, 0]
      ])
    },
    {
      id: "centro-12",
      imei: "DEMO-003",
      name: "Equipe Centro 12",
      plate: "PGS-312",
      driver: "João Reis",
      status: "moving",
      speed: 29,
      latitude: -23.5593,
      longitude: -46.6464,
      heading: 12,
      lastUpdate: now - 41_000,
      stoppedMinutes: 12,
      distanceTodayKm: 31.4,
      repeatedSegments: 2,
      stops: [],
      route: route([
        [-46.66, -23.579, 24],
        [-46.656, -23.573, 31],
        [-46.654, -23.568, 28],
        [-46.651, -23.564, 22],
        [-46.648, -23.561, 35],
        [-46.6464, -23.5593, 29]
      ])
    },
    {
      id: "sul-03",
      imei: "DEMO-004",
      name: "Equipe Sul 03",
      plate: "PGS-903",
      driver: "Rafael Melo",
      status: "service",
      speed: 0,
      latitude: -23.6105,
      longitude: -46.6442,
      heading: 182,
      lastUpdate: now - 31_000,
      stoppedMinutes: 18,
      distanceTodayKm: 26.1,
      repeatedSegments: 0,
      stops: [],
      route: route([
        [-46.659, -23.587, 35],
        [-46.655, -23.592, 32],
        [-46.652, -23.598, 27],
        [-46.649, -23.603, 21],
        [-46.646, -23.608, 14],
        [-46.6442, -23.6105, 0]
      ])
    },
    {
      id: "oeste-09",
      imei: "DEMO-005",
      name: "Equipe Oeste 09",
      plate: "PGS-509",
      driver: "Ana Freitas",
      status: "moving",
      speed: 51,
      latitude: -23.5427,
      longitude: -46.713,
      heading: 83,
      lastUpdate: now - 19_000,
      stoppedMinutes: 4,
      distanceTodayKm: 44.8,
      repeatedSegments: 3,
      stops: [],
      route: route([
        [-46.746, -23.551, 38],
        [-46.739, -23.549, 42],
        [-46.731, -23.548, 47],
        [-46.724, -23.546, 49],
        [-46.718, -23.544, 53],
        [-46.713, -23.5427, 51]
      ])
    },
    {
      id: "apoio-02",
      imei: "DEMO-006",
      name: "Apoio 02",
      plate: "PGS-102",
      driver: "Lívia Costa",
      status: "offline",
      speed: 0,
      latitude: -23.526,
      longitude: -46.6812,
      heading: 0,
      lastUpdate: now - 38 * 60_000,
      stoppedMinutes: 38,
      distanceTodayKm: 12.6,
      repeatedSegments: 0,
      stops: [],
      route: route([
        [-46.697, -23.537, 28],
        [-46.693, -23.534, 31],
        [-46.688, -23.531, 24],
        [-46.684, -23.528, 16],
        [-46.6812, -23.526, 0]
      ])
    }
  ],
  alerts: [
    {
      id: "alert-stop",
      vehicleId: "leste-07",
      severity: "critical",
      title: "Parada acima do limite",
      detail: "Imóvel há 48 min na Av. Radial Leste",
      occurredAt: now - 18 * 60_000,
      action: "Ver parada"
    },
    {
      id: "alert-deviation",
      vehicleId: "centro-12",
      severity: "warning",
      title: "Desvio da rota usual",
      detail: "Percurso 2,8 km maior que o padrão",
      occurredAt: now - 12 * 60_000,
      action: "Comparar rota"
    },
    {
      id: "alert-repeat",
      vehicleId: "leste-07",
      severity: "info",
      title: "Trecho repetido pela 4ª vez",
      detail: "Recorrência detectada em 6,2 km",
      occurredAt: now - 31 * 60_000,
      action: "Analisar trecho"
    }
  ]
};
