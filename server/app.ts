import * as XLSX from "xlsx";
import type { Vehicle, DashboardData } from "../src/types";
import { buildRangeAnalytics, listAvailableMonths } from "./analytics";
import {
  authConfigured,
  authRequired,
  clearedSessionCookie,
  clearLoginFailures,
  createSessionToken,
  isAuthenticated,
  loginAllowed,
  passwordMatches,
  recordLoginFailure,
  sessionCookie
} from "./auth";
import { demoDashboard } from "./demo";
import {
  FUEL_REFILLS_KEY,
  fuelRefillStats,
  getFuelRefillsForDay,
  getFuelRefillsForPlateDay,
  getFuelRefillsForRange
} from "./fuel-refills";
import { syncFuelApi, type FuelSyncResult } from "./fuel-api";
import { fetchFuelStations } from "./fuel-stations";
import { brtDay, loadAvailableDays, pendingHistoryDays, speedingAlertsForDay, SPEED_LIMIT_KMH } from "./history";
import { fetchEquipeDias, fetchPontoPessoas } from "./gerenciador";
import { pontoDaEquipe, siDaEquipe } from "./ponto-equipe";
import { checklistPeriod } from "./checklist-period";
import { checklistRepairs } from "./checklist-repairs";
import { InvalidOrientation, addOrientation, importOrientations, listOrientations, removeOrientation } from "./orientations";
import { loadPlannedWithoutVehicle } from "./plan-pending";
import { planVisits } from "./plan-visits";
import { fetchHotels } from "./hotels";
import { getLiveDashboard } from "./live";
import { buildDayPlan, isSgpoConfigured, loadSuspectChecker, readDayPlan, syncSgpo } from "./sgpo";
import { getRouteAvailableDays, getRoutePlayback, getVehicleDayTrace, loadFullRoutes, loadRouteDashboard } from "./route-report";
import { isPlate, plateKey } from "../src/map/checklist";
import { careOf } from "../src/map/fleet-care";
import { planDeviation } from "../src/map/plan-deviation";
import { ordersForDay } from "../src/map/workshop";
import { onVercel, store } from "./storage";
import { programacaoDaEquipe, tabletKeyConfigured, tabletKeyMatches } from "./tablet";
import { normalizeKey } from "./keys";
import { teamPlaces } from "./team-places";
import { attachTeams, buildTeamsStatus, currentTeams, importTeams, loadTeams } from "./teams";
import { parseGeofence } from "./geofence";
import { fetchGeofenceRecords, isApiOwner } from "./trackceo";
import { fillGerencia, fleetStatus, importFleet, withFleet } from "./fleet";
import { withAliases } from "./name-aliases";
import { lastKnownBefore, markMorningArrival } from "./morning-arrival";
import { checklistSource } from "./checklists";
import { locateRefills } from "./refuel-places";
import { repetitionRanking, vehicleSleeps } from "./repetition";
import { alertsWithPlan } from "./stop-alerts";
import { careSource, withPreventiveAlerts } from "./fleet-care";
import { documentFile, documentSource } from "./fleet-documents";
import { attachWorkshop, dropWorkshopAlerts, workshopSource } from "./workshop";
import { applyOverrides, buildRows, loadOverrides, saveManyChanges, withOverrides, type Changes } from "./team-overrides";
import { packLarge } from "./packed";
import { getReconciledMileage } from "./mileage";
import { storedTodayTrace, storedTodayTraces } from "./today-movement";
import { describeDay, getLiveVehicleDay, getPlayback, isTrackceoConfigured } from "./trackceo";
import { readTrackceoSyncStatus, runSyncSlice, startTrackceoSync } from "./trackceo-sync";
import {
  readTicketlogSyncStatus,
  saveTicketlogAccess,
  startTicketlogSync,
  submitTicketlogOtp
} from "./ticketlog-sync";

const headers = {
  "Access-Control-Allow-Origin": process.env.APP_ORIGIN || "http://127.0.0.1:5173",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Cache-Control": "no-store"
};

function json(data: unknown, status = 200, extra: Record<string, string> = {}) {
  return Response.json(data, { status, headers: { ...headers, ...extra } });
}

function demoPlayback(imei: string) {
  return demoDashboard.vehicles.find((vehicle) => vehicle.imei === imei)?.route ?? [];
}

/** Histórico do dia (API) com os alertas de excesso de velocidade calculados do GPS. */
async function withSpeedingAlerts(route: DashboardData | null): Promise<DashboardData | null> {
  if (!route) return null;
  const day = route.selectedDay;
  const excessAlerts = day ? await speedingAlertsForDay(day) : [];
  const alerts = [...excessAlerts, ...route.alerts].sort((a, b) => b.occurredAt - a.occurredAt);
  return { ...route, alerts, generatedAt: Date.now() };
}

const planVehicle = (vehicle: Vehicle) => ({ id: vehicle.id, name: vehicle.name, prefix: vehicle.team?.prefix ?? null });

/** Quanto o painel espera pela preventiva do CGB Frota: ela não pode segurar o mapa. */
const CARE_WAIT_MS = 3_000;

