import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { demoDashboard } from "./demo";
import { pendingHistoryDays, speedingAlertsForDay, SPEED_LIMIT_KMH } from "./history";
import { fetchFuelStations } from "./fuel-stations";
import { buildRangeAnalytics, listAvailableMonths } from "./analytics";
import { fuelRefillStats, getFuelRefillsForDay, getFuelRefillsForPlateDay, getFuelRefillsForRange } from "./fuel-refills";
import { fetchHotels } from "./hotels";
import {
  getRouteAvailableDays,
  getRoutePlayback,
  getVehicleDayTrace,
  loadRouteDashboard
} from "./route-report";
import {
  ensureMileageDays,
  getDailyMileage,
  getLiveVehicleDay,
  getPlayback,
  getTrackceoDashboard,
  isTrackceoConfigured,
  warmTrackceo
} from "./trackceo";
import {
  readTrackceoSyncStatus,
  startTrackceoScheduler,
  startTrackceoSync
} from "./trackceo-sync";
import {
  readTicketlogSyncStatus,
  saveTicketlogAccess,
  startTicketlogScheduler,
  startTicketlogSync,
  submitTicketlogOtp
} from "./ticketlog-sync";
import type { DashboardData } from "../src/types";

const port = Number(Bun.env.PORT || 3001);

// Pastas de dados locais (fora do git): criadas na primeira execução.
for (const folder of ["imports", "sync", "cache", "history"]) {
  mkdirSync(resolve(import.meta.dir, "../data", folder), { recursive: true });
}
const distDirectory = resolve(import.meta.dir, "../dist");
const importDirectory = resolve(import.meta.dir, "../data/imports");
const fuelRefillsPath = resolve(importDirectory, "fuel-refills.xlsx");

const headers = {
  "Access-Control-Allow-Origin": Bun.env.APP_ORIGIN || "http://127.0.0.1:5173",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Cache-Control": "no-store"
};

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers });
}

function demoPlayback(imei: string) {
  return demoDashboard.vehicles.find((vehicle) => vehicle.imei === imei)?.route ?? [];
}

function dayFromTimestamp(timestamp: number) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(timestamp);
}

/** Histórico do dia (API) com os alertas de excesso de velocidade calculados do GPS. */
function withSpeedingAlerts(route: DashboardData | null): DashboardData | null {
  if (!route) return null;
  const day = route.selectedDay;
  const excessAlerts = day ? speedingAlertsForDay(day) : [];
  const alerts = [...excessAlerts, ...route.alerts]
    .sort((a, b) => b.occurredAt - a.occurredAt)
    .slice(0, 120);
  return { ...route, alerts, generatedAt: Date.now() };
}

const LIVE_CACHE_MS = 30_000;
let liveCache: { value: DashboardData; expiresAt: number } | null = null;
let liveInflight: Promise<DashboardData> | null = null;

/** Painel ao vivo da Open API, com cache curto e uma única consulta em andamento. */
async function getLiveDashboard(): Promise<DashboardData> {
  if (liveCache && liveCache.expiresAt > Date.now()) return liveCache.value;
  liveInflight ??= getTrackceoDashboard()
    .then((value) => {
      liveCache = { value, expiresAt: Date.now() + LIVE_CACHE_MS };
      return value;
    })
    .finally(() => {
      liveInflight = null;
    });
  return liveInflight;
}

async function getPreferredDashboard(selectedDay: string | null = null) {
  // Sem dia escolhido: prioriza a posição ao vivo da Open API.
  if (!selectedDay && isTrackceoConfigured()) {
    try {
      const [live, availableDays] = await Promise.all([
        getLiveDashboard(),
        getRouteAvailableDays().catch(() => [] as string[])
      ]);
      // Dias do relatório importado continuam disponíveis para histórico e análises.
      return {
        ...live,
        availableDays,
        selectedDay: null
      };
    } catch {
      // Open API indisponível: segue para o relatório importado.
    }
  }

  const imported = withSpeedingAlerts(await loadRouteDashboard(selectedDay));
  if (imported) return imported;

  if (isTrackceoConfigured()) {
    try {
      return await getLiveDashboard();
    } catch {
      // Conta sem Open API / falha de autenticação.
    }
  }

  return demoDashboard;
}

if (isTrackceoConfigured()) {
  // Aquece lista de aparelhos e quilometragem dos dias do relatório (usada nas distâncias).
  void warmTrackceo()
    .then(() => getRouteAvailableDays())
    .then((days) => ensureMileageDays(days))
    .catch(() => undefined);
}