/** Painel com a equipe (gerência, supervisor, processo) anexada a cada veículo. */
async function getPreferredDashboard(selectedDay: string | null = null): Promise<DashboardData> {
  // A preventiva é de agora: num dia do histórico, o km de hoje acusaria quem ainda estava em dia.
  const [dashboard, orders, care] = await Promise.all([getSheetDashboard(selectedDay).then(withOverrides), workshopSource.orders(), selectedDay ? null : careSource.all(CARE_WAIT_MS)]);
  const checked = dropWorkshopAlerts(await withPlanAlerts(attachWorkshop(dashboard, orders)));
  return checked.source === "trackceo" ? withPreventiveAlerts(checked, care) : checked;
}

/** Com a programação do SGPO, parada na obra deixa de alertar. Se o SGPO falhar, os alertas ficam como estão. */
async function withPlanAlerts(dashboard: DashboardData): Promise<DashboardData> {
  if (!isSgpoConfigured() || dashboard.source === "demo") return dashboard;
  const now = Date.now();
  const day = dashboard.selectedDay ?? new Date(now - 3 * 3600_000).toISOString().slice(0, 10);
  try {
    const [{ items, meta }, isSuspect] = await Promise.all([readDayPlan(day), loadSuspectChecker(day)]);
    const plan = buildDayPlan(day, items, dashboard.vehicles.map(planVehicle), meta, now, isSuspect);
    const works = new Map(plan.teams.flatMap((team) => (team.vehicleId ? [[team.vehicleId, team.works] as const] : [])));
    if (!works.size) return dashboard;
    return { ...dashboard, alerts: alertsWithPlan(dashboard, day, now, (id) => works.get(id) ?? null) };
  } catch {
    return dashboard;
  }
}

/** Painel só com o que vem das planilhas (cadastro de equipes e frota), sem as edições manuais. */
async function getSheetDashboard(selectedDay: string | null = null): Promise<DashboardData> {
  const [raw, teams] = await Promise.all([getRawDashboard(selectedDay), currentTeams()]);
  const withEquipes = attachTeams(raw, teams);
  return fillGerencia(await withAliases(await withFleet(withEquipes, teams)));
}

async function getRawDashboard(selectedDay: string | null = null): Promise<DashboardData> {
  // Sem dia escolhido: prioriza a posição ao vivo da Open API.
  if (!selectedDay && isTrackceoConfigured()) {
    try {
      const [live, availableDays] = await Promise.all([
        getLiveDashboard(),
        loadAvailableDays().catch(() => [] as string[])
      ]);
      // Dias do histórico continuam disponíveis para consulta e análises.
      return { ...live, availableDays, selectedDay: null };
    } catch {
      // Open API indisponível: segue para o histórico.
    }
  }

  const imported = await withSpeedingAlerts(await loadRouteDashboard(selectedDay));
  if (imported) return { ...imported, liveAvailable: isTrackceoConfigured() };

  if (isTrackceoConfigured()) {
    try {
      return await getLiveDashboard();
    } catch {
      // Conta sem Open API / falha de autenticação.
    }
  }

  return demoDashboard;
}

/** Quanto quem abriu um veículo espera pela TrackCEO antes de receber um aviso. */
const OPEN_VEHICLE_MS = 12_000;

const lastNightCache = new Map<string, Promise<Array<{ imei: string; segments: Parameters<typeof lastKnownBefore>[0] }>>>();

/** Última posição do aparelho na véspera, pelo histórico guardado; null se não há. */
async function lastNightOf(imei: string, day: string) {
  const previous = new Date(Date.parse(`${day}T12:00:00-03:00`) - 86_400_000).toISOString().slice(0, 10);
  let file = lastNightCache.get(previous);
  if (!file) {
    file = store
      .getBytes(`history/${previous}.json`)
      .then((bytes) => (bytes ? ((JSON.parse(new TextDecoder().decode(bytes)) as { vehicles?: never[] }).vehicles ?? []) : []))
      .catch(() => []);
    lastNightCache.clear();
    lastNightCache.set(previous, file);
  }
  const vehicle = (await file).find((item) => item.imei === imei);
  return vehicle ? lastKnownBefore(vehicle.segments, day) : null;
}

function failure(error: unknown, label: string, status = 502) {
  const message = error instanceof Error ? error.message : "Falha desconhecida.";
  return json({ error: label, detail: message }, status);
}

/**
 * Caminho da API. No Vercel a função recebe o endereço reescrito: se o caminho original não vier
 * no `pathname`, ele vem em `x-vercel-original-path` ou no parâmetro `path`.
 */
export function apiPathname(request: Request) {
  const url = new URL(request.url);
  if (url.pathname.startsWith("/api/") && url.pathname !== "/api/server") return url.pathname;
  const original = request.headers.get("x-vercel-original-path") || request.headers.get("x-invoke-path");
  if (original?.startsWith("/api/")) return original.split("?")[0];
  const param = url.searchParams.get("path");
  if (param) return `/api/${param.replace(/^\/+/, "")}`;
  return url.pathname;
}

function clientOf(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
}

function isSecure(request: Request) {
  return onVercel || new URL(request.url).protocol === "https:";
}

const UPLOAD_PART_PREFIX = "imports/_upload/";
const MAX_UPLOAD_PARTS = 12;

async function handleFuelUpload(request: Request, url: URL) {
  const id = (url.searchParams.get("id") ?? "").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 40);
  const part = Number(url.searchParams.get("part"));
  const total = Number(url.searchParams.get("total"));
  if (!id || !Number.isInteger(part) || !Number.isInteger(total) || part < 1 || part > total || total > MAX_UPLOAD_PARTS) {
    return json({ error: "Envio inválido." }, 400);
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length) return json({ error: "Arquivo vazio." }, 400);
  await store.putBytes(`${UPLOAD_PART_PREFIX}${id}/${String(part).padStart(3, "0")}`, bytes, "application/octet-stream");
  if (part < total) return json({ ok: true, received: part, total });

  // Última parte: monta, confere se é a planilha de abastecimentos e publica.
  const chunks: Uint8Array[] = [];
  for (let index = 1; index <= total; index += 1) {
    const piece = await store.getBytes(`${UPLOAD_PART_PREFIX}${id}/${String(index).padStart(3, "0")}`);
    if (!piece) return json({ error: `Faltou a parte ${index} do envio.` }, 400);
    chunks.push(piece);
  }
  const whole = new Uint8Array(chunks.reduce((sum, piece) => sum + piece.length, 0));
  let offset = 0;
  for (const piece of chunks) {
    whole.set(piece, offset);
    offset += piece.length;
  }
  for (let index = 1; index <= total; index += 1) {
    await store.del(`${UPLOAD_PART_PREFIX}${id}/${String(index).padStart(3, "0")}`);
  }

  try {
    const workbook = XLSX.read(Buffer.from(whole), { type: "buffer" });
    const sheetName = workbook.SheetNames.find((name) => /transa/i.test(name)) ?? workbook.SheetNames[0];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName], { defval: null });
    const first = rows[0] ?? {};
    const missing = ["PLACA", "DATA TRANSACAO", "LITROS"].filter((column) => !(column in first));
    if (!rows.length || missing.length) {
      return json({ error: `Planilha de abastecimentos inválida: falta a coluna ${missing.join(", ") || "de dados"}.` }, 400);
    }
  } catch {
    return json({ error: "O arquivo não é uma planilha do Excel." }, 400);
  }
  await store.putBytes(FUEL_REFILLS_KEY, whole, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  const stats = await fuelRefillStats();
  return json({ ok: true, transactions: stats.count, plates: stats.plates, days: stats.days.length });
}

/**
 * Programação de hoje de uma equipe para o tablet dela. Chave própria: não usa nem abre a sessão do painel.
 * A origem autorizada é a do aplicativo, e vai também nos erros, para o tablet conseguir ler a resposta.
 */
async function handleTablet(request: Request, url: URL): Promise<Response> {
  const cors = {
    "Access-Control-Allow-Origin": process.env.TABLET_ORIGIN || "https://operacao.cgbengenharia.app",
    "Access-Control-Allow-Headers": "Authorization",
    "Access-Control-Allow-Methods": "GET, OPTIONS"
  };
  const reply = (data: unknown, status = 200) => json(data, status, cors);

  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...headers, ...cors } });
  if (request.method !== "GET") return reply({ error: "Método não permitido." }, 405);
  if (!tabletKeyConfigured()) return reply({ error: "Acesso do tablet não configurado." }, 503);
  if (!tabletKeyMatches(request)) {
    // Os tablets podem sair pela mesma rede: o limite barra quem erra a chave, nunca quem acerta.
    const client = `tablet:${clientOf(request)}`;
    if (!loginAllowed(client)) return reply({ error: "Muitas tentativas. Aguarde um minuto." }, 429);
    recordLoginFailure(client);
    return reply({ error: "Não autorizado." }, 401);
  }
  const equipe = (url.searchParams.get("equipe") ?? "").trim();
  if (!normalizeKey(equipe) || equipe.length > 40) return reply({ error: "Informe a equipe." }, 400);
  if (!isSgpoConfigured()) return reply({ error: "Programação não configurada." }, 503);
  try {
    return reply(await programacaoDaEquipe(equipe));
  } catch {
    return reply({ error: "Não foi possível ler a programação." }, 502);
  }
}

/**
 * Atende as rotas `/api/*`. Devolve `null` para qualquer outro caminho (o servidor local serve a
 * interface por conta própria; no Vercel só `/api/*` chega aqui).
 */
export async function handle(request: Request): Promise<Response | null> {
  const response = await route(request);
  return response && packLarge(request, response);
}