Bun.serve({
  port,
  idleTimeout: 60,
  async fetch(request) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }

    if (url.pathname === "/api/health") {
      const dashboard = await getPreferredDashboard();
      return json({
        ok: true,
        source: dashboard.source,
        importKind: dashboard.importKind ?? null,
        importAvailable: (await getRouteAvailableDays()).length > 0,
        time: Date.now()
      });
    }

    if (url.pathname === "/api/dashboard") {
      try {
        const day = url.searchParams.get("day");
        return json(await getPreferredDashboard(day));
      } catch (error) {
        const message = error instanceof Error ? error.message : "Falha desconhecida.";
        return json({ error: "Não foi possível montar o painel.", detail: message }, 502);
      }
    }

    if (url.pathname === "/api/fuel-refills") {
      try {
        const day = url.searchParams.get("day");
        const from = url.searchParams.get("from");
        const to = url.searchParams.get("to");
        const plate = url.searchParams.get("plate");
        const refills = plate
          ? await getFuelRefillsForPlateDay(plate, day, fuelRefillsPath)
          : from && to
            ? await getFuelRefillsForRange(from, to, fuelRefillsPath)
            : await getFuelRefillsForDay(day, fuelRefillsPath);
        const stats = await fuelRefillStats(fuelRefillsPath);
        return json({
          refills,
          count: refills.length,
          availableDays: stats.days,
          totalTransactions: stats.count,
          totalPlates: stats.plates,
          totalStations: stats.stations
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Falha desconhecida.";
        return json({ error: "Não foi possível ler abastecimentos.", detail: message }, 502);
      }
    }

    if (url.pathname === "/api/analytics") {
      try {
        const from = url.searchParams.get("from");
        const to = url.searchParams.get("to");
        if (!from || !to) {
          return json({ error: "Informe from e to (YYYY-MM-DD)." }, 400);
        }
        const analytics = await buildRangeAnalytics(fuelRefillsPath, from, to);
        if (!analytics) {
          return json({ error: "Sem dados de percurso para o período." }, 404);
        }
        const probe = await loadRouteDashboard(null);
        return json({
          ...analytics,
          availableDays: probe?.availableDays ?? analytics.days,
          availableMonths: listAvailableMonths(probe?.availableDays ?? [])
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Falha desconhecida.";
        return json({ error: "Não foi possível agregar o período.", detail: message }, 502);
      }
    }

    if (url.pathname === "/api/fuel-stations") {
      const west = Number(url.searchParams.get("west"));
      const south = Number(url.searchParams.get("south"));
      const east = Number(url.searchParams.get("east"));
      const north = Number(url.searchParams.get("north"));
      if (![west, south, east, north].every(Number.isFinite)) {
        return json({ error: "Informe west, south, east e north." }, 400);
      }
      try {
        const stations = await fetchFuelStations({ west, south, east, north });
        return json({ stations, count: stations.length });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Falha desconhecida.";
        return json({ error: "Não foi possível consultar postos.", detail: message }, 502);
      }
    }

    if (url.pathname === "/api/hotels") {
      const west = Number(url.searchParams.get("west"));
      const south = Number(url.searchParams.get("south"));
      const east = Number(url.searchParams.get("east"));
      const north = Number(url.searchParams.get("north"));
      if (![west, south, east, north].every(Number.isFinite)) {
        return json({ error: "Informe west, south, east e north." }, 400);
      }
      const probes = (url.searchParams.get("probes") ?? "")
        .split(";")
        .map((item) => item.trim())
        .filter(Boolean)
        .map((item) => {
          const [lat, lng] = item.split(",").map(Number);
          return { latitude: lat, longitude: lng };
        })
        .filter(
          (point) => Number.isFinite(point.latitude) && Number.isFinite(point.longitude)
        )
        .slice(0, 6);
      try {
        const hotels = await fetchHotels({ west, south, east, north }, probes);
        return json({ hotels, count: hotels.length });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Falha desconhecida.";
        return json({ error: "Não foi possível consultar hotéis.", detail: message }, 502);
      }
    }

    if (url.pathname === "/api/sync/status") {
      const [trackceo, ticketlog] = await Promise.all([
        readTrackceoSyncStatus(),
        readTicketlogSyncStatus()
      ]);
      return json({ ...trackceo, trackceo, ticketlog });
    }

    if (url.pathname === "/api/sync/trackceo" && request.method === "POST") {
      return json(await startTrackceoSync("manual"));
    }

    if (url.pathname === "/api/sync/ticketlog" && request.method === "POST") {
      return json(await startTicketlogSync("manual"));
    }

    if (url.pathname === "/api/sync/ticketlog/access" && request.method === "POST") {
      try {
        const body = (await request.json()) as { user?: string; password?: string };
        return json(await saveTicketlogAccess(body.user ?? "", body.password ?? ""));
      } catch (error) {
        const message = error instanceof Error ? error.message : "Não foi possível guardar o acesso.";
        return json({ error: message }, 400);
      }
    }

    if (url.pathname === "/api/sync/ticketlog/otp" && request.method === "POST") {
      try {
        const body = (await request.json()) as { code?: string };
        return json(await submitTicketlogOtp(body.code ?? ""));
      } catch (error) {
        const message = error instanceof Error ? error.message : "Não foi possível enviar o código.";
        return json({ error: message }, 400);
      }
    }

    if (url.pathname === "/api/imports/status") {
      const [route, days] = await Promise.all([loadRouteDashboard(null), getRouteAvailableDays()]);
      const lastDay = days[days.length - 1];
      return json({
        route: route
          ? { available: true, vehicles: route.vehicles.length, alerts: route.alerts.length, days: days.length, source: "api" }
          : { available: false, pendingDays: pendingHistoryDays().length },
        excessSpeed: lastDay
          ? { available: true, alerts: speedingAlertsForDay(lastDay).length, limitKmh: SPEED_LIMIT_KMH, source: "api" }
          : { available: false }
      });
    }

    if (url.pathname === "/api/mileage") {
      if (!isTrackceoConfigured()) return json({ days: [], vehicles: [] });
      try {
        const days = Number(url.searchParams.get("days") ?? 7);
        return json(await getDailyMileage(days));
      } catch (error) {
        const message = error instanceof Error ? error.message : "Falha desconhecida.";
        return json({ error: "Não foi possível consultar a quilometragem.", detail: message }, 502);
      }
    }

    if (url.pathname === "/api/vehicle-day") {
      const imei = url.searchParams.get("imei");
      if (!imei) return json({ error: "Informe o IMEI." }, 400);
      const day = url.searchParams.get("day");
      // Veículo ao vivo (IMEI completo) sem dia escolhido: percurso de hoje direto da Open API.
      if (!day && isTrackceoConfigured() && /^\d{14,16}$/.test(imei)) {
        try {
          return json(await getLiveVehicleDay(imei));
        } catch {
          // Sem histórico na Open API: tenta o relatório importado.
        }
      }
      const trace = await getVehicleDayTrace(imei, day);
      if (!trace) return json({ error: "Percurso não encontrado para o dia." }, 404);
      return json(trace);
    }

    if (url.pathname === "/api/playback") {
      const imei = url.searchParams.get("imei");
      if (!imei) return json({ error: "Informe o IMEI." }, 400);

      const day = url.searchParams.get("day");
      const importedRoute = await getRoutePlayback(imei, day);
      if (importedRoute.length) return json({ route: importedRoute });

      const dashboard = await getPreferredDashboard();
      const localRoute =
        dashboard.vehicles.find((vehicle) => vehicle.imei === imei || vehicle.id === imei)?.route ??
        [];
      if (localRoute.length) return json({ route: localRoute });

      if (!isTrackceoConfigured()) return json({ route: demoPlayback(imei) });

      const end = Number(url.searchParams.get("end")) || Math.floor(Date.now() / 1000);
      const begin = Number(url.searchParams.get("begin")) || end - 8 * 60 * 60;
      try {
        return json({ route: await getPlayback(imei, begin, end) });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Falha desconhecida.";
        return json({ error: "Não foi possível consultar o histórico.", detail: message }, 502);
      }
    }

    if (request.method !== "GET" && request.method !== "POST") {
      return json({ error: "Método não permitido." }, 405);
    }
    if (
      request.method === "POST" &&
      url.pathname !== "/api/sync/trackceo" &&
      url.pathname !== "/api/sync/ticketlog" &&
      url.pathname !== "/api/sync/ticketlog/access" &&
      url.pathname !== "/api/sync/ticketlog/otp"
    ) {
      return json({ error: "Método não permitido." }, 405);
    }

    const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
    const candidate = resolve(distDirectory, `.${pathname}`);
    const file = Bun.file(candidate);
    if (candidate.startsWith(distDirectory) && (await file.exists())) {
      return new Response(file);
    }

    const index = Bun.file(resolve(distDirectory, "index.html"));
    if (await index.exists()) return new Response(index);
    return json({ error: "Frontend não compilado. Use `bun run dev`." }, 404);
  }
});

console.log(`Pegasus API disponível em http://127.0.0.1:${port}`);
startTrackceoScheduler();
startTicketlogScheduler();