async function route(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const pathname = apiPathname(request);
  if (!pathname.startsWith("/api/")) return null;

  if (pathname === "/api/tablet/programacao") return handleTablet(request, url);

  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });

  if (pathname === "/api/health") return json({ ok: true, time: Date.now() });

  // --- Rotina agendada do Vercel: autentica por CRON_SECRET, não por cookie ---------------
  if (pathname === "/api/cron/sync") {
    // Localmente o processo contínuo já faz esse trabalho; duas rotinas juntas se atropelariam.
    if (!onVercel) return json({ skipped: "A rotina agendada só roda no Vercel." });
    const secret = process.env.CRON_SECRET;
    if (!secret) return json({ error: "CRON_SECRET não configurado." }, 503);
    if (request.headers.get("authorization") !== `Bearer ${secret}`) return json({ error: "Não autorizado." }, 401);
    // SGPO e Ticket Log: leves e independentes da TrackCEO; uma falha aqui não derruba a rodada.
    const [sgpo, fuel] = await Promise.all([
      syncSgpo().catch((error): { skipped?: string; fetched?: number; error?: string } => ({ error: error instanceof Error ? error.message : "Falha ao consultar o SGPO." })),
      syncFuelApi().catch((error): FuelSyncResult => ({ error: error instanceof Error ? error.message : "Falha ao consultar a Ticket Log." }))
    ]);
    try {
      return json({ ...(await runSyncSlice(Number(process.env.CRON_BUDGET_MS) || 240_000)), sgpo, fuel });
    } catch (error) {
      return failure(error, "A rodada de sincronização falhou.", 500);
    }
  }

  // --- Login -------------------------------------------------------------------------------
  if (pathname === "/api/auth/session") {
    return json({ required: authRequired(), configured: authConfigured(), authenticated: await isAuthenticated(request) });
  }
  if (pathname === "/api/auth/login" && request.method === "POST") {
    if (!authConfigured()) return json({ error: "Acesso não configurado: defina APP_PASSWORD." }, 503);
    const client = clientOf(request);
    if (!loginAllowed(client)) return json({ error: "Muitas tentativas. Aguarde um minuto." }, 429);
    let candidate = "";
    try {
      candidate = String(((await request.json()) as { password?: string }).password ?? "");
    } catch {
      return json({ error: "Informe a senha." }, 400);
    }
    if (!passwordMatches(candidate)) {
      recordLoginFailure(client);
      await new Promise((resolve) => setTimeout(resolve, 400));
      return json({ error: "Senha incorreta." }, 401);
    }
    clearLoginFailures(client);
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(await createSessionToken(), isSecure(request)) });
  }
  if (pathname === "/api/auth/logout" && request.method === "POST") {
    return json({ ok: true }, 200, { "Set-Cookie": clearedSessionCookie(isSecure(request)) });
  }

  // --- Tudo o mais exige sessão ----------------------------------------------------------
  if (!(await isAuthenticated(request))) {
    return json({ error: "Faça login para continuar.", loginRequired: true }, 401);
  }

  if (pathname === "/api/dashboard") {
    try {
      return json(await getPreferredDashboard(url.searchParams.get("day")));
    } catch (error) {
      return failure(error, "Não foi possível montar o painel.");
    }
  }

  // Checklists da frota (CGB Frota): situação por placa no dia e o checklist completo.
  if (pathname === "/api/checklists" && request.method === "GET") {
    const asked = url.searchParams.get("day");
    const day = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
    try {
      return json(await checklistSource.day(day));
    } catch (error) {
      return failure(error, "Não foi possível ler os checklists.");
    }
  }
  // Documentos e preventiva de um carro, do CGB Frota.
  if (pathname === "/api/frota-situacao" && request.method === "GET") {
    const plate = url.searchParams.get("placa") ?? "";
    if (!isPlate(plate)) return json({ error: "Informe a placa." }, 400);
    const source = await careSource.of(plate);
    return json({ care: source && careOf(source, new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)) });
  }

  // Arquivos dos documentos de um carro: a lista (sem o endereço de origem) e cada arquivo, para ver ou baixar.
  if (pathname === "/api/frota-documentos" && request.method === "GET") {
    const plate = url.searchParams.get("placa") ?? "";
    if (!isPlate(plate)) return json({ error: "Informe a placa." }, 400);
    const found = await documentSource.of(plate);
    if (!found) return json({ documents: null });
    const documents = found.map(({ type, title, due, created, file }) => ({ type, title, due, created, file }));
    return json({ documents: careOf({ documents, preventive: null, schedule: null, km: null }, new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)).documents });
  }
  if (pathname === "/api/frota-documentos/arquivo" && request.method === "GET") {
    const plate = url.searchParams.get("placa") ?? "";
    if (!isPlate(plate)) return json({ error: "Informe a placa." }, 400);
    return documentFile(documentSource, plate, url.searchParams.get("id") ?? "", url.searchParams.get("baixar") === "1");
  }

  // Checklists dos últimos dias, de cada carro que rodou: quem está sem hoje e quem mais repete.
  if (pathname === "/api/checklists/periodo" && request.method === "GET") {
    if (!checklistSource.configured()) return json({ configured: false, days: [], failed: [], rows: [] });
    try {
      const period = await checklistPeriod(Number(url.searchParams.get("days")) === 14 ? 14 : 7, {
        days: getRouteAvailableDays,
        history: async (day) => (await getPreferredDashboard(day)).vehicles,
        live: async () => {
          const dashboard = isTrackceoConfigured() ? await getPreferredDashboard() : null;
          return dashboard?.source === "trackceo" ? dashboard.vehicles : null;
        },
        checklists: (day) => checklistSource.day(day)
      });
      return json({ configured: true, ...period });
    } catch (error) {
      return failure(error, "Não foi possível juntar os checklists do período.");
    }
  }
  // Idas à oficina por defeito, com o que os checklists dos 3 dias antes diziam.
  if (pathname === "/api/checklists/oficina" && request.method === "GET") {
    if (!checklistSource.configured()) return json({ repairs: [], failed: 0 });
    try {
      return json(
        await checklistRepairs(Number(url.searchParams.get("days")) === 14 ? 14 : 7, {
          days: loadAvailableDays,
          fleet: () => getPreferredDashboard().then((dashboard) => dashboard.vehicles, () => []),
          orders: () => workshopSource.orders(),
          checklists: (day) => checklistSource.day(day),
          problem: (id) => checklistSource.problem(id)
        })
      );
    } catch (error) {
      return failure(error, "Não foi possível cruzar a oficina com os checklists.");
    }
  }
  if (pathname === "/api/checklists/detalhe" && request.method === "GET") {
    const id = url.searchParams.get("id") ?? "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return json({ error: "Checklist inválido." }, 400);
    try {
      const detail = await checklistSource.detail(id);
      return detail ? json(detail) : json({ error: "Checklist não encontrado." }, 404);
    } catch (error) {
      return failure(error, "Não foi possível abrir o checklist.");
    }
  }

  if (pathname === "/api/equipes/controle") {
    if (request.method === "POST") {
      let body: { plate?: unknown; plates?: unknown; changes?: unknown };
      try {
        body = (await request.json()) as { plate?: unknown; plates?: unknown; changes?: unknown };
      } catch {
        return json({ error: "Envie a placa e os campos alterados." }, 400);
      }
      // `plates`: a mesma mudança em vários carros (a gerência de um coordenador).
      const plates = Array.isArray(body.plates) ? body.plates : [body.plate];
      if (!plates.every((plate): plate is string => typeof plate === "string") || plates.length > 500 || !body.changes || typeof body.changes !== "object" || Array.isArray(body.changes)) {
        return json({ error: "Envie a placa e os campos alterados." }, 400);
      }
      try {
        await saveManyChanges(plates, body.changes as Changes);
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Não foi possível salvar." }, 400);
      }
    }
    try {
      const [dashboard, overrides] = await Promise.all([getSheetDashboard(null), loadOverrides({ fresh: true })]);
      const rows = buildRows(dashboard, overrides);
      // Sem o SGPO, a página continua servindo para editar o cadastro.
      const vehicles = applyOverrides(dashboard, overrides).vehicles.map((vehicle) => ({ ...planVehicle(vehicle), plate: vehicle.plate }));
      const planned = isSgpoConfigured() ? await loadPlannedWithoutVehicle(vehicles).catch(() => []) : [];
      return json({ rows, planned });
    } catch (error) {
      return failure(error, "Não foi possível ler o cadastro das equipes.");
    }
  }

  // Orientações escritas nos alertas, por carro: todos que entram no Pegasus veem as mesmas.
  if (pathname === "/api/orientacoes") {
    if (request.method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = ((await request.json()) ?? {}) as Record<string, unknown>;
      } catch {
        return json({ error: "Envie a placa e a orientação." }, 400);
      }
      try {
        if (body.importar) return json({ saved: await importOrientations(body.importar) });
        // A listagem do armazenamento pode demorar a refletir o que acabou de mudar: a resposta já conta com a mudança.
        if (body.apagar) {
          await removeOrientation(body.placa, body.apagar);
          return json({ notes: (await listOrientations(body.placa)).filter((note) => note.id !== body.apagar) });
        }
        const saved = await addOrientation({ plate: body.placa, note: body.nota, slice: body.origem });
        return json({ notes: [saved, ...(await listOrientations(body.placa)).filter((note) => note.id !== saved.id)] });
      } catch (error) {
        if (error instanceof InvalidOrientation) return json({ error: error.message }, 400);
        return failure(error, "Não foi possível salvar agora. Tente de novo.");
      }
    }
    try {
      return json({ notes: await listOrientations(url.searchParams.get("placa")) });
    } catch (error) {
      if (error instanceof InvalidOrientation) return json({ error: error.message }, 400);
      return failure(error, "Não foi possível ler as orientações.");
    }
  }

  if (pathname === "/api/fuel-refills") {
    try {
      const day = url.searchParams.get("day");
      const from = url.searchParams.get("from");
      const to = url.searchParams.get("to");
      const plate = url.searchParams.get("plate");
      const refills = plate
        ? await getFuelRefillsForPlateDay(plate, day)
        : from && to
          ? await getFuelRefillsForRange(from, to)
          : // O histórico só tem dia fechado, e o dia de hoje não espera por ele.
            day && day < brtDay(0)
            ? await locateRefills(await getFuelRefillsForDay(day))
            : await getFuelRefillsForDay(day);
      const stats = await fuelRefillStats();
      return json({
        refills,
        count: refills.length,
        availableDays: stats.days,
        totalTransactions: stats.count,
        totalPlates: stats.plates,
        totalStations: stats.stations
      });
    } catch (error) {
      return failure(error, "Não foi possível ler abastecimentos.");
    }
  }

  if (pathname === "/api/fuel/upload" && request.method === "POST") {
    try {
      return await handleFuelUpload(request, url);
    } catch (error) {
      return failure(error, "Não foi possível guardar o arquivo.", 500);
    }
  }

  if (pathname === "/api/analytics") {
    try {
      const from = url.searchParams.get("from");
      const to = url.searchParams.get("to");
      if (!from || !to) return json({ error: "Informe from e to (YYYY-MM-DD)." }, 400);
      const analytics = await buildRangeAnalytics(from, to);
      if (!analytics) return json({ error: "Sem dados de percurso para o período." }, 404);
      const probe = await loadRouteDashboard(null);
      return json({
        ...analytics,
        availableDays: probe?.availableDays ?? analytics.days,
        availableMonths: listAvailableMonths(probe?.availableDays ?? [])
      });
    } catch (error) {
      return failure(error, "Não foi possível agregar o período.");
    }
  }

  if (pathname === "/api/fuel-stations") {
    const [west, south, east, north] = ["west", "south", "east", "north"].map((key) => Number(url.searchParams.get(key)));
    if (![west, south, east, north].every(Number.isFinite)) return json({ error: "Informe west, south, east e north." }, 400);
    try {
      const stations = await fetchFuelStations({ west, south, east, north });
      return json({ stations, count: stations.length });
    } catch (error) {
      return failure(error, "Não foi possível consultar postos.");
    }
  }

  if (pathname === "/api/hotels") {
    const [west, south, east, north] = ["west", "south", "east", "north"].map((key) => Number(url.searchParams.get(key)));
    if (![west, south, east, north].every(Number.isFinite)) return json({ error: "Informe west, south, east e north." }, 400);
    const probes = (url.searchParams.get("probes") ?? "")
      .split(";")
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => {
        const [lat, lng] = item.split(",").map(Number);
        return { latitude: lat, longitude: lng };
      })
      .filter((point) => Number.isFinite(point.latitude) && Number.isFinite(point.longitude))
      .slice(0, 6);
    try {
      const hotels = await fetchHotels({ west, south, east, north }, probes);
      return json({ hotels, count: hotels.length });
    } catch (error) {
      return failure(error, "Não foi possível consultar hotéis.");
    }
  }

  // Hotéis e lugares de alimentação das equipes, para dar nome às paradas.
  if (pathname === "/api/lugares" && request.method === "GET") return json({ places: await teamPlaces() });

  if (pathname === "/api/sync/status") {
    const [trackceo, ticketlog] = await Promise.all([readTrackceoSyncStatus(), readTicketlogSyncStatus()]);
    return json({ ...trackceo, trackceo, ticketlog });
  }
  if (pathname === "/api/sync/trackceo" && request.method === "POST") return json(await startTrackceoSync("manual"));
  if (pathname === "/api/sync/ticketlog" && request.method === "POST") return json(await startTicketlogSync("manual"));

  if (pathname === "/api/sync/ticketlog/access" && request.method === "POST") {
    try {
      const body = (await request.json()) as { user?: string; password?: string };
      return json(await saveTicketlogAccess(body.user ?? "", body.password ?? ""));
    } catch (error) {
      return failure(error, error instanceof Error ? error.message : "Não foi possível guardar o acesso.", 400);
    }
  }
  if (pathname === "/api/sync/ticketlog/otp" && request.method === "POST") {
    try {
      const body = (await request.json()) as { code?: string };
      return json(await submitTicketlogOtp(body.code ?? ""));
    } catch (error) {
      return failure(error, error instanceof Error ? error.message : "Não foi possível enviar o código.", 400);
    }
  }

  if (pathname === "/api/imports/status") {
    const [route, days, pending] = await Promise.all([loadRouteDashboard(null), getRouteAvailableDays(), pendingHistoryDays()]);
    const lastDay = days[days.length - 1];
    return json({
      route: route
        ? { available: true, vehicles: route.vehicles.length, alerts: route.alerts.length, days: days.length, source: "api" }
        : { available: false, pendingDays: pending.length },
      excessSpeed: lastDay
        ? { available: true, alerts: (await speedingAlertsForDay(lastDay)).length, limitKmh: SPEED_LIMIT_KMH, source: "api" }
        : { available: false }
    });
  }

  if (pathname === "/api/mileage") {
    if (!isTrackceoConfigured()) return json({ days: [], vehicles: [] });
    try {
      return json(await getReconciledMileage(Number(url.searchParams.get("days") ?? 7)));
    } catch (error) {
      return failure(error, "Não foi possível consultar a quilometragem.");
    }
  }

  if (pathname === "/api/vehicle-day") {
    const imei = url.searchParams.get("imei");
    if (!imei) return json({ error: "Informe o IMEI." }, 400);
    const day = url.searchParams.get("day");
    // Veículo ao vivo (IMEI completo) sem dia escolhido: percurso de hoje. Com `stored=1`, só o que a tarefa
    // agendada já baixou; sem ele, direto da Open API, com prazo, porque há alguém esperando na tela.
    if (!day && isTrackceoConfigured() && /^\d{14,16}$/.test(imei)) {
      const answer = async (live: ReturnType<typeof describeDay>, savedAt: number, gpsAt: number) =>
        json({ ...live, stops: markMorningArrival(live.stops, live.day, await lastNightOf(imei, live.day)), savedAt, gpsAt });
      if (url.searchParams.get("stored")) {
        const stored = await storedTodayTrace(imei);
        return stored ? answer(describeDay(stored.day, stored.route), stored.savedAt, stored.gpsAt) : json(null);
      }
      try {
        const live = await getLiveVehicleDay(imei, Date.now() + OPEN_VEHICLE_MS);
        return await answer(live, Date.now(), live.route[live.route.length - 1]?.timestamp ?? 0);
      } catch (error) {
        return failure(error, "A TrackCEO não respondeu a tempo.", 503);
      }
    }
    const trace = await getVehicleDayTrace(imei, day);
    if (!trace) return json({ error: "Percurso não encontrado para o dia." }, 404);
    // "Comparar dias" também precisa saber onde a equipe costuma dormir, o que os dias escolhidos não dizem.
    if (!url.searchParams.get("sleeps")) return json(trace);
    const [sleeps, orders] = await Promise.all([vehicleSleeps(imei), workshopSource.orders()]);
    return json({ ...trace, sleeps, workshop: trace.day ? ordersForDay(orders.get(plateKey(trace.plate)) ?? [], trace.day, trace.distanceKm) : [] });
  }

  // Ponto real da equipe, do Gerenciador de Equipes, e a SI de cada dia, do SGPO. As chaves ficam no servidor.
  const teamReader = { "/api/ponto-equipe": pontoDaEquipe, "/api/ponto-pessoas": fetchPontoPessoas, "/api/si-equipe": siDaEquipe, "/api/equipe-dias": fetchEquipeDias }[pathname];
  if (teamReader && request.method === "GET") {
    const prefix = (url.searchParams.get("prefixo") ?? "").trim();
    const from = url.searchParams.get("de") ?? "";
    const to = url.searchParams.get("ate") ?? "";
    const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`));
    const span = (Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000;
    if (!/^[\w.\- ]{1,40}$/.test(prefix) || !isDay(from) || !isDay(to) || span < 0 || span >= (pathname === "/api/si-equipe" ? 62 : pathname === "/api/equipe-dias" ? 7 : 45)) {
      return json({ error: "Informe prefixo, de e ate (AAAA-MM-DD, no máximo 45 dias; 62 para a SI e 7 para a escala)." }, 400);
    }
    return json(await teamReader(prefix, from, to));
  }

  // Ranking da frota: equipes que voltaram à mesma região em dias seguidos.
  if (pathname === "/api/repeticao" && request.method === "GET") {
    const asked = Number(url.searchParams.get("days"));
    const count = [3, 5, 7, 14].includes(asked) ? asked : 7;
    try {
      const ranking = await repetitionRanking(count);
      return json(ranking ?? { days: [], rows: [] });
    } catch (error) {
      return failure(error, "Não foi possível montar o ranking de repetição.");
    }
  }

  if (pathname === "/api/playback") {
    const imei = url.searchParams.get("imei");
    if (!imei) return json({ error: "Informe o IMEI." }, 400);

    const day = url.searchParams.get("day");
    const importedRoute = await getRoutePlayback(imei, day);
    if (importedRoute.length) return json({ route: importedRoute });

    const dashboard = await getPreferredDashboard();
    const localRoute = dashboard.vehicles.find((vehicle) => vehicle.imei === imei || vehicle.id === imei)?.route ?? [];
    if (localRoute.length) return json({ route: localRoute });

    if (!isTrackceoConfigured()) return json({ route: demoPlayback(imei) });

    const end = Number(url.searchParams.get("end")) || Math.floor(Date.now() / 1000);
    const begin = Number(url.searchParams.get("begin")) || end - 8 * 60 * 60;
    try {
      return json({ route: await getPlayback(imei, begin, end) });
    } catch (error) {
      return failure(error, "Não foi possível consultar o histórico.");
    }
  }

  if (pathname === "/api/geofences") {
    // Leitura das cercas da conta TrackCEO. Só o processo dono da API consulta (no Vercel, a tarefa agendada).
    if (!isApiOwner()) return json({ error: "Cercas são consultadas só pelo servidor dono da API." }, 503);
    try {
      const records = await fetchGeofenceRecords();
      if (records === null) return json({ error: "TrackCEO não configurada." }, 503);
      const items = records.map(parseGeofence);
      return json({
        count: items.length,
        circles: items.filter((item) => item.kind === "circle").length,
        polygons: items.filter((item) => item.kind === "polygon").length,
        unknown: items.filter((item) => item.kind === "unknown").length,
        items
      });
    } catch (error) {
      return failure(error, "Não foi possível ler as cercas da TrackCEO.");
    }
  }

  if (pathname === "/api/teams/status") {
    try {
      const [{ teams, updatedAt }, dashboard] = await Promise.all([loadTeams(), getPreferredDashboard()]);
      return json(buildTeamsStatus(dashboard.vehicles.map((vehicle) => ({ id: vehicle.id, name: vehicle.name })), teams, updatedAt));
    } catch (error) {
      return failure(error, "Não foi possível ler o cadastro de equipes.");
    }
  }

  if (pathname === "/api/teams" && request.method === "POST") {
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (!bytes.length) return json({ error: "Planilha vazia." }, 400);
    if (bytes.length > 4_000_000) return json({ error: "Planilha grande demais (limite de 4 MB)." }, 413);
    try {
      const dashboard = await getPreferredDashboard();
      return json(await importTeams(Buffer.from(bytes), dashboard.vehicles.map((vehicle) => ({ id: vehicle.id, name: vehicle.name }))));
    } catch (error) {
      // Planilha inválida: a mensagem nomeia a coluna que falta.
      return json({ error: error instanceof Error ? error.message : "Não foi possível ler a planilha." }, 400);
    }
  }

  if (pathname === "/api/frota/status") {
    try {
      return json(await fleetStatus(await getRawDashboard(null)));
    } catch (error) {
      return failure(error, "Não foi possível ler o cadastro de frota.");
    }
  }

  if (pathname === "/api/frota" && request.method === "POST") {
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (!bytes.length) return json({ error: "Planilha vazia." }, 400);
    if (bytes.length > 4_000_000) return json({ error: "Planilha grande demais (limite de 4 MB)." }, 413);
    try {
      return json(await importFleet(Buffer.from(bytes), await getRawDashboard(null)));
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Não foi possível ler a planilha de frota." }, 400);
    }
  }

  if (pathname === "/api/programacao") {
    const asked = url.searchParams.get("day");
    const today = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
    const day = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : today;
    if (!isSgpoConfigured()) {
      return json({ day, configured: false, updatedAt: null, stale: false, error: null, teams: [], unmatched: [] });
    }
    try {
      // Dia passado: veículos do histórico (ids do relatório); hoje e futuro: veículos ao vivo.
      const [{ items, meta }, dashboard, isSuspect] = await Promise.all([
        readDayPlan(day),
        getPreferredDashboard(day < today ? day : null),
        loadSuspectChecker(day)
      ]);
      const vehicles = dashboard.vehicles.map(planVehicle);
      return json(buildDayPlan(day, items, vehicles, meta, Date.now(), isSuspect));
    } catch (error) {
      return failure(error, "Não foi possível ler a programação.");
    }
  }

  // Programado x Realizado: cada obra dos últimos dias, se a equipe foi, a que horas chegou e quanto ficou.
  if (pathname === "/api/programado-realizado" && request.method === "GET") {
    if (!isSgpoConfigured()) return json({ configured: false, days: [], rows: [] });
    const count = Number(url.searchParams.get("days")) === 14 ? 14 : 7;
    try {
      const visits = await planVisits(count, {
        history: getPreferredDashboard,
        live: async () => {
          const dashboard = isTrackceoConfigured() ? await getPreferredDashboard() : null;
          return dashboard?.source === "trackceo" ? dashboard : null;
        },
        todayTraces: async (vehicles, day) => {
          const stored = await storedTodayTraces(vehicles.map((vehicle) => vehicle.imei));
          const traces = vehicles.map(async (vehicle) => {
            const trace = stored.get(vehicle.imei);
            if (!trace) return [];
            const { route, stops, distanceKm } = describeDay(trace.day, trace.route);
            return [[vehicle.id, { route, stops: markMorningArrival(stops, day, await lastNightOf(vehicle.imei, day)), distanceKm }] as const];
          });
          return new Map((await Promise.all(traces)).flat());
        }
      });
      return json({ configured: true, ...visits });
    } catch (error) {
      return failure(error, "Não foi possível comparar a programação com o percurso.");
    }
  }

  // Desvio da programação: locais do SGPO longe do trajeto do dia (trajeto completo no histórico).
  if (pathname === "/api/programacao/desvio") {
    const asked = url.searchParams.get("day");
    const today = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
    const day = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : today;
    if (!isSgpoConfigured()) return json({ day, configured: false, source: null, rows: [] });
    try {
      const [{ items, meta }, dashboard, isSuspect] = await Promise.all([
        readDayPlan(day),
        getPreferredDashboard(day < today ? day : null),
        loadSuspectChecker(day)
      ]);
      const plan = buildDayPlan(day, items, dashboard.vehicles.map(planVehicle), meta, Date.now(), isSuspect);
      const fullRoutes = dashboard.source === "import" ? await loadFullRoutes(day) : null;
      const rows = [];
      for (const team of plan.teams) {
        if (!team.vehicleId) continue;
        const vehicle = dashboard.vehicles.find((item) => item.id === team.vehicleId);
        if (!vehicle) continue;
        const full = fullRoutes?.get(vehicle.id);
        const deviation = planDeviation(full ?? vehicle.route, team.works);
        if (deviation.far > 0) {
          rows.push({ vehicleId: vehicle.id, name: vehicle.name, ...deviation, trajeto: full ? "completo" : "resumido" });
        }
      }
      rows.sort((x, y) => y.far - x.far || (y.maxMeters ?? 0) - (x.maxMeters ?? 0));
      return json({ day, configured: true, source: fullRoutes ? "completo" : "resumido", rows });
    } catch (error) {
      return failure(error, "Não foi possível calcular o desvio da programação.");
    }
  }

  if (pathname === "/api/sgpo/status") {
    const { meta } = await readDayPlan(new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10));
    return json({ configured: isSgpoConfigured(), lastSyncAt: meta.lastSyncAt, lastError: meta.lastError, updatedAt: meta.updatedAt });
  }

  return json({ error: "Rota não encontrada." }, 404);
}
