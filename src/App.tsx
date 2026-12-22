import { lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  AlertTriangle,
  BarChart3,
  BedDouble,
  Bell,
  BusFront,
  CarFront,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ChevronUp,
  Clock3,
  Download,
  Fuel,
  GitCompareArrows,
  LocateFixed,
  Map,
  Maximize2,
  Menu,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  Route,
  Satellite,
  Search,
  Settings,
  UserCog,
  Users,
  Warehouse,
  X,
  Car,
} from "lucide-react";
import {
  annotateStopsWithFuel,
  densestPoiCells,
  poiBoundsFromPoints
} from "./map/fuel";
import {
  annotateStopsWithRefills,
  normalizePlate,
  refillInsightsByPlate
} from "./map/fuel-refills";
import { buildFuelAudit, type FuelAudit } from "./map/fuel-audit";
import { vehicleMoved } from "./map/movement";
import { lunchKm, lunchTrips as computeLunchTrips } from "./map/lunch";
import { annotateStopsWithBases, BASES, nearestBase } from "./map/bases";
import { nearestHotel } from "./map/hotels";
import { hasPosition } from "./map/position";
import { formatWorkdayDuration, markWorkday } from "./map/workday";
import { GateLoader } from "./components/GateLoader";
import { SidebarCity } from "./components/SidebarCity";
import { ThemeToggle } from "./components/ThemeToggle";
import { LayerToggle, Segmented, Switch } from "./components/controls";
import { useTheme } from "./theme/useTheme";
import { annotateStopsWithPlan } from "./map/plan-stops";
import { syncErrorDetail } from "./map/sync-detail";
import { summaryPages } from "./map/summary-pages";
import { historyTimeline, numberStops, stopPeriod, type TimelineItem } from "./map/history-timeline";
import { lastSignal, markLastSignal, splitSilence, timelineEntries } from "./map/last-signal";
import { chooseKm } from "./map/travel";
import { signalAge } from "./map/signal-age";
import { currentPoint, playbackPoints, resumeFrom } from "./map/playback-points";
import { PlaybackPoints, ScrubMarks } from "./components/PlaybackPoints";
import { IDLE_TRACE, loadTrace, traceNotice, type DayTrace, type TraceState } from "./map/trace-load";
import { OdometerSuspects, type OdometerSuspect } from "./components/OdometerSuspects";
import { describeSelection, filterBySelection, toggleSelection } from "./map/group-selection";
import { liveAvailableFrom, nextSelection, vehicleTitle } from "./map/live-state";
import {
  applyTeamFilters,
  countRodaram,
  filterOptions,
  describeFilters,
  hasActiveFilters,
  NO_FILTERS,
  normalizeFilters,
  type TeamFilters
} from "./map/team-filter";
import { FilterBar } from "./components/operation/FilterBar";
import { CounterPills } from "./components/operation/CounterPills";
import { MapLegend } from "./components/operation/MapLegend";
import { countStates } from "./map/vehicle-groups";
import { SideMenu, type RankingSection } from "./components/operation/SideMenu";
import { readableRoute } from "./map/playback";
import { annotateStopsWithHotels } from "./map/hotels";
import type { BasemapId } from "./map/basemaps";
import {
  TimeAllocationDonut,
  type TimeSlice,
  type TimeSliceId
} from "./components/TimeAllocationDonut";
import { MileageStrip } from "./components/MileageStrip";
import { PlanList } from "./components/PlanList";
import { TeamControlPage } from "./components/TeamControlPage";
import { FuelUpload } from "./components/FuelUpload";
import { TeamsUpload } from "./components/TeamsUpload";
import { FleetUpload } from "./components/FleetUpload";
import { TeamTree } from "./components/TeamTree";
import { ChecklistButton, ChecklistDot, useChecklistDay } from "./components/Checklist";
import { RepetitionRanking } from "./components/RepetitionRanking";
import {
  CompareModal,
  ComparePanel,
  compareLayers,
  useDayCompare,
  useHiddenDays,
  type CompareSelection,
  type CompareVehicleOption
} from "./components/DayCompare";
import { readViewState, writeViewState } from "./map/view-state";
import { ALL_STATUS_IDS, isAllStatusSelected, type StatusId } from "./map/status-filter";
import { distanceToRouteMeters } from "./map/plan-deviation";
import { filterMotos } from "./map/vehicle-type";
import { isTat } from "./map/team-groups";
import { filterOptionalGroups } from "./map/team-groups";
import { StatusFilterMenu } from "./components/StatusFilterMenu";
import { AuthContext } from "./auth/AuthGate";
import type {
  AlertSeverity,
  Coordinate,
  DashboardData,
  DayPlan,
  FuelRefill,
  FuelStation,
  Hotel,
  StopPoint,
  Vehicle,
  VehicleStatus
} from "./types";

const OperationsMap = lazy(() =>
  import("./components/OperationsMap").then((module) => ({
    default: module.OperationsMap
  }))
);

const EMPTY_DAYS: string[] = [];

interface TrackceoSyncStatus {
  configured: boolean;
  running: boolean;
  state: "idle" | "running" | "ok" | "error";
  message: string;
  finishedAt: number | null;
  finishedLabel: string | null;
}

interface TicketlogSyncStatus {
  configured: boolean;
  needsAccess: boolean;
  needsOtp: boolean;
  running: boolean;
  state: "idle" | "running" | "otp" | "ok" | "error";
  message: string;
  finishedLabel: string | null;
  transactions: number | null;
  manualUpload?: boolean;
}

const EMPTY_DATA: DashboardData = {
  source: "demo",
  generatedAt: 0,
  vehicles: [],
  alerts: [],
  availableDays: EMPTY_DAYS
};

const statusLabels: Record<VehicleStatus, string> = {
  moving: "Em movimento",
  stopped: "Parado",
  service: "Em atendimento",
  offline: "Sem comunicação"
};

function hasUsefulDriver(driver: string | null | undefined) {
  if (!driver) return false;
  const value = driver.trim().toLocaleLowerCase("pt-BR");
  return Boolean(value) && value !== "não informado" && value !== "nao informado" && value !== "-";
}

function vehicleSubtitle(plate: string, driver: string | null | undefined) {
  return hasUsefulDriver(driver) ? `${plate} · ${driver}` : plate;
}

function relativeTime(timestamp: number) {
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return "agora";
  if (minutes === 1) return "há 1 min";
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `há ${hours} h`;
  const days = Math.round(hours / 24);
  if (days < 45) return `há ${days} dias`;
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short"
  }).format(timestamp);
}

const NO_BASES: typeof BASES = [];
const NO_VEHICLES: Vehicle[] = [];

/** Há quanto tempo foi o sinal, com os minutos: "há 1h38". */
function sinceSignal(timestamp: number) {
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60_000));
  return minutes < 60 ? relativeTime(timestamp) : `há ${formatWorkdayDuration(minutes)}`;
}

function formatClock(timestamp: number) {
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(timestamp);
}

function formatEventTime(timestamp: number) {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "—";
  const date = new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit"
  }).format(timestamp);
  const time = new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit"
  }).format(timestamp);
  return `${date} · ${time}`;
}

function formatDayLabel(day: string | null | undefined) {
  if (!day) return "Período";
  const stamp = Date.parse(`${day}T12:00:00-03:00`);
  if (!Number.isFinite(stamp)) return day;
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "short"
  }).format(stamp);
}

function formatMonthLabel(monthId: string | null | undefined) {
  if (!monthId) return "Mês";
  const stamp = Date.parse(`${monthId}-15T12:00:00-03:00`);
  if (!Number.isFinite(stamp)) return monthId;
  return new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric"
  }).format(stamp);
}

function formatPeriodLabel(from: string | null, to: string | null) {
  if (!from || !to) return "Período";
  if (from === to) return formatDayLabel(from);
  return `${formatDayLabel(from)} → ${formatDayLabel(to)}`;
}

type AnalysisScope = "day" | "range" | "month";
type AlertsInsightView =
  | "todos"
  | "deslocamento"
  | "postos"
  | "hoteis"
  | "paradas"
  | "semParada"
  | "postoSemCartao"
  | "consumo"
  | "hodometro"
  | "jornada"
  | "menosProdutivas"
  | "foraDoCampo"
  | "repeticao";
const TEAM_FILTERS_KEY = "pegasus.teamFilters";

function loadTeamFilters(): TeamFilters {
  try {
    const raw = JSON.parse(localStorage.getItem(TEAM_FILTERS_KEY) ?? "null") as Partial<TeamFilters> | null;
    if (!raw || typeof raw !== "object") return NO_FILTERS;
    const text = (value: unknown) => (typeof value === "string" && value ? value : null);
    return {
      gerencia: text(raw.gerencia),
      coordenador: text(raw.coordenador),
      supervisor: text(raw.supervisor),
      tipoVeiculo: text(raw.tipoVeiculo)
    };
  } catch {
    return NO_FILTERS;
  }
}

type DayRankRow = {
  vehicleId: string;
  name: string;
  plate: string;
  fuelPlace: string;
  hotelPlace: string;
  basePlace: string;
  fuelMinutes: number;
  hotelMinutes: number;
  baseMinutes: number;
  fieldMinutes: number;
  movingMinutes: number;
  observedMinutes: number;
  distanceKm: number;
  fuelStops: number;
  hotelStops: number;
};

type AnalyticsEventRow = {
  day: string;
  placeName: string;
  arrivedAt: number;
  departedAt: number;
  durationMinutes: number;
  countedMinutes?: number;
  liters?: number;
  latitude?: number;
  longitude?: number;
  kind?: "stop" | "refill" | "moving-day" | "shift" | "odometer";
};

type StopInsightRow = {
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

type RangeAnalyticsPayload = {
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
    liters: number;
    spend: number;
    refillCount: number;
    fuelTeams: number;
    hotelTeams: number;
  };
  deslocamento?: StopInsightRow[];
  postos: StopInsightRow[];
  hoteis: StopInsightRow[];
  paradas: StopInsightRow[];
  menosProdutivas?: StopInsightRow[];
  audit?: FuelAudit;
  placesReady?: boolean;
  availableMonths?: Array<{
    id: string;
    label: string;
    from: string;
    to: string;
    dayCount: number;
  }>;
};

function mergeOutsideField(postos: StopInsightRow[], hoteis: StopInsightRow[]): StopInsightRow[] {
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
          ? `${(row.totalMinutes / 60).toFixed(1)} h`
          : `${Math.round(row.totalMinutes)} min`,
      events: [...(row.events ?? [])].sort((a, b) => b.arrivedAt - a.arrivedAt)
    }))
    .sort((a, b) => b.totalMinutes - a.totalMinutes || b.durationMinutes - a.durationMinutes);
}

function stayMinutes(stop: StopPoint) {
  return Math.max(stop.stayMinutes ?? stop.durationMinutes, 0);
}

function eventFromStop(stop: StopPoint, day: string, placeName: string): AnalyticsEventRow {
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

function insightVehicleLabel(plate: string, name: string) {
  const team = name.trim();
  if (!team) return plate;
  if (team.toUpperCase().startsWith(plate.toUpperCase())) return team;
  return `${plate} · ${team}`;
}

function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows
    .map((row) =>
      row
        .map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`)
        .join(";")
    )
    .join("\n");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

type OrientationNote = {
  id: string;
  vehicleId: string;
  plate: string;
  slice: AlertsInsightView;
  note: string;
  createdAt: number;
};

const ORIENTATION_KEY = "pegasus-orientations";

function loadOrientations(): OrientationNote[] {
  try {
    const raw = localStorage.getItem(ORIENTATION_KEY);
    const parsed = raw ? (JSON.parse(raw) as OrientationNote[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatNumber(value: number, digits = 0) {
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  }).format(value);
}

function formatDurationMinutes(minutes: number) {
  if (!Number.isFinite(minutes) || minutes <= 0) return "0 min";
  if (minutes >= 60) {
    const hours = minutes / 60;
    return `${hours >= 10 ? hours.toFixed(0) : hours.toFixed(1)} h`;
  }
  return `${Math.round(minutes)} min`;
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0
  }).format(value);
}

function estimateMovingMinutes(
  route: Coordinate[],
  stops: StopPoint[],
  reported?: number
) {
  if (typeof reported === "number" && Number.isFinite(reported) && reported > 0) {
    return Math.round(reported);
  }
  if (route.length < 2) return 0;
  const start = route[0]?.timestamp ?? 0;
  const end = route[route.length - 1]?.timestamp ?? 0;
  const spanMinutes = (end - start) / 60_000;
  if (!Number.isFinite(spanMinutes) || spanMinutes <= 0) return 0;
  const parked = stops
    .filter((stop) => stop.kind === "stop")
    .reduce((sum, stop) => sum + Math.max(0, stop.durationMinutes), 0);
  return Math.max(0, Math.round(spanMinutes - parked));
}

export default function App() {
  const [data, setData] = useState<DashboardData>(EMPTY_DATA);
  const [initialView] = useState(() =>
    readViewState(typeof window === "undefined" ? undefined : window.localStorage)
  );
  const [selectedId, setSelectedId] = useState<string | null>(initialView.selectedId);
  // Comparação de dias da mesma equipe; fica guardada com a visão para voltar ao recarregar.
  const [compare, setCompare] = useState<CompareSelection | null>(initialView.compare);
  const [statusFilters, setStatusFilters] = useState<StatusId[]>(initialView.statusFilters);
  const [includeMotos, setIncludeMotos] = useState(initialView.includeMotos);
  const [includeGroups, setIncludeGroups] = useState<Array<"FROTA" | "TRANSPORTE" | "RESERVA" | "OUTROS">>(initialView.includeGroups);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<TrackceoSyncStatus | null>(null);
  const auth = useContext(AuthContext);
  const [fuelSync, setFuelSync] = useState<TicketlogSyncStatus | null>(null);
  const [fuelSyncTick, setFuelSyncTick] = useState(0);
  const [souLogUser, setSouLogUser] = useState("");
  const [souLogPassword, setSouLogPassword] = useState("");
  const [souLogCode, setSouLogCode] = useState("");
  const [souLogBusy, setSouLogBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(
    () => initialView.sidebarOpen ?? !window.matchMedia("(max-width: 820px)").matches
  );
  const [teamPanelOpen, setTeamPanelOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<
    "operacao" | "equipes" | "controle" | "historico" | "analises" | "alertas" | "configuracoes"
  >(initialView.page);
  const [alertSeverityFilter, setAlertSeverityFilter] = useState<AlertSeverity | "all">(initialView.alertSeverity);
  const [alertSearch, setAlertSearch] = useState("");
  const [alertsView, setAlertsView] = useState<AlertsInsightView>(initialView.alertsView);
  const [filters, setFilters] = useState<TeamFilters>(loadTeamFilters);
  const [groupSelection, setGroupSelection] = useState<string[]>(initialView.groupSelection);
  const [counterFocus, setCounterFocus] = useState<"rodaram" | "nao" | null>(initialView.counterFocus);
  const [sideMenuOpen, setSideMenuOpen] = useState(
    () => initialView.sideMenuOpen ?? window.matchMedia("(min-width: 1700px)").matches
  );
  const [lunchLayer, setLunchLayer] = useState(initialView.lunchLayer);
  const [teamsConfigured, setTeamsConfigured] = useState(false);
  const [insightVehicleId, setInsightVehicleId] = useState<string | null>(null);
  const [orientations, setOrientations] = useState<OrientationNote[]>(() => loadOrientations());
  const [orientationDraft, setOrientationDraft] = useState("");
  const [analysisScope, setAnalysisScope] = useState<AnalysisScope>(initialView.analysisScope);
  const [analysisFrom, setAnalysisFrom] = useState<string | null>(initialView.analysisFrom);
  const [analysisTo, setAnalysisTo] = useState<string | null>(initialView.analysisTo);
  const [analysisMonth, setAnalysisMonth] = useState<string | null>(initialView.analysisMonth);
  const [rangeAnalytics, setRangeAnalytics] = useState<RangeAnalyticsPayload | null>(null);
  const [rangeLoading, setRangeLoading] = useState(false);
  const [timeRange, setTimeRange] = useState<"today" | "4h" | "1h" | string>(initialView.timeRange);
  const [selectedDay, setSelectedDay] = useState<string | null>(initialView.selectedDay);
  const [liveAvailable, setLiveAvailable] = useState(false);
  const [mileage, setMileage] = useState<{
    days: string[];
    vehicles: Array<{ imei: string; plate: string; km: Array<number | null> }>;
    suspects?: OdometerSuspect[];
  } | null>(null);
  const [timeMenuOpen, setTimeMenuOpen] = useState(false);
  const [isCompact, setIsCompact] = useState(() => window.matchMedia("(max-width: 820px)").matches);
  const [playbackRoute, setPlaybackRoute] = useState<Coordinate[]>([]);
  const [playbackStops, setPlaybackStops] = useState<StopPoint[]>([]);
  const [playbackProgress, setPlaybackProgress] = useState(1);
  const playbackProgressRef = useRef(1);
  const [playing, setPlaying] = useState(false);
  /** Em reprodução, tocando ou pausada: o carro aparece no ponto escolhido e o botão retoma dali. */
  const [replaying, setReplaying] = useState(false);
  const [traceState, setTraceState] = useState<TraceState>(IDLE_TRACE);
  /** Aumenta a cada "Tentar de novo". */
  const [traceAttempt, setTraceAttempt] = useState(0);
  const [mapMaximized, setMapMaximized] = useState(initialView.mapMaximized);
  const [summaryMinimized, setSummaryMinimized] = useState(initialView.summaryMinimized);
  const [summaryPage, setSummaryPage] = useState(0);
  useEffect(() => {
    setSummaryPage(0);
  }, [selectedId]);
  const [basemap, setBasemap] = useState<BasemapId>(initialView.basemap);
  const { theme, toggle: toggleTheme } = useTheme();
  const [fuelStations, setFuelStations] = useState<FuelStation[]>([]);
  const [showFuelStations, setShowFuelStations] = useState(initialView.showFuelStations);
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [stationsReady, setStationsReady] = useState(false);
  const [hotelsReady, setHotelsReady] = useState(false);
  const [showHotels, setShowHotels] = useState(initialView.showHotels);
  const [showBases, setShowBases] = useState(initialView.showBases);
  const [showPlan, setShowPlan] = useState(initialView.planLayer);
  const [planDay, setPlanDay] = useState<DayPlan | null>(null);
  const [deviationRows, setDeviationRows] = useState<
    Array<{ vehicleId: string; name: string; far: number; checked: number; maxMeters: number | null }>
  >([]);
  const [fuelRefills, setFuelRefills] = useState<FuelRefill[]>([]);
  /** Percursos já carregados nesta sessão, por aparelho e dia. */
  const knownTraces = useRef(new globalThis.Map<string, DayTrace>());
  const previousFuelRunning = useRef(false);
  const otpPrompted = useRef(false);

  const commitPlaybackProgress = (value: number) => {
    const next = Math.min(1, Math.max(0, value));
    playbackProgressRef.current = next;
    setPlaybackProgress(next);
  };

  // Guarda a última visão (seleção, dia, filtros, camadas e mapa base) para voltar igual ao recarregar.
  useEffect(() => {
    writeViewState(typeof window === "undefined" ? undefined : window.localStorage, {
      selectedId,
      selectedDay,
      counterFocus,
      sideMenuOpen,
      lunchLayer,
      showFuelStations,
      showHotels,
      showBases,
      planLayer: showPlan,
      basemap,
      statusFilters,
      includeMotos,
      includeGroups,
      groupSelection,
      compare,
      // Em tela estreita o menu fecha sozinho a cada navegação: isso não é escolha, então não sobrescreve a do usuário.
      sidebarOpen: isCompact ? initialView.sidebarOpen : sidebarOpen,
      page: activeSection === "controle" || activeSection === "alertas" ? activeSection : "operacao",
      alertsView,
      alertSeverity: alertSeverityFilter,
      analysisScope,
      analysisFrom,
      analysisTo,
      analysisMonth,
      timeRange: timeRange === "4h" || timeRange === "1h" ? timeRange : "today",
      mapMaximized,
      summaryMinimized
    });
  }, [selectedId, selectedDay, counterFocus, sideMenuOpen, lunchLayer, showFuelStations, showHotels, showBases, showPlan, basemap, statusFilters, includeMotos, includeGroups, groupSelection, compare, isCompact, initialView.sidebarOpen, sidebarOpen, activeSection, alertsView, alertSeverityFilter, analysisScope, analysisFrom, analysisTo, analysisMonth, timeRange, mapMaximized, summaryMinimized]);

  const loadDashboard = useCallback(
    async (background = false, day = selectedDay) => {
      background ? setRefreshing(true) : setLoading(true);
      try {
        const query = day ? `?day=${encodeURIComponent(day)}` : "";
        const response = await fetch(`/api/dashboard${query}`);
        if (!response.ok) {
          const payload = (await response.json()) as { detail?: string };
          throw new Error(payload.detail || "A fonte de dados não respondeu.");
        }
        const dashboard = (await response.json()) as DashboardData;
        setData(dashboard);
        if (liveAvailableFrom(dashboard)) setLiveAvailable(true);
        if (dashboard.selectedDay) setSelectedDay(dashboard.selectedDay);
        setSelectedId((current) => nextSelection(current, dashboard.vehicles, dashboard.source));
        setError(null);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Não foi possível carregar a operação.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedDay]
  );

  // Programação do SGPO do dia mostrado no mapa (hoje, no ao vivo); relê a cada minuto.
  const planDayKey = selectedDay ?? data.selectedDay ?? new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  const checklists = useChecklistDay(planDayKey);

  // Comparação de dias da mesma equipe.
  const [compareOpen, setCompareOpen] = useState(false);
  const compareHidden = useHiddenDays();
  const compareData = useDayCompare(compare, hotels, fuelStations);
  const compareOptions = useMemo<CompareVehicleOption[]>(() => {
    const seen = new globalThis.Map<string, CompareVehicleOption>();
    for (const vehicle of data.vehicles) {
      const key = normalizePlate(vehicle.plate);
      if (!key || seen.has(key)) continue;
      seen.set(key, {
        plate: vehicle.plate,
        prefix: vehicle.team?.prefix ?? "",
        name: vehicle.name,
        supervisor: vehicle.team?.supervisor ?? "",
        base: vehicle.team?.base
      });
    }
    return [...seen.values()].sort((a, b) => a.plate.localeCompare(b.plate));
  }, [data.vehicles]);
  const startCompare = (selection: CompareSelection) => {
    compareHidden.reset();
    setCompare(selection);
    setSelectedId(null);
    setHistoryOpen(false);
    setTeamPanelOpen(false);
    setActiveSection("operacao");
  };
  const compareMap = useMemo(
    () =>
      compare
        ? {
            key: `${compare.plate}|${compare.days.join(",")}|${compareData.loading ? "load" : "ok"}`,
            days: compareLayers(compare.days, compareData.traces, compareData.days, compareHidden.hidden)
          }
        : null,
    [compare, compareData.days, compareData.loading, compareData.traces, compareHidden.hidden]
  );
  useEffect(() => {
    let cancelled = false;
    const loadDeviation = () =>
      fetch(`/api/programacao/desvio?day=${planDayKey}`)
        .then(async (response) => (response.ok ? await response.json() : null))
        .then((payload: { rows?: typeof deviationRows } | null) => {
          if (!cancelled) setDeviationRows(payload?.rows ?? []);
        })
        .catch(() => undefined);
    void loadDeviation();
    const deviationTimer = window.setInterval(loadDeviation, 60_000);
    const load = () =>
      fetch(`/api/programacao?day=${planDayKey}`)
        .then(async (response) => (response.ok ? ((await response.json()) as DayPlan) : null))
        .then((payload) => {
          if (!cancelled && payload) setPlanDay(payload);
        })
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.clearInterval(deviationTimer);
    };
  }, [planDayKey]);

  useEffect(() => {
    if (!liveAvailable || mileage) return;
    let cancelled = false;
    void fetch("/api/mileage?days=7")
      .then(async (response) => (response.ok ? await response.json() : null))
      .then((payload) => {
        if (!cancelled && payload?.days?.length) setMileage(payload);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [liveAvailable, mileage]);

  useEffect(() => {
    void loadDashboard();
    const timer = window.setInterval(() => void loadDashboard(true), 45_000);
    return () => window.clearInterval(timer);
  }, [loadDashboard]);

  useEffect(() => {
    let cancelled = false;
    let previousRunning = false;
    const pullSync = async () => {
      try {
        const response = await fetch("/api/sync/status");
        if (!response.ok) return;
        const payload = (await response.json()) as TrackceoSyncStatus & {
          trackceo?: TrackceoSyncStatus;
          ticketlog?: TicketlogSyncStatus;
        };
        const status = payload.trackceo ?? payload;
        const fuelStatus = payload.ticketlog ?? null;
        if (cancelled) return;
        setSyncStatus(status);
        if (fuelStatus) setFuelSync(fuelStatus);
        const fuelRunning = Boolean(fuelStatus?.running || fuelStatus?.needsOtp);
        if (previousRunning && !status.running && status.state === "ok") {
          void loadDashboard(true);
        }
        if (previousFuelRunning.current && !fuelRunning && fuelStatus?.state === "ok") {
          setFuelSyncTick((value) => value + 1);
          void loadDashboard(true);
        }
        if (fuelStatus?.needsOtp && !otpPrompted.current) {
          otpPrompted.current = true;
          setSettingsOpen(true);
          setActiveSection("configuracoes");
        }
        if (!fuelStatus?.needsOtp) otpPrompted.current = false;
        previousRunning = status.running || fuelRunning;
        previousFuelRunning.current = fuelRunning;
      } catch {
        // O painel continua com a última importação se o status falhar.
      }
    };
    void pullSync();
    const timer = window.setInterval(() => void pullSync(), 4_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [loadDashboard]);

  const refreshReports = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        fetch("/api/sync/trackceo", { method: "POST" }),
        fetch("/api/sync/ticketlog", { method: "POST" })
      ]);
      await loadDashboard(true);
    } finally {
      setRefreshing(false);
    }
  }, [loadDashboard]);

  const submitSouLogAccess = useCallback(async () => {
    setSouLogBusy(true);
    try {
      const response = await fetch("/api/sync/ticketlog/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user: souLogUser, password: souLogPassword })
      });
      const payload = (await response.json()) as TicketlogSyncStatus & { error?: string };
      if (!response.ok) throw new Error(payload.error || "Não foi possível entrar no Sou Log.");
      setFuelSync(payload);
      setSouLogPassword("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível entrar no Sou Log.");
    } finally {
      setSouLogBusy(false);
    }
  }, [souLogPassword, souLogUser]);

  const submitSouLogCode = useCallback(async () => {
    setSouLogBusy(true);
    try {
      const response = await fetch("/api/sync/ticketlog/otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: souLogCode })
      });
      const payload = (await response.json()) as TicketlogSyncStatus & { error?: string };
      if (!response.ok) throw new Error(payload.error || "Não foi possível enviar o código.");
      setFuelSync(payload);
      setSouLogCode("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível enviar o código.");
    } finally {
      setSouLogBusy(false);
    }
  }, [souLogCode]);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 820px)");
    const update = () => setIsCompact(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const tracedImei = data.vehicles.find((item) => item.id === selectedId)?.imei ?? null;
  const traceDay = selectedDay ?? data.selectedDay ?? null;
  useEffect(() => {
    const vehicle = data.vehicles.find((item) => item.id === selectedId);
    setPlaying(false);
    setReplaying(false);
    setPlaybackRoute([]);
    setPlaybackStops([]);
    commitPlaybackProgress(vehicle ? 0 : 1);
    if (!vehicle) {
      setTraceState(IDLE_TRACE);
      return;
    }

    const cacheKey = `${vehicle.imei}:${traceDay ?? "day"}`;
    const controller = new AbortController();
    let shown = false;
    void loadTrace({
      imei: vehicle.imei,
      day: selectedDay,
      lastUpdate: vehicle.lastUpdate,
      known: knownTraces.current.get(cacheKey) ?? null,
      signal: controller.signal,
      onState: (state) => {
        setTraceState(state);
        // Falhou sem nada carregado: ainda vale o que o painel do dia trouxe.
        if (state.phase === "failed" && !state.hasRoute && vehicle.route.length >= 2) {
          setPlaybackRoute(vehicle.route);
          setPlaybackStops(vehicle.stops ?? []);
          commitPlaybackProgress(1);
        }
      },
      onTrace: (trace) => {
        const { route, stops, movingMinutes, distanceKm } = trace;
        knownTraces.current.set(cacheKey, trace);
        setPlaybackRoute(route);
        setPlaybackStops(stops);
        // Uma versão mais nova do percurso não tira a reprodução do lugar.
        if (!shown) commitPlaybackProgress(route.length >= 2 ? 1 : 0);
        shown = true;
        const longestParked = stops.reduce((max, stop) => Math.max(max, stop.durationMinutes || 0), 0);
        setData((current) => ({
          ...current,
          vehicles: current.vehicles.map((item) =>
            item.id === vehicle.id
              ? {
                  ...item,
                  route: route.length ? route : item.route,
                  stops: stops.length ? stops : item.stops ?? [],
                  movingMinutes: typeof movingMinutes === "number" ? movingMinutes : item.movingMinutes,
                  distanceTodayKm:
                    typeof distanceKm !== "number"
                      ? item.distanceTodayKm
                      : selectedDay || item.distanceByGps
                        ? distanceKm
                        : chooseKm(item.distanceTodayKm, distanceKm).km,
                  stoppedMinutes: longestParked > 0 ? longestParked : item.stoppedMinutes
                }
              : item
          )
        }));
      }
    });
    return () => controller.abort();
    // Só recarrega ao trocar de veículo ou de dia, ou ao pedir de novo: a atualização do painel não mexe na reprodução.
  }, [selectedId, tracedImei, selectedDay, traceDay, traceAttempt]);

  useEffect(() => {
    if (!playing || playbackRoute.length < 2) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      commitPlaybackProgress(1);
      setPlaying(false);
      setReplaying(false);
      return;
    }

    let frame = 0;
    let lastUiAt = 0;
    const durationMs = 28000;
    let last = performance.now();
    const tick = (now: number) => {
      // Anda a partir de onde está: retomar e pular para um ponto continuam dali.
      const progress = Math.min(1, playbackProgressRef.current + Math.max(0, now - last) / durationMs);
      last = now;
      playbackProgressRef.current = progress;
      // Atualiza a barra com menos frequência para o mapa continuar respondendo ao arraste.
      if (now - lastUiAt >= 80 || progress >= 1) {
        lastUiAt = now;
        setPlaybackProgress(progress);
      }
      if (progress < 1) {
        frame = window.requestAnimationFrame(tick);
      } else {
        setPlaying(false);
        setReplaying(false);
      }
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [playing, playbackRoute]);

  const selectedVehicle = data.vehicles.find((vehicle) => vehicle.id === selectedId) ?? null;
  const selectedIdle = Boolean(selectedVehicle && !vehicleMoved(selectedVehicle));

  const registryReady = teamsConfigured || data.vehicles.some((vehicle) => vehicle.team);
  // Motos (frota) ficam fora de tudo — mapa, lista, rankings e contadores — até o usuário marcar "Motos".
  const baseVehicles = useMemo(
    () => filterOptionalGroups(filterMotos(data.vehicles, includeMotos), includeGroups),
    [data.vehicles, includeMotos, includeGroups]
  );
  const teamVehicles = useMemo(() => applyTeamFilters(baseVehicles, filters), [baseVehicles, filters]);
  // O que está marcado na árvore de equipes recorta mapa, contadores e rankings; a árvore continua mostrando tudo.
  const scopedVehicles = useMemo(() => filterBySelection(teamVehicles, groupSelection), [teamVehicles, groupSelection]);
  const teamFilterOptions = useMemo(() => filterOptions(baseVehicles, filters), [baseVehicles, filters]);

  const treeVehicles = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("pt-BR");
    return teamVehicles.filter((vehicle) => {
      const matchesStatus = statusFilters.includes(vehicle.status as StatusId);
      const matchesTerm =
        !term ||
        `${vehicle.name} ${vehicle.plate} ${vehicle.driver}`.toLocaleLowerCase("pt-BR").includes(term);
      return matchesStatus && matchesTerm;
    });
  }, [teamVehicles, search, statusFilters]);
  const visibleVehicles = useMemo(() => filterBySelection(treeVehicles, groupSelection), [treeVehicles, groupSelection]);

  const mappedVehicles = useMemo(() => {
    const cutoff =
      timeRange === "1h"
        ? Date.now() - 60 * 60_000
        : timeRange === "4h"
          ? Date.now() - 4 * 60 * 60_000
          : 0;
    // O veículo escolhido na lista aparece mesmo se estiver fora dos grupos marcados.
    const outside = treeVehicles.find((vehicle) => vehicle.id === selectedId && !visibleVehicles.includes(vehicle));
    return [...visibleVehicles, ...(outside ? [outside] : [])].map((vehicle) => ({
      ...vehicle,
      stops: vehicle.stops ?? [],
      route: cutoff ? vehicle.route.filter((point) => point.timestamp >= cutoff) : vehicle.route
    }));
  }, [selectedId, timeRange, treeVehicles, visibleVehicles]);

  const counts = useMemo(() => countRodaram(scopedVehicles), [scopedVehicles]);
  const highlightIds = useMemo(
    () =>
      counterFocus
        ? new Set(
            scopedVehicles
              .filter((vehicle) => (counterFocus === "rodaram") === vehicleMoved(vehicle))
              .map((vehicle) => vehicle.id)
          )
        : null,
    [counterFocus, scopedVehicles]
  );
  const legendCounts = useMemo(
    () =>
      countStates(
        mappedVehicles
          .filter((vehicle) => !highlightIds || highlightIds.has(vehicle.id))
          .map((vehicle) => ({ state: vehicleMoved(vehicle) ? vehicle.status : "idle" }))
      ),
    [highlightIds, mappedVehicles]
  );

  const isLiveView = data.source !== "import";
  /** No ao vivo, quantos veículos do mapa estão no lugar de um sinal de antes de hoje. */
  const oldSignals = useMemo(() => {
    if (!isLiveView || selectedDay) return 0;
    const now = Date.now();
    return mappedVehicles.filter((vehicle) => hasPosition(vehicle) && (!highlightIds || highlightIds.has(vehicle.id)) && signalAge(vehicle.lastUpdate, now).old).length;
  }, [highlightIds, isLiveView, mappedVehicles, selectedDay]);
  const lunchLayerTrips = useMemo(() => {
    if (!lunchLayer) return [] as Coordinate[][];
    if (!isLiveView) {
      return visibleVehicles.flatMap((vehicle) =>
        (vehicle.lunch?.trips ?? []).map((path) =>
          path.map(([latitude, longitude]) => ({ latitude, longitude, timestamp: 0, speed: 0 }))
        )
      );
    }
    return selectedVehicle && playbackRoute.length >= 2 ? computeLunchTrips(playbackRoute, planDayKey) : [];
  }, [isLiveView, lunchLayer, planDayKey, playbackRoute, selectedVehicle, visibleVehicles]);
  const lunchSummary = useMemo(() => {
    const available = !isLiveView || Boolean(selectedVehicle && playbackRoute.length >= 2);
    const byTeam = new globalThis.Map<string, number>();
    let totalKm = 0;
    if (isLiveView) {
      totalKm = lunchKm(lunchLayerTrips);
    } else {
      for (const vehicle of visibleVehicles) {
        if (!vehicle.lunch) continue;
        totalKm += vehicle.lunch.km;
        const label = vehicle.team?.name ?? vehicle.name;
        byTeam.set(label, (byTeam.get(label) ?? 0) + vehicle.lunch.km);
      }
    }
    return {
      enabled: lunchLayer,
      onToggle: () => setLunchLayer((value) => !value),
      available,
      totalKm: Number(totalKm.toFixed(1)),
      byTeam: [...byTeam.entries()]
        .map(([label, km]) => ({ label, km: Number(km.toFixed(1)) }))
        .sort((a, b) => b.km - a.km)
        .slice(0, 10)
    };
  }, [isLiveView, lunchLayer, lunchLayerTrips, playbackRoute, selectedVehicle, visibleVehicles]);

  const selectedPlateRefills = useMemo(() => {
    if (!selectedVehicle) return [] as FuelRefill[];
    const plate = normalizePlate(selectedVehicle.plate);
    return fuelRefills.filter((refill) => refill.plate === plate);
  }, [fuelRefills, selectedVehicle]);

  const { workday, stops: journeyPoints } = useMemo(() => {
    const works = planDay?.day === planDayKey ? (planDay.teams.find((team) => team.vehicleId !== null && team.vehicleId === selectedId)?.works ?? null) : null;
    const numbered = (result: ReturnType<typeof markWorkday>) => ({ ...result, stops: markLastSignal(numberStops(annotateStopsWithPlan(result.stops, works)), result.workday) });
    const base = playbackStops.length ? playbackStops : selectedVehicle?.stops ?? [];
    const withCard = annotateStopsWithRefills(base, selectedPlateRefills);
    const withPlaces = annotateStopsWithBases(
      annotateStopsWithHotels(annotateStopsWithFuel(withCard, fuelStations), hotels),
      selectedVehicle?.team?.base
    );
    return numbered(markWorkday(withPlaces, {
      day: planDayKey,
      now: Date.now(),
      moved: !selectedIdle,
      route: playbackRoute.length >= 2 ? playbackRoute : selectedVehicle?.route ?? []
    }));
  }, [fuelStations, hotels, planDay, planDayKey, playbackRoute, playbackStops, selectedId, selectedIdle, selectedPlateRefills, selectedVehicle]);

  const fuelStops = useMemo(
    () => journeyPoints.filter((point) => point.isFuelStop && !point.rest && !point.meal),
    [journeyPoints]
  );

  const hotelStops = useMemo(
    () => journeyPoints.filter((point) => point.isHotelStop && !point.rest && !point.meal),
    [journeyPoints]
  );

  const totalHotelMinutes = useMemo(
    () => hotelStops.reduce((sum, stop) => sum + stop.durationMinutes, 0),
    [hotelStops]
  );

  const totalBaseMinutes = useMemo(
    () => journeyPoints.filter((point) => point.baseName && !point.rest && !point.meal).reduce((sum, stop) => sum + stop.durationMinutes, 0),
    [journeyPoints]
  );

  const historyItems = useMemo<TimelineItem[]>(() => {
    if (!selectedIdle) return historyTimeline(journeyPoints, playbackRoute, workday);
    return journeyPoints
      .filter((point) => point.kind !== "stop" || point.anchor || point.durationMinutes > 0)
      .sort((a, b) => a.timestamp - b.timestamp)
      .map((point) => ({ point, role: "other" as const, number: null }));
  }, [journeyPoints, playbackRoute, selectedIdle, workday]);

  const selectedSignal = useMemo(
    () => (selectedVehicle ? lastSignal({ vehicle: selectedVehicle, route: playbackRoute, workday }) : null),
    [playbackRoute, selectedVehicle, workday]
  );
  const historyEntries = useMemo(
    () => timelineEntries(historyItems, playbackRoute, selectedSignal),
    [historyItems, playbackRoute, selectedSignal]
  );

  /** Momentos do dia para pular na reprodução. */
  const dayPoints = useMemo(() => playbackPoints(historyEntries, playbackRoute), [historyEntries, playbackRoute]);

  const longestStop = useMemo(() => {
    return [...journeyPoints]
      .filter((stop) => stop.kind === "stop" && !stop.rest && !stop.meal && !stop.support && stop.durationMinutes > 0)
      .sort((a, b) => b.durationMinutes - a.durationMinutes)[0] ?? null;
  }, [journeyPoints]);

  const totalFuelMinutes = useMemo(
    () => fuelStops.reduce((sum, stop) => sum + stop.durationMinutes, 0),
    [fuelStops]
  );

  const movingMinutes = useMemo(() => {
    if (!selectedVehicle) return 0;
    const route = playbackRoute.length >= 2 ? playbackRoute : selectedVehicle.route;
    const stops = journeyPoints.length ? journeyPoints : selectedVehicle.stops ?? [];
    return estimateMovingMinutes(route, stops, selectedVehicle.movingMinutes);
  }, [journeyPoints, playbackRoute, selectedVehicle]);

  const selectedTimeSlices = useMemo<TimeSlice[]>(() => {
    if (!selectedVehicle) return [];
    if (selectedIdle) {
      return [
        { id: "moving", label: "Deslocamento", minutes: 0, color: "#61c3d0" },
        { id: "fuel", label: "Postos", minutes: 0, color: "#79b889" },
        { id: "hotel", label: "Hotéis", minutes: 0, color: "#c9a46a" },
        { id: "base", label: "Base", minutes: 0, color: "#9b8cf0" },
        { id: "field", label: "Campo", minutes: 0, color: "#f2c94c" }
      ];
    }
    const parked = journeyPoints
      .filter((point) => point.kind === "stop" && !point.rest && !point.meal)
      .reduce((sum, point) => sum + Math.max(0, point.durationMinutes), 0);
    const planMinutes = (inside: boolean) =>
      journeyPoints.filter((point) => point.plan?.inside === inside).reduce((sum, point) => sum + point.durationMinutes, 0);
    const onPlanMinutes = planMinutes(true);
    const offPlanMinutes = planMinutes(false);
    const supportMinutes = journeyPoints
      .filter((point) => point.kind === "stop" && point.support && !point.rest)
      .reduce((sum, point) => sum + Math.max(0, point.durationMinutes), 0);
    // "Campo" fica só com o que não deu para comparar com a programação.
    const fieldMinutes = Math.max(0, parked - totalFuelMinutes - totalHotelMinutes - totalBaseMinutes - supportMinutes - onPlanMinutes - offPlanMinutes);
    // Com a jornada conhecida, deslocamento é o que sobra dela: a rosca fecha com as horas trabalhadas.
    const { moving, silent } = splitSilence(workday ? Math.max(0, workday.minutes - parked) : movingMinutes, selectedSignal, Date.now());
    return [
      {
        id: "moving",
        label: "Deslocamento",
        minutes: moving,
        color: "#61c3d0"
      },
      {
        id: "silent",
        label: "Sem sinal",
        minutes: silent,
        color: "#877a7d"
      },
      {
        id: "fuel",
        label: "Postos",
        minutes: totalFuelMinutes,
        color: "#79b889"
      },
      {
        id: "hotel",
        label: "Hotéis",
        minutes: totalHotelMinutes,
        color: "#c9a46a"
      },
      {
        id: "base",
        label: "Base",
        minutes: totalBaseMinutes,
        color: "#9b8cf0"
      },
      {
        id: "support",
        label: "Ponto de apoio",
        minutes: supportMinutes,
        color: "#8aa4b8"
      },
      {
        id: "onPlan",
        label: "Na programação",
        minutes: onPlanMinutes,
        color: "#8fd14f"
      },
      {
        id: "offPlan",
        label: "Fora da programação",
        minutes: offPlanMinutes,
        color: "#ef7a45"
      },
      {
        id: "field",
        label: "Campo",
        minutes: fieldMinutes,
        color: "#f2c94c"
      }
    ];
  }, [
    totalBaseMinutes,
    hotelStops,
    journeyPoints,
    movingMinutes,
    selectedSignal,
    selectedVehicle,
    selectedIdle,
    totalFuelMinutes,
    totalHotelMinutes,
    workday
  ]);

  const fleetPlaceQuery = useMemo(() => {
    const points = data.vehicles
      .filter((vehicle) => hasPosition(vehicle))
      .map((vehicle) => ({
        latitude: vehicle.latitude,
        longitude: vehicle.longitude
      }));
    const bounds = poiBoundsFromPoints(points, 2.2);
    if (!bounds) return null;
    return {
      bounds,
      probes: densestPoiCells(points, 0.45, 5)
    };
  }, [data.vehicles]);

  useEffect(() => {
    if (!fleetPlaceQuery) {
      setFuelStations([]);
      setStationsReady(true);
      return;
    }

    setStationsReady(false);
    const controller = new AbortController();
    const query = new URLSearchParams({
      west: String(fleetPlaceQuery.bounds.west),
      south: String(fleetPlaceQuery.bounds.south),
      east: String(fleetPlaceQuery.bounds.east),
      north: String(fleetPlaceQuery.bounds.north)
    });

    void fetch(`/api/fuel-stations?${query}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        return (await response.json()) as { stations: FuelStation[] };
      })
      .then((payload) => setFuelStations(payload.stations ?? []))
      .catch(() => {
        if (!controller.signal.aborted) setFuelStations([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setStationsReady(true);
      });

    return () => controller.abort();
  }, [fleetPlaceQuery]);

  useEffect(() => {
    if (!fleetPlaceQuery) {
      setHotels([]);
      setHotelsReady(true);
      return;
    }

    setHotelsReady(false);
    const controller = new AbortController();
    const query = new URLSearchParams({
      west: String(fleetPlaceQuery.bounds.west),
      south: String(fleetPlaceQuery.bounds.south),
      east: String(fleetPlaceQuery.bounds.east),
      north: String(fleetPlaceQuery.bounds.north),
      probes: fleetPlaceQuery.probes
        .map((point) => `${point.latitude},${point.longitude}`)
        .join(";")
    });

    void fetch(`/api/hotels?${query}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        return (await response.json()) as { hotels: Hotel[] };
      })
      .then((payload) => setHotels(payload.hotels ?? []))
      .catch(() => {
        if (!controller.signal.aborted) setHotels([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setHotelsReady(true);
      });

    return () => controller.abort();
  }, [fleetPlaceQuery]);

  useEffect(() => {
    const day = selectedDay ?? data.selectedDay;
    if (!day) {
      setFuelRefills([]);
      return;
    }

    const controller = new AbortController();
    void fetch(`/api/fuel-refills?day=${encodeURIComponent(day)}`, {
      signal: controller.signal
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        return (await response.json()) as { refills: FuelRefill[] };
      })
      .then((payload) => setFuelRefills(payload.refills ?? []))
      .catch(() => {
        if (!controller.signal.aborted) setFuelRefills([]);
      });

    return () => controller.abort();
  }, [data.selectedDay, fuelSyncTick, selectedDay]);

  const availableDays = data.availableDays?.length ? data.availableDays : EMPTY_DAYS;
  const availableMonths = useMemo(() => {
    const months = new globalThis.Map<string, { id: string; from: string; to: string; dayCount: number }>();
    for (const day of availableDays) {
      const id = day.slice(0, 7);
      const current = months.get(id);
      if (!current) {
        months.set(id, { id, from: day, to: day, dayCount: 1 });
      } else {
        current.to = day;
        current.dayCount += 1;
      }
    }
    return [...months.values()].map((month) => ({
      ...month,
      label: formatMonthLabel(month.id)
    }));
  }, [availableDays]);

  useEffect(() => {
    if (!availableDays.length) return;
    const latest = availableDays[availableDays.length - 1];
    const latestMonth = latest.slice(0, 7);
    setAnalysisFrom((current) => current ?? availableDays[0]);
    setAnalysisTo((current) => current ?? latest);
    setAnalysisMonth((current) => current ?? latestMonth);
  }, [availableDays]);

  useEffect(() => {
    if (analysisScope === "day") {
      setRangeAnalytics((current) => (current ? null : current));
      setRangeLoading(false);
      return;
    }

    const month = availableMonths.find((item) => item.id === analysisMonth);
    const from =
      analysisScope === "month" ? month?.from ?? analysisFrom : analysisFrom;
    const to = analysisScope === "month" ? month?.to ?? analysisTo : analysisTo;
    if (!from || !to) return;

    const controller = new AbortController();
    setRangeLoading(true);

    const loadAnalytics = async () => {
      const response = await fetch(
        `/api/analytics?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        { signal: controller.signal }
      );
      if (!response.ok) throw new Error();
      return (await response.json()) as RangeAnalyticsPayload;
    };

    void (async () => {
      try {
        let payload = await loadAnalytics();
        if (controller.signal.aborted) return;
        setRangeAnalytics(payload);
        setRangeLoading(false);

        for (let attempt = 0; attempt < 20 && payload.placesReady === false; attempt += 1) {
          await new Promise((resolve) => window.setTimeout(resolve, 2000));
          if (controller.signal.aborted) return;
          payload = await loadAnalytics();
          if (controller.signal.aborted) return;
          setRangeAnalytics(payload);
        }
      } catch {
        if (!controller.signal.aborted) {
          setRangeAnalytics(null);
          setRangeLoading(false);
        }
      }
    })();

    return () => controller.abort();
  }, [
    analysisFrom,
    analysisMonth,
    analysisScope,
    analysisTo,
    availableMonths
  ]);

  const metrics = useMemo(() => {
    const moving = data.vehicles.filter((vehicle) => vehicle.status === "moving").length;
    const stopped = data.alerts.filter((alert) => alert.title.includes("Parada")).length;
    const excess = data.alerts.filter((alert) => alert.title.includes("Excesso")).length;
    const repeated = data.vehicles.reduce((sum, vehicle) => sum + vehicle.repeatedSegments, 0);
    const distance = data.vehicles.reduce((sum, vehicle) => sum + vehicle.distanceTodayKm, 0);
    return { moving, stopped, excess, repeated, distance };
  }, [data.alerts, data.vehicles]);

  useEffect(() => {
    try {
      localStorage.setItem(TEAM_FILTERS_KEY, JSON.stringify(filters));
    } catch {
      // Armazenamento indisponível: o filtro vale só nesta sessão.
    }
  }, [filters]);

  // Filtro salvo que não existe mais (nova planilha, outro dia) é descartado em vez de esvaziar o mapa.
  useEffect(() => {
    if (!data.vehicles.some((vehicle) => vehicle.team)) return;
    const next = normalizeFilters(filters, filterOptions(data.vehicles, filters));
    if (JSON.stringify(next) !== JSON.stringify(filters)) setFilters(next);
  }, [data.vehicles, filters]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/teams/status")
      .then((response) => (response.ok ? response.json() : null))
      .then((status: { configured?: boolean } | null) => {
        if (!cancelled && status) setTeamsConfigured(Boolean(status.configured));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Só age depois da primeira carga: antes disso a lista está vazia e apagaria a seleção salva.
  useEffect(() => {
    if (data.vehicles.length && selectedId && !teamVehicles.some((vehicle) => vehicle.id === selectedId)) {
      setSelectedId(null);
    }
  }, [data.vehicles.length, selectedId, teamVehicles]);

  const selectVehicle = (id: string) => {
    setCompare(null);
    setSelectedId(id);
    setSummaryMinimized(false);
    setTeamPanelOpen(false);
    setActiveSection("operacao");
  };

  const closeSecondaryPanels = () => {
    setTeamPanelOpen(false);
    setHistoryOpen(false);
    setAnalyticsOpen(false);
    setSettingsOpen(false);
  };

  const goToSection = (
    section: "operacao" | "equipes" | "controle" | "historico" | "analises" | "alertas" | "configuracoes"
  ) => {
    setActiveSection(section);
    closeSecondaryPanels();
    if (section === "operacao" || section === "alertas" || section === "controle") {
      setMapMaximized(false);
    } else if (section === "equipes") {
      setTeamPanelOpen(true);
    } else if (section === "historico") {
      setHistoryOpen(true);
    } else if (section === "analises") {
      setAnalyticsOpen(true);
    } else if (section === "configuracoes") {
      setSettingsOpen(true);
    }
    if (isCompact) setSidebarOpen(false);
  };

  /** Página de Alertas na visão geral; o ranking de repetição tem atalho próprio no menu. */
  const openAlertsPage = () => {
    if (alertsView === "repeticao") setAlertsView("todos");
    setInsightVehicleId(null);
    goToSection("alertas");
  };
  const openRepetitionRanking = () => {
    setAlertsView("repeticao");
    setInsightVehicleId(null);
    goToSection("alertas");
  };

  const togglePlayback = () => {
    if (playing) {
      setPlaying(false);
      commitPlaybackProgress(playbackProgressRef.current);
      return;
    }
    commitPlaybackProgress(resumeFrom(replaying, playbackProgressRef.current));
    setReplaying(true);
    setSummaryMinimized(true);
    setPlaying(true);
  };

  /** Pula para um momento do dia; se estava tocando, continua dali. */
  const seekPlayback = (at: number) => {
    commitPlaybackProgress(at);
    setReplaying(at < 1);
  };

  const analytics = useMemo(() => {
    const byStatus = {
      moving: data.vehicles.filter((vehicle) => vehicle.status === "moving").length,
      stopped: data.vehicles.filter((vehicle) => vehicle.status === "stopped").length,
      service: data.vehicles.filter((vehicle) => vehicle.status === "service").length,
      offline: data.vehicles.filter((vehicle) => vehicle.status === "offline").length
    };
    const topDistance = [...data.vehicles]
      .sort((a, b) => b.distanceTodayKm - a.distanceTodayKm)
      .slice(0, 8);
    const topStops = [...data.vehicles]
      .filter((vehicle) => vehicleMoved(vehicle))
      .sort((a, b) => b.stoppedMinutes - a.stoppedMinutes)
      .slice(0, 8);
    const alertBreakdown = {
      critical: data.alerts.filter((alert) => alert.severity === "critical").length,
      warning: data.alerts.filter((alert) => alert.severity === "warning").length,
      info: data.alerts.filter((alert) => alert.severity === "info").length
    };
    return { byStatus, topDistance, topStops, alertBreakdown };
  }, [data.alerts, data.vehicles]);

  const filteredAlerts = useMemo(() => {
    const term = alertSearch.trim().toLocaleLowerCase("pt-BR");
    return data.alerts.filter((alert) => {
      const matchesSeverity = alertSeverityFilter === "all" || alert.severity === alertSeverityFilter;
      if (!matchesSeverity) return false;
      if (!term) return true;
      const vehicle = data.vehicles.find((item) => item.id === alert.vehicleId);
      const haystack = `${alert.title} ${alert.detail} ${vehicle?.name ?? ""} ${vehicle?.plate ?? ""}`;
      return haystack.toLocaleLowerCase("pt-BR").includes(term);
    });
  }, [alertSearch, alertSeverityFilter, data.alerts, data.vehicles]);

  const stopInsights = useMemo(() => {
    const term = alertSearch.trim().toLocaleLowerCase("pt-BR");
    const matchTerm = (row: StopInsightRow) =>
      !term ||
      `${row.plate} ${row.name} ${row.placeName}`.toLocaleLowerCase("pt-BR").includes(term);
    const byTotal = (a: StopInsightRow, b: StopInsightRow) =>
      b.totalMinutes - a.totalMinutes || b.durationMinutes - a.durationMinutes;
    const withEvents = (rows: StopInsightRow[]) =>
      rows.map((row) => ({
        ...row,
        events: [...(row.events ?? [])].sort((a, b) => b.arrivedAt - a.arrivedAt)
      }));

    if (analysisScope !== "day") {
      if (rangeAnalytics) {
        return {
          deslocamento: withEvents(rangeAnalytics.deslocamento ?? []).filter(matchTerm),
          postos: withEvents(rangeAnalytics.postos).filter(matchTerm),
          hoteis: withEvents(rangeAnalytics.hoteis).filter(matchTerm),
          paradas: withEvents(rangeAnalytics.paradas).filter(matchTerm),
          menosProdutivas: withEvents(rangeAnalytics.menosProdutivas ?? []).filter(matchTerm),
          foraDoCampo: mergeOutsideField(
            withEvents(rangeAnalytics.postos).filter(matchTerm),
            withEvents(rangeAnalytics.hoteis).filter(matchTerm)
          ),
          audit: {
            semParada: (rangeAnalytics.audit?.semParada ?? []).filter(matchTerm),
            postoSemCartao: (rangeAnalytics.audit?.postoSemCartao ?? []).filter(matchTerm),
            consumo: (rangeAnalytics.audit?.consumo ?? []).filter(matchTerm),
            hodometro: (rangeAnalytics.audit?.hodometro ?? []).filter(matchTerm),
            jornada: (rangeAnalytics.audit?.jornada ?? []).filter(matchTerm),
            unmatchedCount: rangeAnalytics.audit?.unmatchedCount ?? 0,
            stationOnlyCount: rangeAnalytics.audit?.stationOnlyCount ?? 0,
            fleetKmPerLiter: rangeAnalytics.audit?.fleetKmPerLiter ?? 0,
            gpsUntil: rangeAnalytics.audit?.gpsUntil ?? 0
          },
          totals: rangeAnalytics.totals,
          meta: {
            teamCount: rangeAnalytics.teamCount,
            dayCount: rangeAnalytics.dayCount,
            from: rangeAnalytics.from,
            to: rangeAnalytics.to,
            alertCritical: rangeAnalytics.alertCritical,
            alertWarning: rangeAnalytics.alertWarning,
            alertInfo: rangeAnalytics.alertInfo
          }
        };
      }

      return {
        deslocamento: [] as StopInsightRow[],
        postos: [] as StopInsightRow[],
        hoteis: [] as StopInsightRow[],
        paradas: [] as StopInsightRow[],
        menosProdutivas: [] as StopInsightRow[],
        foraDoCampo: [] as StopInsightRow[],
        audit: {
          semParada: [],
          postoSemCartao: [],
          consumo: [],
          hodometro: [],
          jornada: [],
          unmatchedCount: 0,
          stationOnlyCount: 0,
          fleetKmPerLiter: 0,
          gpsUntil: 0
        },
        totals: {
          movingMinutes: 0,
          fuelMinutes: 0,
          hotelMinutes: 0,
          fieldMinutes: 0,
          totalMinutes: 0,
          distanceKm: 0,
          liters: 0,
          spend: 0,
          refillCount: 0,
          fuelTeams: 0,
          hotelTeams: 0
        },
        meta: {
          teamCount: 0,
          dayCount: 0,
          from: analysisFrom ?? "",
          to: analysisTo ?? "",
          alertCritical: 0,
          alertWarning: 0,
          alertInfo: 0
        }
      };
    }

    const dayKey = selectedDay ?? data.selectedDay ?? "";
    const movingRows = new globalThis.Map<string, StopInsightRow>();
    const fuelRows = new globalThis.Map<string, StopInsightRow>();
    const hotelRows: StopInsightRow[] = [];
    const fieldRows: StopInsightRow[] = [];
    const refillsByPlate = new globalThis.Map<string, FuelRefill[]>();
    for (const refill of fuelRefills) {
      const list = refillsByPlate.get(refill.plate) ?? [];
      list.push(refill);
      refillsByPlate.set(refill.plate, list);
    }

    let movingMinutes = 0;
    let fuelMinutes = 0;
    let hotelMinutes = 0;
    let fieldMinutes = 0;
    let distanceKm = 0;

    for (const vehicle of data.vehicles) {
      const baseStops = vehicle.stops ?? [];
      const plateRefills = refillsByPlate.get(normalizePlate(vehicle.plate)) ?? [];
      const withCard = annotateStopsWithRefills(baseStops, plateRefills);
      const withFuel = annotateStopsWithFuel(withCard, fuelStations);
      const withPlaces = annotateStopsWithHotels(withFuel, hotels);
      // Pernoite e o que vem antes da saída não entram nas horas do dia; tempo na base não é campo.
      const workStops = markWorkday(annotateStopsWithBases(withPlaces, vehicle.team?.base), {
        day: dayKey || planDayKey,
        now: Date.now(),
        moved: vehicleMoved(vehicle),
        route: vehicle.route
      }).stops.filter((stop) => !stop.rest && !stop.meal && !stop.support && !stop.baseName);

      const fuelStops = workStops.filter((stop) => stop.isFuelStop && stop.durationMinutes > 0);
      const hotelStops = workStops.filter((stop) => stop.isHotelStop && stop.durationMinutes > 0);
      const allStops = workStops.filter(
        (stop) => stop.kind === "stop" && stop.durationMinutes > 0
      );
      const fieldStops = allStops.filter((stop) => !stop.isFuelStop && !stop.isHotelStop);
      const parkedMinutes = allStops.reduce((sum, stop) => sum + stop.durationMinutes, 0);
      const vehicleFuelMinutes = fuelStops.reduce((sum, stop) => sum + stop.durationMinutes, 0);
      const vehicleHotelMinutes = hotelStops.reduce((sum, stop) => sum + stop.durationMinutes, 0);
      const vehicleFieldMinutes = Math.max(
        0,
        parkedMinutes - vehicleFuelMinutes - vehicleHotelMinutes
      );
      const vehicleMoving = estimateMovingMinutes(
        vehicle.route,
        withPlaces,
        vehicle.movingMinutes
      );

      if (!vehicleMoved(vehicle)) continue;

      movingMinutes += vehicleMoving;
      fuelMinutes += vehicleFuelMinutes;
      hotelMinutes += vehicleHotelMinutes;
      fieldMinutes += vehicleFieldMinutes;
      distanceKm += vehicle.distanceTodayKm || 0;

      if (vehicleMoving > 0) {
        const dayStamp = dayKey ? Date.parse(`${dayKey}T12:00:00-03:00`) : Date.now();
        movingRows.set(vehicle.id, {
          vehicleId: vehicle.id,
          plate: vehicle.plate,
          name: vehicle.name,
          placeName: "Deslocamento",
          durationMinutes: vehicleMoving,
          totalMinutes: vehicleMoving,
          stopCount: 1,
          timestamp: Number.isFinite(dayStamp) ? dayStamp : Date.now(),
          events: [
            {
              day: dayKey,
              placeName: "Deslocamento no dia",
              arrivedAt: Number.isFinite(dayStamp) ? dayStamp : 0,
              departedAt: Number.isFinite(dayStamp) ? dayStamp : 0,
              durationMinutes: vehicleMoving,
              kind: "moving-day"
            }
          ]
        });
      }

      if (fuelStops.length) {
        const longest = [...fuelStops].sort((a, b) => b.durationMinutes - a.durationMinutes)[0];
        fuelRows.set(vehicle.id, {
          vehicleId: vehicle.id,
          plate: vehicle.plate,
          name: vehicle.name,
          placeName: longest.fuelStationName ?? "Posto",
          durationMinutes: stayMinutes(longest),
          totalMinutes: vehicleFuelMinutes,
          stopCount: fuelStops.length,
          timestamp: longest.timestamp,
          liters: fuelStops.reduce((sum, stop) => sum + (stop.fuelLiters ?? 0), 0),
          events: fuelStops.map((stop) =>
            eventFromStop(stop, dayKey, stop.fuelStationName ?? "Posto")
          )
        });
      }

      if (hotelStops.length) {
        const longest = [...hotelStops].sort((a, b) => b.durationMinutes - a.durationMinutes)[0];
        hotelRows.push({
          vehicleId: vehicle.id,
          plate: vehicle.plate,
          name: vehicle.name,
          placeName: longest.hotelName ?? "Hotel",
          durationMinutes: stayMinutes(longest),
          totalMinutes: vehicleHotelMinutes,
          stopCount: hotelStops.length,
          timestamp: longest.timestamp,
          events: hotelStops.map((stop) =>
            eventFromStop(stop, dayKey, stop.hotelName ?? "Hotel")
          )
        });
      }

      if (fieldStops.length) {
        const longest = [...fieldStops].sort((a, b) => b.durationMinutes - a.durationMinutes)[0];
        fieldRows.push({
          vehicleId: vehicle.id,
          plate: vehicle.plate,
          name: vehicle.name,
          placeName: longest.title || "Parada em campo",
          durationMinutes: stayMinutes(longest),
          totalMinutes: vehicleFieldMinutes,
          stopCount: fieldStops.length,
          timestamp: longest.timestamp,
          events: fieldStops.map((stop) =>
            eventFromStop(stop, dayKey, stop.title || "Parada em campo")
          )
        });
      }
    }

    for (const insight of refillInsightsByPlate(fuelRefills, data.vehicles)) {
      const current = fuelRows.get(insight.vehicleId);
      const plateKey = normalizePlate(insight.plate);
      const refillEvents: AnalyticsEventRow[] = fuelRefills
        .filter((refill) => refill.plate === plateKey)
        .map((refill) => ({
          day: dayKey,
          placeName: refill.stationName || "Abastecimento (cartão)",
          arrivedAt: refill.timestamp,
          departedAt: refill.timestamp,
          durationMinutes: 0,
          liters: refill.liters,
          kind: "refill" as const
        }));
      if (!current) {
        fuelRows.set(insight.vehicleId, { ...insight, events: refillEvents });
        continue;
      }
      fuelRows.set(insight.vehicleId, {
        ...current,
        placeName: current.placeName || insight.placeName,
        stopCount: Math.max(current.stopCount, insight.stopCount),
        liters: Math.max(current.liters ?? 0, insight.liters),
        timestamp: Math.max(current.timestamp, insight.timestamp)
      });
    }

    const liters = fuelRefills.reduce((sum, refill) => sum + (refill.liters || 0), 0);
    const spend = fuelRefills.reduce((sum, refill) => sum + (refill.totalValue || 0), 0);
    const totalMinutes = movingMinutes + fuelMinutes + hotelMinutes + fieldMinutes;

    return {
      deslocamento: withEvents([...movingRows.values()].sort(byTotal)).filter(matchTerm),
      postos: withEvents([...fuelRows.values()].sort(byTotal)).filter(matchTerm),
      hoteis: withEvents(hotelRows.sort(byTotal)).filter(matchTerm),
      paradas: withEvents(fieldRows.sort(byTotal)).filter(matchTerm),
      menosProdutivas: data.vehicles
        .map((vehicle): StopInsightRow => {
          const worked = vehicleMoved(vehicle);
          const field = worked ? fieldRows.find((row) => row.vehicleId === vehicle.id) : undefined;
          const minutes = worked ? (field?.totalMinutes ?? 0) : 0;
          return {
            vehicleId: vehicle.id,
            plate: vehicle.plate,
            name: vehicle.name,
            placeName: !worked
              ? "Não trabalhou · sem movimentação no dia"
              : field?.placeName || "Sem atividade em campo",
            durationMinutes: field?.durationMinutes ?? 0,
            totalMinutes: minutes,
            stopCount: field?.stopCount ?? 0,
            timestamp: field?.timestamp ?? 0,
            metricLabel: !worked
              ? "Não trabalhou"
              : minutes >= 60
                ? `${(minutes / 60).toFixed(1)} h`
                : `${Math.round(minutes)} min`,
            events: field?.events ?? []
          };
        })
        .filter(matchTerm)
        .sort((a, b) => {
          const idleA = a.metricLabel === "Não trabalhou" ? 0 : 1;
          const idleB = b.metricLabel === "Não trabalhou" ? 0 : 1;
          return idleA - idleB || a.totalMinutes - b.totalMinutes || a.plate.localeCompare(b.plate);
        }),
      foraDoCampo: mergeOutsideField(
        withEvents([...fuelRows.values()]),
        withEvents(hotelRows)
      ).filter(matchTerm),
      audit: (() => {
        const built = buildFuelAudit([
          {
            day: dayKey,
            vehicles: data.vehicles,
            refills: fuelRefills,
            stations: fuelStations
          }
        ]);
        return {
          ...built,
          semParada: built.semParada.filter(matchTerm),
          postoSemCartao: built.postoSemCartao.filter(matchTerm),
          consumo: built.consumo.filter(matchTerm),
          hodometro: built.hodometro.filter(matchTerm),
          jornada: built.jornada.filter(matchTerm)
        };
      })(),
      totals: {
        movingMinutes,
        fuelMinutes,
        hotelMinutes,
        fieldMinutes,
        totalMinutes,
        distanceKm,
        liters,
        spend,
        refillCount: fuelRefills.length,
        fuelTeams: fuelRows.size,
        hotelTeams: hotelRows.length
      },
      meta: {
        teamCount: data.vehicles.length,
        dayCount: 1,
        from: dayKey,
        to: dayKey,
        alertCritical: analytics.alertBreakdown.critical,
        alertWarning: analytics.alertBreakdown.warning,
        alertInfo: analytics.alertBreakdown.info
      }
    };
  }, [
    alertSearch,
    analysisFrom,
    analysisScope,
    analysisTo,
    analytics.alertBreakdown.critical,
    analytics.alertBreakdown.info,
    analytics.alertBreakdown.warning,
    data.selectedDay,
    data.vehicles,
    fuelRefills,
    fuelStations,
    hotels,
    rangeAnalytics,
    selectedDay
  ]);

  const dayRankings = useMemo(() => {
    const refillsByPlate = new globalThis.Map<string, FuelRefill[]>();
    for (const refill of fuelRefills) {
      const list = refillsByPlate.get(refill.plate) ?? [];
      list.push(refill);
      refillsByPlate.set(refill.plate, list);
    }

    const rows: DayRankRow[] = data.vehicles.map((vehicle) => {
      const plateRefills = refillsByPlate.get(normalizePlate(vehicle.plate)) ?? [];
      const withPlaces = annotateStopsWithHotels(
        annotateStopsWithFuel(
          annotateStopsWithRefills(vehicle.stops ?? [], plateRefills),
          fuelStations
        ),
        hotels
      );
      const workStops = markWorkday(annotateStopsWithBases(withPlaces, vehicle.team?.base), {
        day: planDayKey,
        now: Date.now(),
        moved: vehicleMoved(vehicle),
        route: vehicle.route
      }).stops.filter((stop) => !stop.rest && !stop.meal && !stop.support);
      const baseStops = workStops.filter((stop) => stop.baseName);
      const baseMinutes = baseStops.reduce((sum, stop) => sum + stop.durationMinutes, 0);
      const longestBase = [...baseStops].sort((a, b) => b.durationMinutes - a.durationMinutes)[0];
      const fuelStops = workStops.filter((stop) => stop.isFuelStop && stop.durationMinutes > 0);
      const hotelStops = workStops.filter((stop) => stop.isHotelStop && stop.durationMinutes > 0);
      const allStops = workStops.filter((stop) => stop.kind === "stop" && stop.durationMinutes > 0);
      const parkedMinutes = allStops.reduce((sum, stop) => sum + stop.durationMinutes, 0);
      const fuelMinutes = fuelStops.reduce((sum, stop) => sum + stop.durationMinutes, 0);
      const hotelMinutes = hotelStops.reduce((sum, stop) => sum + stop.durationMinutes, 0);
      const fieldMinutes = Math.max(0, parkedMinutes - fuelMinutes - hotelMinutes - baseMinutes);
      const movingMinutes = estimateMovingMinutes(vehicle.route, withPlaces, vehicle.movingMinutes);
      const worked = vehicleMoved(vehicle);
      const longestFuel = [...fuelStops].sort((a, b) => b.durationMinutes - a.durationMinutes)[0];
      const longestHotel = [...hotelStops].sort((a, b) => b.durationMinutes - a.durationMinutes)[0];
      return {
        vehicleId: vehicle.id,
        name: vehicle.name,
        plate: vehicle.plate,
        fuelPlace: longestFuel?.fuelStationName || "Posto",
        hotelPlace: longestHotel?.hotelName || "Hotel",
        basePlace: longestBase?.baseName || "Base",
        fuelMinutes: worked ? fuelMinutes : 0,
        hotelMinutes: worked ? hotelMinutes : 0,
        baseMinutes: worked ? baseMinutes : 0,
        fieldMinutes: worked ? fieldMinutes : 0,
        movingMinutes: worked ? movingMinutes : 0,
        observedMinutes: worked ? movingMinutes + parkedMinutes : 0,
        distanceKm: worked ? vehicle.distanceTodayKm || 0 : 0,
        fuelStops: worked ? fuelStops.length : 0,
        hotelStops: worked ? hotelStops.length : 0
      };
    });

    const fieldShare = (row: DayRankRow) =>
      row.observedMinutes > 0 ? row.fieldMinutes / row.observedMinutes : 0;

    return {
      postos: rows
        .filter((row) => row.fuelMinutes > 0)
        .sort((a, b) => b.fuelMinutes - a.fuelMinutes || b.fuelStops - a.fuelStops),
      hoteis: rows
        .filter((row) => row.hotelMinutes > 0)
        .sort((a, b) => b.hotelMinutes - a.hotelMinutes || b.hotelStops - a.hotelStops),
      bases: rows
        .filter((row) => row.baseMinutes > 0)
        .sort((a, b) => b.baseMinutes - a.baseMinutes),
      campo: rows
        .filter((row) => row.observedMinutes > 0)
        .sort((a, b) => a.fieldMinutes - b.fieldMinutes || fieldShare(a) - fieldShare(b)),
      deslocamento: rows
        .filter((row) => row.distanceKm > 0 || row.movingMinutes > 0)
        .sort((a, b) => b.distanceKm - a.distanceKm || b.movingMinutes - a.movingMinutes)
    };
  }, [data.vehicles, fuelRefills, fuelStations, hotels]);

  // Desvio da programação: calculado no servidor com o trajeto completo do dia; só as equipes filtradas aparecem.
  const planDeviationRows = useMemo(
    () => deviationRows.filter((row) => scopedVehicles.some((vehicle) => vehicle.id === row.vehicleId)),
    [deviationRows, scopedVehicles]
  );

  const rankingSections = useMemo<RankingSection[]>(() => {
    const ids = new Set(scopedVehicles.map((vehicle) => vehicle.id));
    const byId = new globalThis.Map(scopedVehicles.map((vehicle) => [vehicle.id, vehicle]));
    const who = (row: DayRankRow, place?: string) => {
      const team = byId.get(row.vehicleId)?.team;
      const owner = team ? `${team.supervisor} · ${team.processo}` : "Sem equipe";
      return place ? `${place} · ${owner}` : owner;
    };
    const top = (rows: DayRankRow[]) => rows.filter((row) => ids.has(row.vehicleId)).slice(0, 10);
    const liveText = "Disponível no histórico: o ao vivo não calcula paradas por veículo.";
    return [
      {
        id: "deslocamento",
        title: "Maior deslocamento",
        items: top(dayRankings.deslocamento).map((row) => ({
          vehicleId: row.vehicleId,
          title: row.name,
          subtitle: who(row),
          value: `${formatNumber(row.distanceKm, 1)} km`
        })),
        emptyText: "Nenhum veículo rodou nesta seleção."
      },
      {
        id: "posto",
        title: "Maior parada posto",
        items: isLiveView
          ? []
          : top(dayRankings.postos).map((row) => ({
              vehicleId: row.vehicleId,
              title: row.name,
              subtitle: who(row, row.fuelPlace),
              value: formatDurationMinutes(row.fuelMinutes)
            })),
        emptyText: isLiveView ? liveText : !stationsReady ? "Classificando paradas…" : "Nenhuma parada em posto nesta seleção."
      },
      {
        id: "hotel",
        title: "Maior parada hotel",
        items: isLiveView
          ? []
          : top(dayRankings.hoteis).map((row) => ({
              vehicleId: row.vehicleId,
              title: row.name,
              subtitle: who(row, row.hotelPlace),
              value: formatDurationMinutes(row.hotelMinutes)
            })),
        emptyText: isLiveView ? liveText : !hotelsReady ? "Classificando paradas…" : "Nenhuma parada em hotel nesta seleção."
      },
      {
        id: "base",
        title: "Maior tempo na base",
        items: isLiveView
          ? []
          : top(dayRankings.bases).map((row) => ({
              vehicleId: row.vehicleId,
              title: row.name,
              subtitle: who(row, row.basePlace),
              value: formatDurationMinutes(row.baseMinutes)
            })),
        emptyText: isLiveView ? liveText : "Nenhuma parada em base durante a jornada nesta seleção."
      },
      {
        id: "desvio",
        title: "Desvio da programação",
        items: planDeviationRows.slice(0, 10).map((row) => ({
          vehicleId: row.vehicleId,
          title: row.name,
          subtitle: `${row.far} de ${row.checked} ${row.checked === 1 ? "local programado" : "locais programados"} longe do trajeto`,
          value: `${formatNumber((row.maxMeters ?? 0) / 1000, 1)} km`
        })),
        emptyText: planDay?.configured
          ? "Nenhuma equipe com local programado a mais de 2 km do trajeto."
          : "Programação do SGPO não configurada."
      }
    ];
  }, [dayRankings, hotelsReady, isLiveView, planDay, planDeviationRows, stationsReady, scopedVehicles]);

  const timeSlices = useMemo<TimeSlice[]>(
    () => [
      {
        id: "moving",
        label: "Deslocamento",
        minutes: stopInsights.totals.movingMinutes,
        color: "#61c3d0"
      },
      {
        id: "fuel",
        label: "Postos",
        minutes: stopInsights.totals.fuelMinutes,
        color: "#79b889"
      },
      {
        id: "hotel",
        label: "Hotéis",
        minutes: stopInsights.totals.hotelMinutes,
        color: "#c9a46a"
      },
      {
        id: "field",
        label: "Atividade em campo",
        minutes: stopInsights.totals.fieldMinutes,
        color: "#f2c94c"
      }
    ],
    [stopInsights.totals]
  );

  const analystNotes = useMemo(() => {
    const {
      movingMinutes,
      fuelMinutes,
      hotelMinutes,
      fieldMinutes,
      totalMinutes,
      distanceKm,
      liters,
      spend,
      refillCount,
      fuelTeams,
      hotelTeams
    } = stopInsights.totals;
    const supportMinutes = fuelMinutes + hotelMinutes;
    const movingShare = totalMinutes > 0 ? (movingMinutes / totalMinutes) * 100 : 0;
    const fieldShare = totalMinutes > 0 ? (fieldMinutes / totalMinutes) * 100 : 0;
    const supportShare = totalMinutes > 0 ? (supportMinutes / totalMinutes) * 100 : 0;
    const hotelShareOfSupport = supportMinutes > 0 ? (hotelMinutes / supportMinutes) * 100 : 0;
    const fuelShareOfSupport = supportMinutes > 0 ? (fuelMinutes / supportMinutes) * 100 : 0;
    const kmPerLiter = liters > 0 ? distanceKm / liters : 0;
    const costPerKm = distanceKm > 0 && spend > 0 ? spend / distanceKm : 0;
    const costPerLiter = liters > 0 && spend > 0 ? spend / liters : 0;

    const facts: Array<{
      key: string;
      text: string;
      detail?: string;
      view?: AlertsInsightView;
    }> = [];
    const lead =
      totalMinutes > 0
        ? `${fieldShare.toFixed(0)}% em campo · ${movingShare.toFixed(0)}% em deslocamento · ${supportShare.toFixed(0)}% em posto e hotel`
        : "Sem tempo operacional neste recorte.";

    if (stopInsights.audit.unmatchedCount > 0) {
      const top = stopInsights.audit.semParada[0];
      facts.push({
        key: "sem-parada",
        text: `${formatNumber(stopInsights.audit.unmatchedCount)} abastecimentos sem parada GPS`,
        detail: top ? insightVehicleLabel(top.plate, top.name) : undefined,
        view: "semParada"
      });
    }
    if (stopInsights.audit.stationOnlyCount > 0) {
      const top = stopInsights.audit.postoSemCartao[0];
      facts.push({
        key: "posto-sem-cartao",
        text: `${formatNumber(stopInsights.audit.stationOnlyCount)} paradas em posto sem cartão`,
        detail: top ? insightVehicleLabel(top.plate, top.name) : undefined,
        view: "postoSemCartao"
      });
    }

    const idleTeams = stopInsights.menosProdutivas.filter(
      (row) =>
        row.metricLabel === "Não trabalhou" ||
        row.placeName.startsWith("Não trabalhou") ||
        row.placeName.includes("não trabalhou")
    ).length;
    if (idleTeams) {
      const idle = stopInsights.menosProdutivas.find(
        (row) =>
          row.metricLabel === "Não trabalhou" ||
          row.placeName.startsWith("Não trabalhou") ||
          row.placeName.includes("não trabalhou")
      );
      facts.push({
        key: "sem-movimento",
        text:
          analysisScope === "day"
            ? `${formatNumber(idleTeams)} equipes sem movimentação`
            : `${formatNumber(idleTeams)} equipes com dia sem movimentação`,
        detail: idle ? insightVehicleLabel(idle.plate, idle.name) : undefined,
        view: "menosProdutivas"
      });
    } else if (stopInsights.menosProdutivas[0]) {
      const least = stopInsights.menosProdutivas[0];
      facts.push({
        key: "menor-campo",
        text: "Menor atividade em campo",
        detail: `${insightVehicleLabel(least.plate, least.name)} · ${least.metricLabel || formatDurationMinutes(least.totalMinutes)}`,
        view: "menosProdutivas"
      });
    }

    if (facts.length < 3 && stopInsights.foraDoCampo[0]) {
      const parked = stopInsights.foraDoCampo[0];
      facts.push({
        key: "fora-do-campo",
        text: "Mais tempo parado fora do campo",
        detail: `${insightVehicleLabel(parked.plate, parked.name)} · ${parked.metricLabel || formatDurationMinutes(parked.totalMinutes)}`,
        view: "foraDoCampo"
      });
    }

    let caveat: string | null = null;
    if (stopInsights.audit.gpsUntil > 0 && stopInsights.audit.unmatchedCount > 0) {
      const later = stopInsights.audit.semParada.some((row) =>
        row.events.some((event) => event.arrivedAt > stopInsights.audit.gpsUntil)
      );
      if (later) {
        caveat = `GPS até ${formatEventTime(stopInsights.audit.gpsUntil)}. Abastecimentos depois disso entram sem parada.`;
      }
    }

    return {
      lead,
      facts: facts.slice(0, 3),
      caveat,
      movingShare,
      fieldShare,
      supportShare,
      kmPerLiter,
      costPerKm,
      costPerLiter,
      fieldMinutes,
      supportMinutes
    };
  }, [analysisScope, stopInsights.audit, stopInsights.foraDoCampo, stopInsights.menosProdutivas, stopInsights.totals]);

  const analysisPeriodLabel = useMemo(() => {
    if (analysisScope === "month") {
      return formatMonthLabel(analysisMonth ?? rangeAnalytics?.from.slice(0, 7));
    }
    if (analysisScope === "range") {
      return formatPeriodLabel(
        rangeAnalytics?.from ?? analysisFrom,
        rangeAnalytics?.to ?? analysisTo
      );
    }
    return formatDayLabel(selectedDay ?? data.selectedDay);
  }, [
    analysisFrom,
    analysisMonth,
    analysisScope,
    analysisTo,
    data.selectedDay,
    rangeAnalytics?.from,
    rangeAnalytics?.to,
    selectedDay
  ]);

  const openAlertOnMap = (vehicleId: string) => {
    selectVehicle(vehicleId);
    setActiveSection("operacao");
  };

  /** Quilometragem dos últimos dias do veículo selecionado (por IMEI ou placa). */
  const selectedMileage = useMemo(() => {
    const vehicle = data.vehicles.find((item) => item.id === selectedId);
    if (!vehicle || !mileage) return null;
    const plateKey = normalizePlate(vehicle.plate);
    return (
      mileage.vehicles.find(
        (item) =>
          item.imei === vehicle.imei || (plateKey.length > 3 && normalizePlate(item.plate) === plateKey)
      ) ?? null
    );
  }, [data.vehicles, mileage, selectedId]);

  /** Programação do SGPO da equipe do veículo selecionado. */
  const selectedTeamPlan = useMemo(
    () => planDay?.teams.find((team) => team.vehicleId !== null && team.vehicleId === selectedId) ?? null,
    [planDay, selectedId]
  );

  // Obra da programação escolhida na lista: marca o local no mapa e mede a distância até o trajeto.
  const [focusWorkId, setFocusWorkId] = useState<number | null>(null);
  // Ponto do histórico escolhido para ver no mapa. `key` muda a cada clique, para reenquadrar o mesmo ponto.
  const [focusPoint, setFocusPoint] = useState<{ latitude: number; longitude: number; label: string; key: number } | null>(null);
  useEffect(() => {
    setFocusWorkId(null);
    setFocusPoint(null);
  }, [selectedId]);
  const showHistoryPoint = (latitude: number, longitude: number, label: string) => {
    setFocusWorkId(null);
    setFocusPoint({ latitude, longitude, label, key: Date.now() });
    setHistoryOpen(false);
    setSummaryMinimized(true);
    goToSection("operacao");
  };
  const focusWork = useMemo(
    () =>
      selectedTeamPlan?.works.find(
        (work) => work.id === focusWorkId && work.latitude !== null && work.longitude !== null
      ) ?? null,
    [focusWorkId, selectedTeamPlan]
  );
  const focusTarget = useMemo(
    () =>
      focusPoint
        ? { ...focusPoint, close: true }
        : focusWork
          ? { latitude: focusWork.latitude!, longitude: focusWork.longitude!, label: focusWork.city ?? "Obra" }
          : null,
    [focusPoint, focusWork]
  );
  const focusDistanceKm = useMemo(() => {
    if (!focusWork || !selectedVehicle) return null;
    const meters = distanceToRouteMeters(selectedVehicle.route, focusWork.latitude!, focusWork.longitude!);
    return meters === null ? null : meters / 1000;
  }, [focusWork, selectedVehicle]);

  /** Há Open API configurada? O painel ao vivo existe quando o dia escolhido é nulo. */
  const trackceoLive = liveAvailableFrom(data) || liveAvailable;

  /** Troca o mapa entre o ao vivo (day = null) e um dia do histórico importado. */
  const switchMapDay = (day: string | null) => {
    setCompare(null);
    knownTraces.current.clear();
    setPlaybackRoute([]);
    setPlaybackStops([]);
    setPlaying(false);
    setSelectedId(null);
    setSelectedDay(day);
    setTimeMenuOpen(false);
  };

  /** Veículo com GPS que corresponde à linha de análise (por id ou placa). */
  const findTraceVehicle = (vehicleId: string, plate: string) => {
    const plateKey = normalizePlate(plate);
    return data.vehicles.find(
      (vehicle) => vehicle.id === vehicleId || normalizePlate(vehicle.plate) === plateKey
    );
  };

  /** Abre o mapa no percurso do veículo no dia do evento. */
  const openEventTrace = (vehicleId: string, plate: string, day: string) => {
    const vehicle = findTraceVehicle(vehicleId, plate);
    if (!vehicle) return;
    const currentDay = selectedDay ?? data.selectedDay;
    if (day && day !== currentDay) {
      knownTraces.current.clear();
      setPlaybackRoute([]);
      setPlaybackStops([]);
      setPlaying(false);
      setSelectedDay(day);
    }
    selectVehicle(vehicle.id);
  };

  const insightPanelRef = useRef<HTMLDivElement | null>(null);

  const openInsightView = (view: AlertsInsightView) => {
    setAlertsView(view);
    setInsightVehicleId(null);
    if (view !== "todos") {
      window.requestAnimationFrame(() => {
        insightPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  };

  const insightRows = useMemo(() => {
    if (alertsView === "deslocamento") return stopInsights.deslocamento;
    if (alertsView === "postos") return stopInsights.postos;
    if (alertsView === "hoteis") return stopInsights.hoteis;
    if (alertsView === "paradas") return stopInsights.paradas;
    if (alertsView === "semParada") return stopInsights.audit.semParada;
    if (alertsView === "postoSemCartao") return stopInsights.audit.postoSemCartao;
    if (alertsView === "consumo") return stopInsights.audit.consumo;
    if (alertsView === "hodometro") return stopInsights.audit.hodometro;
    if (alertsView === "jornada") return stopInsights.audit.jornada;
    if (alertsView === "menosProdutivas") return stopInsights.menosProdutivas ?? [];
    if (alertsView === "foraDoCampo") return stopInsights.foraDoCampo ?? [];
    return [] as StopInsightRow[];
  }, [alertsView, stopInsights]);

  const insightSliceTotal = useMemo(() => {
    if (alertsView === "deslocamento") return stopInsights.totals.movingMinutes;
    if (alertsView === "postos") return stopInsights.totals.fuelMinutes;
    if (alertsView === "hoteis") return stopInsights.totals.hotelMinutes;
    if (alertsView === "paradas") return stopInsights.totals.fieldMinutes;
    return 0;
  }, [alertsView, stopInsights.totals]);

  const selectedInsight = useMemo(
    () => insightRows.find((row) => row.vehicleId === insightVehicleId) ?? null,
    [insightRows, insightVehicleId]
  );

  const insightViewLabel =
    alertsView === "deslocamento"
      ? "Deslocamento"
      : alertsView === "postos"
        ? "Paradas em postos"
        : alertsView === "hoteis"
          ? "Paradas em hotéis"
          : alertsView === "paradas"
            ? "Atividade em campo"
            : alertsView === "semParada"
              ? "Cartão sem parada"
              : alertsView === "postoSemCartao"
                ? "Posto sem cartão"
                : alertsView === "consumo"
                  ? "Consumo"
                  : alertsView === "hodometro"
                    ? "Hodômetro e GPS"
                    : alertsView === "jornada"
                      ? "Saída e chegada"
                      : alertsView === "menosProdutivas"
                        ? "Menos produtivas"
                        : alertsView === "foraDoCampo"
                          ? "Parado fora do campo"
                          : alertsView === "repeticao"
                            ? "Repetiu a região"
                            : "Alertas";

  const vehicleOrientations = useMemo(() => {
    if (!selectedInsight) return [] as OrientationNote[];
    return orientations
      .filter(
        (item) => item.vehicleId === selectedInsight.vehicleId && item.slice === alertsView
      )
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [alertsView, orientations, selectedInsight]);

  const exportRankingCsv = () => {
    downloadCsv(`pegasus-ranking-${alertsView}.csv`, [
      ["Posicao", "Placa", "Equipe", "Local", "Leitura", "TotalMin", "MaiorBlocoMin", "Eventos", "Fatia"],
      ...insightRows.map((row, index) => [
        String(index + 1),
        row.plate,
        insightVehicleLabel(row.plate, row.name),
        row.placeName,
        row.metricLabel ?? "",
        String(Math.round(row.totalMinutes)),
        String(Math.round(row.durationMinutes)),
        String(row.events?.length || row.stopCount),
        insightViewLabel
      ])
    ]);
  };

  const exportVehicleCsv = () => {
    if (!selectedInsight) return;
    downloadCsv(`pegasus-${selectedInsight.plate}-${alertsView}.csv`, [
      ["Placa", "Equipe", "Local", "Dia", "Entrou", "Saiu", "DuracaoMin", "NoRecorteMin"],
      ...(selectedInsight.events ?? []).map((event) => [
        selectedInsight.plate,
        insightVehicleLabel(selectedInsight.plate, selectedInsight.name),
        event.placeName,
        event.day,
        event.kind === "moving-day" ? "" : formatEventTime(event.arrivedAt),
        event.kind === "moving-day" ? "" : formatEventTime(event.departedAt),
        String(Math.round(event.durationMinutes)),
        String(Math.round(event.countedMinutes ?? event.durationMinutes))
      ])
    ]);
  };

  const saveOrientation = () => {
    if (!selectedInsight) return;
    const note = orientationDraft.trim();
    if (!note) return;
    const next: OrientationNote = {
      id: `${selectedInsight.vehicleId}-${Date.now()}`,
      vehicleId: selectedInsight.vehicleId,
      plate: selectedInsight.plate,
      slice: alertsView,
      note,
      createdAt: Date.now()
    };
    const list = [next, ...orientations].slice(0, 200);
    setOrientations(list);
    localStorage.setItem(ORIENTATION_KEY, JSON.stringify(list));
    setOrientationDraft("");
  };

  return (
    <div
      className={`app-shell ${mapMaximized ? "map-maximized" : ""} ${
        sidebarOpen ? "" : "sidebar-closed"
      }`}
    >
      <aside
        className={`sidebar night ${sidebarOpen ? "is-open" : ""}`}
        aria-hidden={!sidebarOpen}
        inert={!sidebarOpen ? true : undefined}
      >
        <SidebarCity />
        <div className="brand-row">
          <div className="brand">
            <img className="brand-logo" src="/brand/pegasus.png" alt="" aria-hidden="true" width="44" height="37" />
            <span>Pegasus</span>
          </div>
          <button
            className="close-sidebar"
            onClick={() => setSidebarOpen(false)}
            aria-label="Fechar menu lateral"
            title="Fechar menu"
          >
            <X size={18} />
          </button>
        </div>
        <nav aria-label="Navegação principal">
          <button
            type="button"
            className={`nav-item ${activeSection === "operacao" || activeSection === "historico" ? "active" : ""}`}
            onClick={() => goToSection("operacao")}
          >
            <Map size={19} />
            <span>Visão operacional</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeSection === "controle" ? "active" : ""}`}
            onClick={() => goToSection("controle")}
          >
            <UserCog size={19} />
            <span>Controle de equipes</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeSection === "analises" ? "active" : ""}`}
            onClick={() => goToSection("analises")}
          >
            <BarChart3 size={19} />
            <span>Análises</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeSection === "alertas" && alertsView !== "repeticao" ? "active" : ""}`}
            onClick={openAlertsPage}
          >
            <Bell size={19} />
            <span>Alertas</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeSection === "alertas" && alertsView === "repeticao" ? "active" : ""}`}
            onClick={openRepetitionRanking}
          >
            <GitCompareArrows size={19} />
            <span>Repetição de região</span>
          </button>
        </nav>
        <div className="sidebar-bottom">
          <button
            type="button"
            className={`nav-item ${activeSection === "configuracoes" ? "active" : ""}`}
            onClick={() => goToSection("configuracoes")}
          >
            <Settings size={19} />
            <span>Configurações</span>
            {mileage?.suspects?.length ? (
              <b className="nav-count" title={`${mileage.suspects.length} hodômetros para conferir`}>
                {mileage.suspects.length}
              </b>
            ) : null}
          </button>
          <div className="operator">
            <span className="avatar">IO</span>
            <span>
              <strong>Italo Operações</strong>
              <small>Administrador</small>
            </span>
          </div>
        </div>
      </aside>
      {sidebarOpen && isCompact && (
        <button className="backdrop" onClick={() => setSidebarOpen(false)} aria-label="Fechar menu" />
      )}

      <main className="workspace" id="operacao">
        <header className="topbar" data-syncing={refreshing || Boolean(syncStatus?.running || fuelSync?.running) || undefined}>
          <div className="topbar-leading">
            {!sidebarOpen && (
              <button
                className="menu-toggle-button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Abrir menu lateral"
                title="Abrir menu"
              >
                <Menu size={20} />
              </button>
            )}
            <div className="topbar-copy">
              <h1 className="sr-only">Operação</h1>
              <div className="topbar-meta" aria-label="Fonte e atualização">
                <span
                  className={`topbar-chip ${
                    data.source === "import"
                      ? "is-history"
                      : data.source === "demo"
                        ? "is-demo"
                        : "is-live"
                  }`}
                >
                  <i />
                  {data.source === "demo"
                    ? "Demonstração"
                    : data.source === "import"
                      ? data.importKind === "route"
                        ? "Percurso Trackceo"
                        : "Excesso de velocidade"
                      : "Trackceo ao vivo"}
                </span>
                {fuelSync?.needsOtp ? (
                  <span className="topbar-chip is-history">
                    <i />
                    Código do Sou Log
                  </span>
                ) : fuelSync?.running ? (
                  <span className="topbar-chip is-history">
                    <i />
                    {fuelSync.message}
                  </span>
                ) : syncStatus?.running ? (
                  <span className="topbar-chip is-history">
                    <i />
                    {syncStatus.message}
                  </span>
                ) : fuelSync?.state === "error" ? (
                  <button
                    type="button"
                    className="topbar-chip is-quiet is-action"
                    title="Ver detalhes em Configurações"
                    onClick={() => {
                      setSettingsOpen(true);
                      setActiveSection("configuracoes");
                    }}
                  >
                    Sou Log indisponível
                  </button>
                ) : syncStatus?.state === "error" ? (
                  <span className="topbar-chip is-quiet">{syncStatus.message}</span>
                ) : syncStatus?.state === "ok" ? (
                  <span className="topbar-chip is-quiet">
                    Histórico {syncStatus.finishedLabel ?? "atualizado"}
                  </span>
                ) : null}
                <span className="topbar-updated">
                  atualizado {relativeTime(data.generatedAt)}
                </span>
              </div>
            </div>
          </div>
          <div className="topbar-actions">
            <button
              className="teams-trigger"
              onClick={() => goToSection("equipes")}
              aria-label={`Abrir lista de ${data.vehicles.length} equipes`}
            >
              <Users size={17} />
              <span>{data.vehicles.length} equipes</span>
            </button>
            <button
              className="icon-button"
              onClick={() => void refreshReports()}
              disabled={refreshing || Boolean(syncStatus?.running || fuelSync?.running)}
              aria-label="Atualizar dados"
              title="Atualizar dados"
            >
              <RefreshCw size={18} className={refreshing ? "spin" : ""} />
            </button>
            <button
              className="icon-button notification-button"
              aria-label="Abrir página de alertas"
              onClick={openAlertsPage}
            >
              <Bell size={18} />
              {data.alerts.length > 0 && <span>{data.alerts.length}</span>}
            </button>
            <ThemeToggle theme={theme} onToggle={toggleTheme} />
          </div>
        </header>

        {activeSection === "controle" ? (
          <TeamControlPage onSaved={() => void loadDashboard(true)} />
        ) : activeSection === "alertas" ? (
          <section className={`alerts-page${alertsView === "repeticao" ? " is-repetition" : ""}`} aria-label="Alertas da operação">
            <div className="alerts-page-header">
              <div className="alerts-page-heading">
                <div className="alerts-page-copy">
                  <h2>
                    {alertsView === "repeticao"
                      ? "Repetição de região"
                      : analysisScope === "month"
                        ? "Análise do mês"
                        : analysisScope === "range"
                          ? "Análise do período"
                          : "Análise do dia"}
                  </h2>
                  <p>
                    {alertsView === "repeticao"
                      ? "Equipes que voltaram à mesma região em dias seguidos, com o deslocamento entre onde dormiram e a área de serviço."
                      : "Tempo, combustível, cartão contra o GPS e atividade em campo · "}
                    {alertsView === "repeticao" ? null : (<>
                    {formatNumber(stopInsights.meta.teamCount)} equipes
                    {stopInsights.meta.dayCount > 1
                      ? ` · ${stopInsights.meta.dayCount} dias`
                      : ""}
                    {rangeLoading
                      ? " · agregando…"
                      : rangeAnalytics?.placesReady === false
                        ? " · atualizando postos e hotéis…"
                        : ""}
                    </>)}
                  </p>
                </div>
                <div className="alerts-page-summary">
                  <span className="critical">
                    <b>
                      {analysisScope === "day"
                        ? analytics.alertBreakdown.critical
                        : stopInsights.meta.alertCritical}
                    </b>
                    <small>Críticos</small>
                  </span>
                  <span className="warning">
                    <b>{stopInsights.postos.length}</b>
                    <small>Em postos</small>
                  </span>
                  <span className="info">
                    <b>{stopInsights.hoteis.length}</b>
                    <small>Em hotéis</small>
                  </span>
                </div>
              </div>

              <div className="analysis-toolbar">
                <div className="analysis-scope" role="tablist" aria-label="Recorte da análise">
                  {(
                    [
                      ["day", "Dia"],
                      ["range", "Período"],
                      ["month", "Mês"]
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      role="tab"
                      aria-selected={analysisScope === value}
                      className={analysisScope === value ? "active" : undefined}
                      onClick={() => {
                        setAnalysisScope(value);
                        setInsightVehicleId(null);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="analysis-controls">
                  {analysisScope === "day" && availableDays.length > 0 && (
                    <label className="analysis-picker">
                      <span className="sr-only">Selecionar dia</span>
                      <select
                        value={selectedDay ?? data.selectedDay ?? ""}
                        aria-label="Selecionar dia da análise"
                        onChange={(event) => {
                          const day = event.target.value;
                          // Vazio = "Hoje · ao vivo" (só existe com a Open API disponível).
                          if (!day) {
                            if (trackceoLive && data.source !== "trackceo") switchMapDay(null);
                            return;
                          }
                          if (day === (selectedDay ?? data.selectedDay)) return;
                          switchMapDay(day);
                        }}
                      >
                        {trackceoLive ? <option value="">Hoje · ao vivo</option> : null}
                        {availableDays
                          .slice()
                          .reverse()
                          .map((day) => (
                            <option key={`analysis-day-${day}`} value={day}>
                              {formatDayLabel(day)}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}

                  {analysisScope === "month" && (
                    <label className="analysis-picker">
                      <span className="sr-only">Selecionar mês</span>
                      <select
                        value={analysisMonth ?? ""}
                        aria-label="Selecionar mês da análise"
                        onChange={(event) => setAnalysisMonth(event.target.value || null)}
                      >
                        {availableMonths.map((month) => (
                          <option key={month.id} value={month.id}>
                            {month.label} · {month.dayCount} dias
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {analysisScope === "range" && (
                    <div className="analysis-range-pickers">
                      <label className="analysis-picker">
                        <span>De</span>
                        <select
                          value={analysisFrom ?? ""}
                          aria-label="Início do período"
                          onChange={(event) => {
                            const next = event.target.value || null;
                            setAnalysisFrom(next);
                            if (next && analysisTo && next > analysisTo) setAnalysisTo(next);
                          }}
                        >
                          {availableDays.map((day) => (
                            <option key={`from-${day}`} value={day}>
                              {formatDayLabel(day)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <span className="analysis-range-sep" aria-hidden="true">
                        →
                      </span>
                      <label className="analysis-picker">
                        <span>Até</span>
                        <select
                          value={analysisTo ?? ""}
                          aria-label="Fim do período"
                          onChange={(event) => {
                            const next = event.target.value || null;
                            setAnalysisTo(next);
                            if (next && analysisFrom && next < analysisFrom) {
                              setAnalysisFrom(next);
                            }
                          }}
                        >
                          {availableDays.map((day) => (
                            <option key={`to-${day}`} value={day}>
                              {formatDayLabel(day)}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {alertsView === "todos" ? (
              <>
            <div className="alerts-analytics">

              <div className="alerts-analytics-hero">
                <TimeAllocationDonut
                  slices={timeSlices}
                  centerLabel="Tempo total"
                  activeId={null}
                  onSelect={(id: TimeSliceId) => {
                    if (id === "moving") openInsightView("deslocamento");
                    else if (id === "fuel") openInsightView("postos");
                    else if (id === "hotel") openInsightView("hoteis");
                    else if (id === "field") openInsightView("paradas");
                  }}
                />
              </div>

              <div className="alerts-analytics-side">
                <div className="alerts-kpi-grid">
                  <button
                    type="button"
                    className="alerts-kpi-card"
                    onClick={() => openInsightView("deslocamento")}
                  >
                    <small>Deslocamento</small>
                    <b>{formatDurationMinutes(stopInsights.totals.movingMinutes)}</b>
                    <span>{analystNotes.movingShare.toFixed(0)}% do tempo · detalhar</span>
                  </button>
                  <button
                    type="button"
                    className="alerts-kpi-card"
                    onClick={() => openInsightView("postos")}
                  >
                    <small>Parado em postos</small>
                    <b>{formatDurationMinutes(stopInsights.totals.fuelMinutes)}</b>
                    <span>{stopInsights.totals.fuelTeams} equipes · detalhar</span>
                  </button>
                  <button
                    type="button"
                    className="alerts-kpi-card"
                    onClick={() => openInsightView("hoteis")}
                  >
                    <small>Parado em hotéis</small>
                    <b>{formatDurationMinutes(stopInsights.totals.hotelMinutes)}</b>
                    <span>{stopInsights.totals.hotelTeams} equipes · detalhar</span>
                  </button>
                  <button
                    type="button"
                    className="alerts-kpi-card"
                    onClick={() => openInsightView("paradas")}
                  >
                    <small>Atividade em campo</small>
                    <b>{formatDurationMinutes(stopInsights.totals.fieldMinutes)}</b>
                    <span>{analystNotes.fieldShare.toFixed(0)}% · detalhar</span>
                  </button>
                  <button
                    type="button"
                    className="alerts-kpi-card"
                    onClick={() => openInsightView("semParada")}
                  >
                    <small>Cartão sem parada</small>
                    <b>{formatNumber(stopInsights.audit.unmatchedCount)}</b>
                    <span>{stopInsights.audit.semParada.length} equipes · detalhar</span>
                  </button>
                  <button
                    type="button"
                    className="alerts-kpi-card"
                    onClick={() => openInsightView("postoSemCartao")}
                  >
                    <small>Posto sem cartão</small>
                    <b>{formatNumber(stopInsights.audit.stationOnlyCount)}</b>
                    <span>{stopInsights.audit.postoSemCartao.length} equipes · detalhar</span>
                  </button>
                  <button
                    type="button"
                    className="alerts-kpi-card"
                    onClick={() => openInsightView("consumo")}
                  >
                    <small>Consumo por equipe</small>
                    <b>
                      {stopInsights.audit.fleetKmPerLiter > 0
                        ? `${formatNumber(stopInsights.audit.fleetKmPerLiter, 1)} km/L`
                        : "—"}
                    </b>
                    <span>{stopInsights.audit.consumo.length} equipes com cartão · detalhar</span>
                  </button>
                  <article>
                    <small>Gasto combustível</small>
                    <b>
                      {stopInsights.totals.spend > 0
                        ? formatCurrency(stopInsights.totals.spend)
                        : "—"}
                    </b>
                    <span>
                      {stopInsights.totals.liters > 0
                        ? `${formatNumber(stopInsights.totals.liters, 0)} L · ${stopInsights.totals.refillCount} txs`
                        : "Sem cartão no recorte"}
                    </span>
                  </article>
                  <article>
                    <small>Eficiência</small>
                    <b>
                      {analystNotes.kmPerLiter > 0
                        ? `${formatNumber(analystNotes.kmPerLiter, 1)} km/L`
                        : `${formatNumber(stopInsights.totals.distanceKm, 0)} km`}
                    </b>
                    <span>
                      {analystNotes.costPerKm > 0
                        ? `${formatCurrency(analystNotes.costPerKm)}/km`
                        : analystNotes.costPerLiter > 0
                          ? `${formatCurrency(analystNotes.costPerLiter)}/L`
                          : "Distância do recorte"}
                    </span>
                  </article>
                </div>

                <div className="alerts-analyst-notes">
                  <strong>Resumo</strong>
                  <p className="alerts-analyst-lead">{analystNotes.lead}</p>
                  {analystNotes.facts.length ? (
                    <ul>
                      {analystNotes.facts.map((fact) => (
                        <li key={fact.key}>
                          {fact.view ? (
                            <button type="button" onClick={() => openInsightView(fact.view!)}>
                              <span>{fact.text}</span>
                              {fact.detail ? <small>{fact.detail}</small> : null}
                            </button>
                          ) : (
                            <>
                              <span>{fact.text}</span>
                              {fact.detail ? <small>{fact.detail}</small> : null}
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {analystNotes.caveat ? (
                    <p className="alerts-analyst-caveat">{analystNotes.caveat}</p>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="alerts-views" aria-label="Visões de alertas">
              {(
                [
                  ["todos", "Todos os alertas"],
                  ["deslocamento", "Deslocamento"],
                  ["postos", "Paradas em postos"],
                  ["hoteis", "Paradas em hotéis"],
                  ["paradas", "Atividade em campo"],
                  ["menosProdutivas", "Menos produtivas"],
                  ["foraDoCampo", "Parado fora do campo"],
                  ["repeticao", "Repetiu a região"],
                  ["semParada", "Cartão sem parada"],
                  ["postoSemCartao", "Posto sem cartão"],
                  ["consumo", "Consumo"],
                  ["hodometro", "Hodômetro e GPS"],
                  ["jornada", "Saída e chegada"]
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={alertsView === value ? "active" : ""}
                  onClick={() => openInsightView(value)}
                >
                  {value === "postos" ? (
                    <Fuel size={15} />
                  ) : value === "hoteis" ? (
                    <BedDouble size={15} />
                  ) : value === "paradas" || value === "menosProdutivas" || value === "foraDoCampo" ? (
                    <Clock3 size={15} />
                  ) : value === "deslocamento" ? (
                    <Route size={15} />
                  ) : value === "consumo" || value === "hodometro" ? (
                    <Fuel size={15} />
                  ) : value === "jornada" ? (
                    <Clock3 size={15} />
                  ) : value === "semParada" || value === "postoSemCartao" ? (
                    <Fuel size={15} />
                  ) : (
                    <Bell size={15} />
                  )}
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="alerts-toolbar">
              <label className="search-field alerts-search">
                <Search size={17} />
                <input
                  type="search"
                  placeholder="Buscar placa, equipe ou detalhe"
                  value={alertSearch}
                  onChange={(event) => setAlertSearch(event.target.value)}
                />
              </label>
              <div className="status-filters" aria-label="Filtrar alertas por severidade">
                {(
                  [
                    ["all", "Todos"],
                    ["critical", "Críticos"],
                    ["warning", "Alertas"],
                    ["info", "Info"]
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={alertSeverityFilter === value ? "active" : ""}
                    onClick={() => setAlertSeverityFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
              </>
            ) : null}

            {alertsView === "repeticao" ? (
              <RepetitionRanking vehicles={data.vehicles} theme={theme} onCompare={startCompare} />
            ) : alertsView === "todos" ? (
              <div className="alerts-table" role="list">
                {filteredAlerts.length ? (
                  filteredAlerts.map((alert) => {
                    const vehicle = data.vehicles.find((item) => item.id === alert.vehicleId);
                    return (
                      <article
                        className={`alerts-row ${alert.severity}`}
                        key={alert.id}
                        role="listitem"
                      >
                        <span className="severity-icon">
                          {alert.severity === "critical" ? (
                            <AlertTriangle size={17} />
                          ) : alert.severity === "warning" ? (
                            <Clock3 size={17} />
                          ) : (
                            <Route size={17} />
                          )}
                        </span>
                        <div className="alerts-row-copy">
                          <strong>{alert.title}</strong>
                          <span>{vehicle?.name ?? alert.vehicleId}</span>
                          <small>{alert.detail}</small>
                        </div>
                        <div className="alerts-row-meta">
                          <time dateTime={new Date(alert.occurredAt).toISOString()}>
                            {formatEventTime(alert.occurredAt)}
                          </time>
                          <button type="button" onClick={() => openAlertOnMap(alert.vehicleId)}>
                            Ver no mapa
                          </button>
                        </div>
                      </article>
                    );
                  })
                ) : (
                  <div className="clear-state alerts-empty">
                    <Bell size={28} />
                    <strong>Nenhum alerta neste filtro</strong>
                    <span>Ajuste a busca ou a severidade para ver outros registros.</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="insight-page" ref={insightPanelRef}>
                <div className="insight-page-head">
                  <button
                    type="button"
                    className="insight-back"
                    onClick={() =>
                      selectedInsight ? setInsightVehicleId(null) : openInsightView("todos")
                    }
                  >
                    <ChevronLeft size={16} />
                    {selectedInsight ? "Voltar ao ranking" : "Voltar à análise"}
                  </button>
                  <div className="insight-page-title">
                    <strong>
                      {selectedInsight
                        ? insightVehicleLabel(selectedInsight.plate, selectedInsight.name)
                        : `Ranking · ${insightViewLabel}`}
                    </strong>
                    <span>
                      {selectedInsight
                        ? `${insightViewLabel} · ${selectedInsight.metricLabel || formatDurationMinutes(selectedInsight.totalMinutes)} · ${selectedInsight.events?.length ?? 0} eventos`
                          : alertsView === "jornada"
                          ? `${insightRows.length} equipes · só dias com movimentação`
                          : alertsView === "menosProdutivas"
                            ? `${insightRows.length} equipes · sem movimentação não trabalhou`
                            : alertsView === "foraDoCampo"
                              ? `${insightRows.length} equipes · mais tempo parado em posto e hotel`
                          : alertsView === "consumo"
                            ? `${insightRows.length} equipes · menor km/L primeiro`
                            : alertsView === "hodometro"
                              ? `${insightRows.length} equipes · maior diferença entre hodômetro e GPS primeiro`
                              : alertsView === "semParada" || alertsView === "postoSemCartao"
                                ? `${insightRows.length} equipes no recorte · clique para abrir os registros`
                            : `${insightRows.length} veículos · ${formatDurationMinutes(insightSliceTotal)} no recorte · clique para ver entrou/saiu`}
                    </span>
                  </div>
                  <label className="search-field alerts-search insight-page-search">
                    <Search size={17} />
                    <input
                      type="search"
                      placeholder="Buscar placa, equipe ou local"
                      value={alertSearch}
                      onChange={(event) => setAlertSearch(event.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="insight-map-btn"
                    onClick={selectedInsight ? exportVehicleCsv : exportRankingCsv}
                  >
                    <Download size={15} />
                    Exportar CSV
                  </button>
                </div>

            {selectedInsight ? (
              <div className="insight-detail">
                <div className="insight-detail-head">
                  <div className="insight-detail-title">
                    <strong>
                      {alertsView === "jornada"
                        ? "Primeira saída e última chegada"
                        : alertsView === "hodometro"
                          ? "Leituras de hodômetro"
                          : alertsView === "consumo"
                            ? "Distância, litros e consumo"
                            : "Horários de parada e saída"}
                    </strong>
                    <span>
                      {selectedInsight.durationMinutes > 0
                        ? `Maior bloco ${formatDurationMinutes(selectedInsight.durationMinutes)}`
                        : "Eventos do período"}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="insight-map-btn"
                    onClick={() => openAlertOnMap(selectedInsight.vehicleId)}
                  >
                    Ver no mapa
                  </button>
                </div>

                <div className="insight-events" role="list">
                  {(selectedInsight.events ?? []).length ? (
                    (selectedInsight.events ?? []).map((event, index) => (
                      <article
                        className="insight-event-row"
                        key={`${selectedInsight.vehicleId}-${event.arrivedAt}-${index}`}
                        role="listitem"
                      >
                        <div className="insight-event-place">
                          <strong>{event.placeName}</strong>
                          <span>
                            {event.kind === "moving-day"
                              ? formatDayLabel(event.day)
                              : event.day
                                ? formatDayLabel(event.day)
                                : "—"}
                            {event.liters && event.liters > 0
                              ? ` · ${event.liters.toLocaleString("pt-BR", {
                                  maximumFractionDigits: 1
                                })} L`
                              : ""}
                          </span>
                        </div>
                        <div className="insight-event-times">
                          {event.kind === "moving-day" ? (
                            alertsView === "consumo" ? (
                              <>
                                <span>
                                  <small>Leitura</small>
                                  <b>{event.placeName}</b>
                                </span>
                                <span>
                                  <small>Consumo</small>
                                  <b>{selectedInsight.metricLabel || "—"}</b>
                                </span>
                              </>
                            ) : (
                              <>
                                <span>
                                  <small>Dia</small>
                                  <b>{formatDayLabel(event.day)}</b>
                                </span>
                                <span>
                                  <small>Tempo</small>
                                  <b>{formatDurationMinutes(event.durationMinutes)}</b>
                                </span>
                              </>
                            )
                          ) : event.kind === "shift" ? (
                            <>
                              <span>
                                <small>Saída</small>
                                <b>{formatEventTime(event.arrivedAt)}</b>
                              </span>
                              <span>
                                <small>Chegada</small>
                                <b>{formatEventTime(event.departedAt)}</b>
                              </span>
                            </>
                          ) : event.kind === "odometer" ? (
                            <>
                              <span>
                                <small>Cartão</small>
                                <b>{formatEventTime(event.arrivedAt)}</b>
                              </span>
                              <span>
                                <small>Hodômetro</small>
                                <b>{event.placeName.split("hodômetro ").at(-1) || event.placeName}</b>
                              </span>
                            </>
                          ) : event.kind === "refill" ? (
                            <>
                              <span>
                                <small>Cartão</small>
                                <b>{formatEventTime(event.arrivedAt)}</b>
                              </span>
                              <span>
                                <small>Litros</small>
                                <b>
                                  {event.liters && event.liters > 0
                                    ? `${event.liters.toLocaleString("pt-BR", {
                                        maximumFractionDigits: 1
                                      })} L`
                                    : "—"}
                                </b>
                              </span>
                            </>
                          ) : (
                            <>
                              <span>
                                <small>Entrou</small>
                                <b>{formatEventTime(event.arrivedAt)}</b>
                              </span>
                              <span>
                                <small>Saiu</small>
                                <b>{formatEventTime(event.departedAt)}</b>
                              </span>
                              <span>
                                <small>Duração</small>
                                <b>{formatDurationMinutes(event.durationMinutes)}</b>
                              </span>
                              {event.countedMinutes != null &&
                              event.countedMinutes !== event.durationMinutes ? (
                                <span>
                                  <small>No recorte</small>
                                  <b>{formatDurationMinutes(event.countedMinutes)}</b>
                                </span>
                              ) : null}
                            </>
                          )}
                        </div>
                        {event.day
                          ? (() => {
                              const traceVehicle = findTraceVehicle(
                                selectedInsight.vehicleId,
                                selectedInsight.plate
                              );
                              const label = traceVehicle
                                ? `Ver percurso do veículo em ${formatDayLabel(event.day)}`
                                : "Placa fora do relatório de GPS: sem percurso para exibir";
                              return (
                                <button
                                  type="button"
                                  className="insight-trace-btn"
                                  title={label}
                                  aria-label={label}
                                  disabled={!traceVehicle}
                                  onClick={() =>
                                    openEventTrace(
                                      selectedInsight.vehicleId,
                                      selectedInsight.plate,
                                      event.day
                                    )
                                  }
                                >
                                  <CarFront size={18} aria-hidden="true" />
                                </button>
                              );
                            })()
                          : null}
                      </article>
                    ))
                  ) : (
                    <div className="clear-state alerts-empty">
                      <Clock3 size={28} />
                      <strong>Sem eventos detalhados</strong>
                      <span>Não há horários de entrada/saída para este veículo nesta fatia.</span>
                    </div>
                  )}
                </div>

                <form
                  className="insight-orientation"
                  onSubmit={(event) => {
                    event.preventDefault();
                    saveOrientation();
                  }}
                >
                  <strong>Registrar orientação</strong>
                  <textarea
                    value={orientationDraft}
                    onChange={(event) => setOrientationDraft(event.target.value)}
                    placeholder="O que foi orientado, combinado ou justificado nesta equipe"
                    rows={3}
                  />
                  <button type="submit" disabled={!orientationDraft.trim()}>
                    Salvar orientação
                  </button>
                  {vehicleOrientations.length ? (
                    <ul>
                      {vehicleOrientations.map((item) => (
                        <li key={item.id}>
                          <time dateTime={new Date(item.createdAt).toISOString()}>
                            {formatEventTime(item.createdAt)}
                          </time>
                          <span>{item.note}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <small>Nenhuma orientação registrada para esta equipe nesta fatia.</small>
                  )}
                </form>
              </div>
            ) : (
              <div className="alerts-table insight-ranking" role="list">
                {insightRows.length ? (
                  insightRows.map((row, index) => {
                    const share =
                      insightSliceTotal > 0
                        ? (row.totalMinutes / insightSliceTotal) * 100
                        : 0;
                    return (
                      <article
                        className={`alerts-row insight-row is-clickable ${
                          alertsView === "postos"
                            ? "fuel"
                            : alertsView === "hoteis"
                              ? "hotel"
                              : alertsView === "deslocamento"
                                ? "moving"
                                : "warning"
                        }`}
                        key={`${alertsView}-${row.vehicleId}`}
                        role="listitem"
                        onClick={() => setInsightVehicleId(row.vehicleId)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            setInsightVehicleId(row.vehicleId);
                          }
                        }}
                        tabIndex={0}
                      >
                        <span className="insight-rank">{index + 1}</span>
                        <div className="alerts-row-copy">
                          <strong>
                            {insightVehicleLabel(row.plate, row.name)}
                          </strong>
                          <span>{insightViewLabel}</span>
                          <small>
                            {row.placeName}
                            {alertsView === "postos" && row.liters && row.liters > 0
                              ? ` · ${row.liters.toLocaleString("pt-BR", {
                                  maximumFractionDigits: 1
                                })} L`
                              : ""}
                            {row.durationMinutes > 0
                              ? ` · maior ${formatDurationMinutes(row.durationMinutes)}`
                              : ""}
                            {` · ${row.events?.length || row.stopCount} eventos`}
                            {share > 0 ? ` · ${share.toFixed(1)}% da fatia` : ""}
                          </small>
                        </div>
                        <div className="alerts-row-meta">
                          <strong className="insight-total">
                            {row.metricLabel || formatDurationMinutes(row.totalMinutes)}
                          </strong>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              openAlertOnMap(row.vehicleId);
                            }}
                          >
                            Ver no mapa
                          </button>
                        </div>
                      </article>
                    );
                  })
                ) : (
                  <div className="clear-state alerts-empty">
                    {alertsView === "postos" ? (
                      <Fuel size={28} />
                    ) : alertsView === "hoteis" ? (
                      <BedDouble size={28} />
                    ) : alertsView === "deslocamento" ? (
                      <Route size={28} />
                    ) : (
                      <Clock3 size={28} />
                    )}
                    <strong>
                      {alertsView === "postos"
                        ? "Nenhuma parada em posto encontrada"
                        : alertsView === "hoteis"
                          ? "Nenhuma parada em hotel encontrada"
                            : alertsView === "deslocamento"
                              ? "Nenhum deslocamento encontrado"
                              : alertsView === "semParada"
                                ? "Nenhum abastecimento sem parada"
                                : alertsView === "postoSemCartao"
                                  ? "Nenhuma parada em posto sem cartão"
                                  : alertsView === "consumo"
                                    ? "Nenhum consumo para calcular"
                                    : alertsView === "hodometro"
                                      ? "Sem duas leituras de hodômetro"
                                      : alertsView === "jornada"
                                        ? "Nenhuma equipe se movimentou no recorte"
                                        : alertsView === "menosProdutivas"
                                          ? "Nenhuma equipe no recorte"
                                          : alertsView === "foraDoCampo"
                                            ? "Nenhuma parada fora do campo"
                                            : "Nenhuma atividade em campo encontrada"}
                    </strong>
                    <span>
                      {alertsView === "postos"
                        ? "Usa cartão de combustível e proximidade GPS com postos."
                        : alertsView === "hoteis"
                          ? "A correlação usa proximidade GPS com hotéis do mapa."
                          : alertsView === "deslocamento"
                            ? "Soma o tempo em movimento reportado por equipe no recorte."
                            : alertsView === "semParada"
                              ? "Lista o cartão quando o GPS não registra parada no horário do abastecimento."
                              : alertsView === "postoSemCartao"
                                ? "Paradas no posto sem transação do cartão no mesmo horário."
                                : alertsView === "consumo"
                                  ? "Divide a distância do GPS pelos litros do cartão em cada equipe."
                                  : alertsView === "hodometro"
                                    ? "A diferença aparece quando a equipe tem pelo menos dois abastecimentos com hodômetro."
                                    : alertsView === "jornada"
                                      ? "Marca a primeira saída e a última chegada só nos dias em que o carro se movimentou."
                                      : alertsView === "menosProdutivas"
                                        ? "Sem movimentação, a equipe não trabalhou no dia. Depois vem o menor tempo em campo."
                                        : alertsView === "foraDoCampo"
                                          ? "Soma o tempo parado em posto e em hotel."
                                          : "Paradas fora de posto/hotel entram como atividade em campo."}
                    </span>
                  </div>
                )}
              </div>
            )}
              </div>
            )}

          </section>
        ) : (
          <>
        {error && (
          <div className="error-banner" role="alert">
            <AlertTriangle size={18} />
            <span>
              <strong>Não foi possível atualizar a operação.</strong> {error}
            </span>
            <button onClick={() => void loadDashboard()}>Tentar novamente</button>
          </div>
        )}

        <section className="operation-grid">
          <div className="map-panel">
            <div className="map-toolbar">
              <div className="map-title">
                <h2>Rotas em execução</h2>
                <span className={data.source === "import" ? "status-historical" : undefined}>
                  <i className={data.source === "import" ? "history-dot" : "live-dot"} />
                  {data.source === "import"
                    ? data.importKind === "route"
                      ? "histórico"
                      : "histórico importado"
                    : "ao vivo"}
                </span>
              </div>
              <div className="map-actions">
                <div className="time-control">
                  <button
                    className="compact-button"
                    onClick={() => setTimeMenuOpen((open) => !open)}
                    aria-expanded={timeMenuOpen}
                    aria-label={
                      data.source === "import" && data.availableDays?.length
                        ? `Dia ${formatDayLabel(selectedDay ?? data.selectedDay)}`
                        : "Período do mapa"
                    }
                  >
                    <Clock3 size={15} />
                    {data.source === "import" && data.availableDays?.length
                      ? formatDayLabel(selectedDay ?? data.selectedDay)
                      : timeRange === "today"
                        ? "Hoje"
                        : timeRange === "4h"
                          ? "Últimas 4 h"
                          : "Última hora"}
                    <ChevronDown size={14} />
                  </button>
                  {timeMenuOpen && (
                    <div
                      className={
                        data.availableDays?.length ? "time-menu time-menu-days" : "time-menu"
                      }
                    >
                      {data.source === "import" && trackceoLive ? (
                        <button className="time-menu-live" onClick={() => switchMapDay(null)}>
                          Hoje · ao vivo
                        </button>
                      ) : null}
                      {data.source !== "import"
                        ? (
                            [
                              ["today", "Hoje"],
                              ["4h", "Últimas 4 horas"],
                              ["1h", "Última hora"]
                            ] as const
                          ).map(([value, label]) => (
                            <button
                              key={value}
                              onClick={() => {
                                setTimeRange(value);
                                setTimeMenuOpen(false);
                              }}
                            >
                              {label}
                            </button>
                          ))
                        : null}
                      {data.availableDays?.length ? (
                        <>
                          {data.source !== "import" ? (
                            <span className="time-menu-heading">Histórico</span>
                          ) : null}
                          {data.availableDays.length >= 2 ? (
                            <button
                              className="time-menu-compare"
                              onClick={() => {
                                setTimeMenuOpen(false);
                                setCompareOpen(true);
                              }}
                            >
                              <GitCompareArrows size={15} aria-hidden="true" />
                              Comparar dias
                            </button>
                          ) : null}
                          {data.availableDays
                            .slice()
                            .reverse()
                            .map((day) => (
                              <button
                                key={day}
                                className={
                                  data.source === "import" &&
                                  (selectedDay ?? data.selectedDay) === day
                                    ? "active"
                                    : undefined
                                }
                                onClick={() => {
                                  if (data.source === "import" && (selectedDay ?? data.selectedDay) === day) {
                                    setTimeMenuOpen(false);
                                    return;
                                  }
                                  switchMapDay(day);
                                }}
                              >
                                {formatDayLabel(day)}
                              </button>
                            ))}
                        </>
                      ) : null}
                    </div>
                  )}
                </div>
                <Segmented
                  label="Fundo do mapa"
                  value={basemap}
                  onChange={setBasemap}
                  options={[
                    { value: "dark", label: "Mapa", icon: <Map size={15} aria-hidden="true" /> },
                    { value: "satellite", label: "Satélite", icon: <Satellite size={15} aria-hidden="true" /> }
                  ]}
                />
                <div className="layer-group" role="group" aria-label="Camadas do mapa">
                  <LayerToggle icon={<Fuel size={15} aria-hidden="true" />} label="Postos" on={showFuelStations} onToggle={() => setShowFuelStations((value) => !value)} />
                  <LayerToggle icon={<Warehouse size={15} aria-hidden="true" />} label="Bases" on={showBases} onToggle={() => setShowBases((value) => !value)} />
                  <LayerToggle icon={<BedDouble size={15} aria-hidden="true" />} label="Hotéis" on={showHotels} onToggle={() => setShowHotels((value) => !value)} />
                </div>
                <button
                  className="compact-button"
                  onClick={() => setMapMaximized((value) => !value)}
                  aria-label={mapMaximized ? "Restaurar layout" : "Maximizar mapa"}
                  title={mapMaximized ? "Restaurar layout" : "Maximizar mapa"}
                >
                  {mapMaximized ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                  <span className="map-chrome-label">
                    {mapMaximized ? "Restaurar" : "Maximizar"}
                  </span>
                </button>
              </div>
            </div>

          <div className={`map-area${compare ? " is-comparing" : ""}`}>
            {compare ? (
              <ComparePanel
                selection={compare}
                loading={compareData.loading}
                days={compareData.days}
                pairs={compareData.pairs}
                missing={compareData.missing}
                hidden={compareHidden.hidden}
                onToggleDay={compareHidden.toggle}
                onClose={() => {
                  setCompare(null);
                  compareHidden.reset();
                }}
                onChange={() => setCompareOpen(true)}
                formatDay={formatDayLabel}
              />
            ) : null}
            {loading ? (
              <GateLoader label="Carregando a operação" />
            ) : data.vehicles.length ? (
              <Suspense fallback={<GateLoader label="Carregando o mapa" />}>
                <OperationsMap
                  vehicles={compare ? NO_VEHICLES : mappedVehicles}
                  selectedId={compare ? null : selectedId}
                  onSelect={selectVehicle}
                  playbackRoute={playbackRoute}
                  playbackStops={journeyPoints}
                  playbackProgress={playbackProgress}
                  playbackProgressRef={playbackProgressRef}
                  playing={playing}
                  replaying={replaying}
                  basemap={basemap}
                  theme={theme}
                  fuelStations={showFuelStations ? fuelStations : []}
                  hotels={showHotels || compare ? hotels : []}
                  bases={showBases || compare ? BASES : NO_BASES}
                  plan={showPlan && !compare ? (planDay?.teams ?? []) : []}
                  compare={compareMap}
                  highlightIds={highlightIds}
                  lunchTrips={lunchLayerTrips}
                  fitKey={`${JSON.stringify(filters)}|${groupSelection.join("|")}|${selectedDay ?? data.selectedDay ?? "ao-vivo"}|${counterFocus ?? "todos"}`}
                  focus={focusTarget}
                  day={selectedDay}
                />
              </Suspense>
            ) : (
              <div className="empty-state">
                <BusFront size={34} />
                <h2>Nenhum veículo disponível</h2>
                <p>Remova os filtros ou aguarde: o histórico está sendo montado pela API da Trackceo.</p>
              </div>
            )}

            <div className="op-stage op-overlay">
              <div className="op-top">
                <FilterBar
                  filters={filters}
                  options={teamFilterOptions}
                  registryReady={registryReady}
                  shown={highlightIds?.size ?? scopedVehicles.length}
                  groupLabel={groupSelection.length ? describeSelection(groupSelection) : null}
                  onClearGroups={() => setGroupSelection([])}
                  total={baseVehicles.length}
                  onChange={(next) => setFilters(normalizeFilters(next, filterOptions(data.vehicles, next)))}
                  onClear={() => setFilters(NO_FILTERS)}
                  onOpenSettings={() => goToSection("configuracoes")}
                />
                <CounterPills
                  rodaram={counts.rodaram}
                  naoRodaram={counts.naoRodaram}
                  active={counterFocus}
                  onToggle={(kind) => setCounterFocus((current) => (current === kind ? null : kind))}
                />
              </div>
              <SideMenu
                open={sideMenuOpen}
                onToggle={() => setSideMenuOpen((value) => !value)}
                sections={rankingSections}
                onSelect={selectVehicle}
                lunch={lunchSummary}
                plan={{
                  enabled: showPlan,
                  onToggle: () => setShowPlan((value) => !value),
                  available: Boolean(planDay?.configured),
                  stale: Boolean(planDay?.stale)
                }}
              />
              {!loading && data.vehicles.length > 0 && scopedVehicles.length === 0 && (
                <div className="op-noresult" role="status">
                  <strong>Nenhum veículo nesta seleção</strong>
                  <button
                    type="button"
                    onClick={() => {
                      setFilters(NO_FILTERS);
                      setGroupSelection([]);
                    }}
                  >
                    Limpar filtros
                  </button>
                </div>
              )}
            {!loading && !selectedVehicle && !compare && mappedVehicles.length > 0 && (
              <MapLegend counts={legendCounts} old={oldSignals} plan={showPlan && Boolean(planDay?.teams?.length)} />
            )}
            {selectedVehicle && focusPoint && (
              <div className="point-focus" role="status">
                <span>{focusPoint.label}</span>
                <button type="button" className="point-focus__back" onClick={() => goToSection("historico")}>
                  Voltar ao histórico
                </button>
                <button type="button" aria-label="Fechar ponto" onClick={() => setFocusPoint(null)}>
                  <X size={15} aria-hidden="true" />
                </button>
              </div>
            )}
            {selectedVehicle && (() => {
              const pages = summaryPages({
                mileage: Boolean(selectedMileage),
                plan: Boolean(planDay?.configured)
              });
              // O número de páginas muda quando os dados chegam; a página atual nunca fica de fora.
              const pageIndex = Math.min(summaryPage, pages.length - 1);
              const page = pages[pageIndex];
              const onSummary = summaryMinimized || page.kind === "resumo";
              const traceMessage = traceNotice(traceState, Date.now());
              return (
              <article
                className={`vehicle-summary ${summaryMinimized ? "is-minimized" : ""}`}
              >
                <div className="summary-top">
                <div className="summary-heading">
                  <span
                    className={`status-mark ${selectedIdle ? "idle" : selectedVehicle.status}`}
                  />
                  <div>
                    <strong>{vehicleTitle(selectedVehicle)}</strong>
                    {hasUsefulDriver(selectedVehicle.driver) || !vehicleTitle(selectedVehicle).includes(selectedVehicle.plate) ? (
                      <small>{vehicleSubtitle(selectedVehicle.plate, selectedVehicle.driver)}</small>
                    ) : null}
                    {selectedVehicle.team ? (
                      <small className="summary-team">
                        {selectedVehicle.team.gerencia} · {selectedVehicle.team.supervisor} · {selectedVehicle.team.processo}
                      </small>
                    ) : registryReady ? (
                      <small className="summary-team">Sem equipe</small>
                    ) : null}
                    {workday ? (
                      <small className="summary-workday">
                        Jornada {formatClock(workday.start)}
                        {workday.end === null ? " · em andamento" : ` às ${formatClock(workday.end)}`}
                        {` · ${formatWorkdayDuration(workday.minutes)}`}
                        {workday.lunchMinutes ? ` · almoço ${formatWorkdayDuration(workday.lunchMinutes)}` : ""}
                      </small>
                    ) : null}
                    {selectedSignal?.silent ? (
                      <small className="summary-silent">Sem sinal desde {formatClock(selectedSignal.timestamp)}</small>
                    ) : null}
                    <ChecklistButton key={`${selectedVehicle.id}-${planDayKey}`} checklists={checklists} plate={selectedVehicle.plate} moved={!selectedIdle} />
                  </div>
                  <div className="summary-heading-actions">
                    <button
                      onClick={() => setSummaryMinimized((value) => !value)}
                      aria-label={
                        summaryMinimized
                          ? "Expandir janela de reprodução"
                          : "Minimizar janela de reprodução"
                      }
                      title={summaryMinimized ? "Expandir" : "Minimizar"}
                    >
                      {summaryMinimized ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>
                    <button
                      onClick={() => {
                        setPlaying(false);
                        setSummaryMinimized(false);
                        setSelectedId(null);
                      }}
                      aria-label="Fechar detalhe do veículo"
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>
                {traceMessage ? (
                  <p className="trace-note" role="status">
                    <span>{traceMessage.text}</span>
                    {traceMessage.retry ? (
                      <button type="button" onClick={() => setTraceAttempt((value) => value + 1)}>
                        Tentar de novo
                      </button>
                    ) : null}
                  </p>
                ) : null}
                {!summaryMinimized && page.kind === "resumo" && (
                  <div className="summary-analytics">
                    <TimeAllocationDonut
                      key={selectedVehicle.id}
                      compact
                      slices={selectedTimeSlices}
                      centerLabel={selectedIdle ? "Não trabalhou" : workday ? "Jornada" : "Dia"}
                    />
                  </div>
                )}
                </div>
                {!summaryMinimized && page.kind === "resumo" && (
                    <div className="summary-stats">
                      <span>
                        <small>Status</small>
                        <b>{selectedIdle ? "Não rodou" : statusLabels[selectedVehicle.status]}</b>
                      </span>
                      <span>
                        <small>Maior parada</small>
                        <b>
                          {selectedIdle
                            ? "Não trabalhou"
                            : longestStop
                              ? formatDurationMinutes(longestStop.durationMinutes)
                              : "—"}
                        </b>
                      </span>
                      <span>
                        <small>Abastecimento</small>
                        <b>
                          {fuelStops.length
                            ? `${fuelStops.length} · ${formatDurationMinutes(totalFuelMinutes)}`
                            : "0"}
                        </b>
                      </span>
                      <span>
                        <small>Distância</small>
                        <b>{formatNumber(selectedVehicle.distanceTodayKm, 1)} km</b>
                        {selectedVehicle.distanceByGps ? (
                          <small className="by-gps" title="O hodômetro da TrackCEO veio zerado ou bem abaixo do percurso">
                            medida pelo GPS
                          </small>
                        ) : null}
                      </span>
                    </div>
                )}
                {onSummary && (
                <div className="playback-controls">
                  <button
                    className="playback-toggle"
                    disabled={playbackRoute.length < 2}
                    onClick={togglePlayback}
                    aria-label={playing ? "Pausar reprodução" : replaying ? "Retomar reprodução" : "Reproduzir percurso"}
                  >
                    {playing ? <Pause size={15} /> : <Play size={15} />}
                    {playing ? "Pausar" : traceState.phase === "loading" ? "Carregando…" : replaying ? "Retomar" : "Reproduzir"}
                  </button>
                  <label className="playback-scrub">
                    <span className="sr-only">Progresso do percurso</span>
                    <span className="playback-track">
                      <input
                        type="range"
                        min={0}
                        max={1000}
                        value={Math.round(playbackProgress * 1000)}
                        style={{ "--fill": `${playbackProgress * 100}%` } as CSSProperties}
                        disabled={playbackRoute.length < 2}
                        onChange={(event) => {
                          setPlaying(false);
                          seekPlayback(Number(event.target.value) / 1000);
                        }}
                      />
                      <ScrubMarks points={dayPoints} />
                    </span>
                  </label>
                </div>
                )}
                {summaryMinimized && (
                  <PlaybackPoints points={dayPoints} current={currentPoint(dayPoints, playbackProgress)} onPick={(point) => seekPlayback(point.at)} />
                )}
                {!summaryMinimized && page.kind === "resumo" && (
                  <button className="route-action" onClick={() => goToSection("historico")}>
                    <Route size={16} />
                    Abrir histórico completo
                  </button>
                )}
                {!summaryMinimized && page.kind === "semana" && selectedMileage ? (
                  <MileageStrip days={mileage?.days ?? []} km={selectedMileage.km} />
                ) : null}
                {!summaryMinimized && page.kind === "semana" && planDay?.configured ? (
                  <PlanList
                    team={selectedTeamPlan}
                    stale={planDay.stale}
                    selectedId={focusWorkId}
                    onSelect={(work) => {
                      setFocusPoint(null);
                      setFocusWorkId(work?.id ?? null);
                    }}
                    selectedDistanceKm={focusDistanceKm}
                  />
                ) : null}
                {!summaryMinimized && pages.length > 1 && (
                  <nav className="summary-pager" aria-label="Páginas do veículo">
                    <button
                      type="button"
                      aria-label="Página anterior"
                      disabled={pageIndex === 0}
                      onClick={() => setSummaryPage(pageIndex - 1)}
                    >
                      <ChevronLeft size={18} aria-hidden="true" />
                    </button>
                    <span aria-live="polite">
                      <b>{page.title}</b>
                      <small>{pageIndex + 1} de {pages.length}</small>
                    </span>
                    <button
                      type="button"
                      aria-label="Próxima página"
                      disabled={pageIndex === pages.length - 1}
                      onClick={() => setSummaryPage(pageIndex + 1)}
                    >
                      <ChevronRight size={18} aria-hidden="true" />
                    </button>
                  </nav>
                )}
              </article>
              );
            })()}
            </div>
          </div>

          </div>

        </section>
          </>
        )}
      </main>

      <aside
        className={`team-drawer ${teamPanelOpen ? "is-open" : ""}`}
        aria-hidden={!teamPanelOpen}
        inert={!teamPanelOpen}
      >
        <div className="drawer-heading">
          <div>
            <h2>Equipes e veículos</h2>
            <p>
              {treeVehicles.length} de {teamVehicles.length} veículos
              {hasActiveFilters(filters) ? " · filtros de equipe ativos" : ""}
            </p>
          </div>
          <button
            onClick={() => {
              setTeamPanelOpen(false);
              setActiveSection("operacao");
            }}
            aria-label="Fechar equipes"
          >
            <X size={20} />
          </button>
        </div>
        <label className="search-field">
          <Search size={17} />
          <input
            type="search"
            placeholder="Buscar equipe, placa ou motorista"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <StatusFilterMenu
          value={statusFilters}
          onChange={setStatusFilters}
          includeMotos={includeMotos}
          onIncludeMotos={setIncludeMotos}
          includeGroups={includeGroups}
          onIncludeGroups={setIncludeGroups}
        />
        {hasActiveFilters(filters) && (
          <div className="team-filter-summary" role="status">
            <span>{describeFilters(filters)}</span>
            <button type="button" onClick={() => setFilters(NO_FILTERS)}>
              Limpar
            </button>
          </div>
        )}
        {groupSelection.length > 0 && (
          <div className="team-filter-summary" role="status">
            <span>No mapa: {describeSelection(groupSelection)}</span>
            <button type="button" onClick={() => setGroupSelection([])}>
              Limpar
            </button>
          </div>
        )}
        <TeamTree
          vehicles={treeVehicles}
          selection={groupSelection}
          onToggleSelection={(key) => {
            setGroupSelection((current) => toggleSelection(current, key, baseVehicles));
            // Com um veículo aberto o mapa mostra só ele; ao marcar um grupo, volta a mostrar o grupo.
            setSelectedId(null);
          }}
          selectedId={selectedId}
          forceOpen={search.trim() !== "" || !isAllStatusSelected(statusFilters)}
          emptyText={
            search.trim() !== "" || !isAllStatusSelected(statusFilters) || hasActiveFilters(filters)
              ? "Nenhum veículo com esses filtros."
              : "Nenhum veículo disponível."
          }
          isRunning={(vehicle) => vehicleMoved(vehicle)}
          includedGroups={includeGroups}
          renderItem={(vehicle) => (
              <button
                className={vehicle.id === selectedId ? "selected" : ""}
                key={vehicle.id}
                onClick={() => selectVehicle(vehicle.id)}
              >
                <span
                  className={`vehicle-badge ${vehicleMoved(vehicle) ? vehicle.status : "idle"}`}
                  aria-hidden="true"
                >
                  <Car size={17} />
                </span>
                <span className="vehicle-copy">
                  <strong>
                    {vehicleTitle(vehicle)}
                    {isTat(vehicle.team?.prefix) && <span className="tat-badge">T</span>}
                    <ChecklistDot checklists={checklists} plate={vehicle.plate} moved={vehicleMoved(vehicle)} />
                  </strong>
                  <small>{vehicleMoved(vehicle) ? statusLabels[vehicle.status] : "Não rodou"}</small>
                </span>
                <span className="vehicle-speed" title="Distância percorrida no dia">
                  <b>{formatNumber(vehicle.distanceTodayKm || 0, 1)}</b>
                  <small>km hoje</small>
                </span>
              </button>
          )}
        />
      </aside>
      {compareOpen && (
        <CompareModal
          vehicles={compareOptions}
          availableDays={data.availableDays ?? []}
          initialPlate={compare?.plate ?? selectedVehicle?.plate ?? null}
          initialDay={selectedDay ?? data.selectedDay ?? null}
          formatDay={formatDayLabel}
          onClose={() => setCompareOpen(false)}
          onConfirm={(selection) => {
            startCompare(selection);
            setCompareOpen(false);
          }}
        />
      )}
      {teamPanelOpen && (
        <button
          className="drawer-backdrop"
          onClick={() => {
            setTeamPanelOpen(false);
            setActiveSection("operacao");
          }}
          aria-label="Fechar painel de equipes"
        />
      )}

      <aside
        className={`history-drawer ${historyOpen ? "is-open" : ""}`}
        aria-hidden={!historyOpen}
        inert={!historyOpen}
      >
        <div className="drawer-heading">
          <div>
            <h2>Histórico do percurso</h2>
            <p>{selectedVehicle?.name ?? "Nenhuma equipe selecionada"}</p>
          </div>
          <button
            onClick={() => {
              setHistoryOpen(false);
              setActiveSection("operacao");
            }}
            aria-label="Fechar histórico"
          >
            <X size={20} />
          </button>
        </div>
        {selectedVehicle ? (
          <>
            <div className="history-summary history-summary-wide">
              <span>
                <small>Distância</small>
                <b>{formatNumber(selectedVehicle.distanceTodayKm, 1)} km</b>
              </span>
              <span>
                <small>Parado</small>
                <b>
                  {selectedIdle
                    ? "Não trabalhou"
                    : formatDurationMinutes(
                        longestStop?.durationMinutes ?? selectedVehicle.stoppedMinutes
                      )}
                </b>
              </span>
              <span>
                <small>Postos</small>
                <b>
                  {fuelStops.length
                    ? `${fuelStops.length} · ${formatDurationMinutes(totalFuelMinutes)}`
                    : "0"}
                </b>
              </span>
              <span>
                <small>Hotéis</small>
                <b>
                  {hotelStops.length
                    ? `${hotelStops.length} · ${formatDurationMinutes(totalHotelMinutes)}`
                    : "0"}
                </b>
              </span>
            </div>
            <div className="history-timeline">
              {historyEntries.length ? (
                historyEntries.map((entry) => {
                  if (entry.kind === "leg")
                    return (
                      <div className="history-event leg" key={`leg-${entry.from}`}>
                        <i aria-hidden="true" />
                        <p>
                          <strong>Rodou {formatNumber(entry.km, 1)} km</strong>
                          <small>
                            {formatClock(entry.from)} às {formatClock(entry.to)}
                            {entry.onlyLeg ? " · sem paradas de 15 min ou mais" : ""}
                          </small>
                        </p>
                      </div>
                    );
                  if (entry.kind === "signal") {
                    const { signal } = entry;
                    const label = `${signal.silent ? "Último sinal" : "Última posição"} · ${formatClock(signal.timestamp)}`;
                    return (
                      <div className={`history-event signal${signal.silent ? " is-silent" : ""}`} key="signal">
                        <i />
                        <button
                          type="button"
                          className="history-event__open"
                          title="Ver este local no mapa"
                          onClick={() => showHistoryPoint(signal.latitude, signal.longitude, label)}
                        >
                          <strong>{label}</strong>
                          <small>
                            {signal.speed >= 5 ? `Rodando a ${Math.round(signal.speed)} km/h` : "Parado"}
                            {" · "}
                            {sinceSignal(signal.timestamp)}
                          </small>
                          {signal.silent && (
                            <small className="history-silent">
                              O rastreador parou de enviar. Não dá para saber o que o veículo fez depois disso.
                            </small>
                          )}
                          <small className="history-coords">
                            {signal.latitude.toFixed(5)}, {signal.longitude.toFixed(5)}
                          </small>
                        </button>
                      </div>
                    );
                  }
                  const { point, role, number } = entry.item;
                  const sleptAtBase = role === "start" || role === "end" ? nearestBase(point.latitude, point.longitude) : null;
                  const sleptAtHotel = (role === "start" || role === "end") && !sleptAtBase ? nearestHotel(point.latitude, point.longitude, hotels, 700)?.hotel : null;
                  const kindClass = role === "rest"
                    ? "rest"
                    : point.meal
                    ? "hotel"
                    : point.support
                    ? "support"
                    : point.plan
                    ? point.plan.inside ? "plan-in" : "plan-out"
                    : point.baseName
                    ? "base"
                    : point.isFuelStop
                    ? "fuel"
                    : point.isHotelStop
                      ? "hotel"
                      : point.kind === "start"
                        ? "start"
                        : point.kind === "end"
                          ? "end"
                          : point.kind === "jump"
                            ? "jump"
                            : "stop";
                  const title = selectedIdle
                    ? "Não trabalhou"
                    : role === "rest"
                    ? point.baseName ? `Descanso · ${point.baseName}` : point.isHotelStop ? `Descanso · ${point.hotelName ?? "Hotel"}` : "Descanso"
                    : point.meal
                    ? point.baseName || point.hotelName ? `Almoço · ${point.baseName || point.hotelName}` : "Almoço"
                    : point.support
                    ? `Ponto de apoio · ${formatDurationMinutes(point.durationMinutes)}`
                    : point.plan
                    ? `${point.plan.inside ? "Na programação" : "Fora da programação"} · ${formatDurationMinutes(point.durationMinutes)}`
                    : point.baseName
                    ? `${point.baseName} · ${formatDurationMinutes(point.durationMinutes)}`
                    : point.isFuelStop
                    ? `Posto · ${point.fuelStationName ?? "Abastecimento"}`
                    : point.isHotelStop
                      ? `Hotel · ${point.hotelName ?? "Hospedagem"}`
                      : point.kind === "start"
                        ? workday?.carried ? "Continuação do turno de ontem" : workday ? "Início da jornada" : "Início do percurso"
                        : point.kind === "end"
                          ? workday?.continues ? "Fim do dia" : workday ? "Fim da jornada" : "Fim do percurso"
                          : point.kind === "jump" || point.anchor
                            ? point.title
                            : point.title || "Parada";
                  const litersLabel =
                    point.isFuelStop && point.fuelLiters && point.fuelLiters > 0
                      ? ` · ${point.fuelLiters.toLocaleString("pt-BR", {
                          maximumFractionDigits: 1
                        })} L`
                      : "";
                  const detail = role === "rest"
                    ? `Fora da jornada · ${formatDurationMinutes(point.stayMinutes ?? point.durationMinutes)} parado`
                    : point.meal
                    ? `${formatDurationMinutes(point.durationMinutes)} · descontado da jornada`
                    : point.support
                    ? `${formatDurationMinutes(point.durationMinutes)} parado onde a equipe descansa`
                    : point.plan
                    ? `${formatDurationMinutes(point.durationMinutes)} parado · a ${point.plan.distanceM < 1000 ? `${point.plan.distanceM} m` : `${formatNumber(point.plan.distanceM / 1000, 1)} km`} da obra${point.plan.inside ? "" : " mais próxima"}`
                    : point.baseName
                    ? `${formatDurationMinutes(point.durationMinutes)} parado na base`
                    : point.isFuelStop
                    ? `${formatDurationMinutes(point.durationMinutes)} parado no posto${litersLabel}`
                    : point.isHotelStop
                      ? `${formatDurationMinutes(point.durationMinutes)} parado no hotel`
                      : selectedIdle
                        ? "Sem movimentação no dia"
                        : point.kind === "stop" && point.durationMinutes > 0
                        ? `${formatDurationMinutes(point.durationMinutes)} parado`
                        : point.kind === "start"
                          ? workday?.carried ? "Já estava rodando na virada do dia" : workday?.arrived ? (sleptAtBase ? `Primeiro sinal do dia, na Base ${sleptAtBase.name}` : "Primeiro sinal do dia") : sleptAtBase ? `Saiu da Base ${sleptAtBase.name}` : sleptAtHotel ? `Saiu do hotel (${sleptAtHotel.name})` : workday ? "Saiu de onde dormiu" : "Partida"
                          : point.kind === "end"
                            ? workday?.continues ? "O turno segue no dia seguinte" : sleptAtBase ? `Dormiu na Base ${sleptAtBase.name}` : sleptAtHotel ? `Dormiu no hotel (${sleptAtHotel.name})` : workday ? "Dormiu fora da base" : "Chegada"
                            : point.kind === "jump"
                              ? "Relatório sem caminho entre os pontos"
                              : point.anchor
                                ? "Ponto do relatório"
                                : "Evento do percurso";

                  const label = number === null ? title : `Ponto ${number} · ${title}`;
                  return (
                    <div className={`history-event ${kindClass}`} key={`${role}-${point.index}-${point.timestamp}`}>
                      <i />
                      <button
                        type="button"
                        className="history-event__open"
                        title="Ver este local no mapa"
                        onClick={() => showHistoryPoint(point.latitude, point.longitude, label)}
                      >
                        <strong>{label}</strong>
                        <small>
                          {(!selectedIdle && stopPeriod(point)) || formatEventTime(point.timestamp)}
                          {" · "}
                          {detail}
                        </small>
                        <small className="history-coords">
                          {point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}
                        </small>
                      </button>
                    </div>
                  );
                })
              ) : (
                <div className="history-empty-copy">
                  Sem eventos de parada neste percurso. Reproduza a rota no mapa ou aguarde o
                  carregamento do dia.
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="analytics-block">
            <p className="history-empty-copy">
              Selecione uma equipe na visão operacional ou no botão de equipes, no topo, para ver o
              histórico do percurso.
            </p>
            <div className="settings-actions">
              <button type="button" onClick={() => goToSection("equipes")}>
                <Users size={16} />
                Abrir equipes
              </button>
            </div>
          </div>
        )}
      </aside>
      {historyOpen && (
        <button
          className="drawer-backdrop history-backdrop"
          onClick={() => {
            setHistoryOpen(false);
            setActiveSection("operacao");
          }}
          aria-label="Fechar histórico"
        />
      )}

      <aside
        className={`history-drawer analytics-drawer ${analyticsOpen ? "is-open" : ""}`}
        aria-hidden={!analyticsOpen}
        inert={!analyticsOpen}
      >
        <div className="drawer-heading">
          <div>
            <h2>Análises</h2>
            <p>
              {data.source === "import"
                ? `Dia ${formatDayLabel(selectedDay ?? data.selectedDay)}`
                : "Resumo da operação"}
            </p>
          </div>
          <button
            onClick={() => {
              setAnalyticsOpen(false);
              setActiveSection("operacao");
            }}
            aria-label="Fechar análises"
          >
            <X size={20} />
          </button>
        </div>

        <div className="history-summary analytics-summary">
          <span>
            <small>Frota</small>
            <b>{data.vehicles.length}</b>
          </span>
          <span>
            <small>Distância</small>
            <b>{formatNumber(metrics.distance, 0)} km</b>
          </span>
          <span>
            <small>Exceções</small>
            <b>{data.alerts.length}</b>
          </span>
        </div>

        <div className="analytics-block">
          <h3>Status das equipes</h3>
          <ul className="analytics-list">
            <li>
              <span>Em movimento</span>
              <strong>{analytics.byStatus.moving}</strong>
            </li>
            <li>
              <span>Parado</span>
              <strong>{analytics.byStatus.stopped}</strong>
            </li>
            <li>
              <span>Em atendimento</span>
              <strong>{analytics.byStatus.service}</strong>
            </li>
            <li>
              <span>Sem comunicação</span>
              <strong>{analytics.byStatus.offline}</strong>
            </li>
          </ul>
        </div>

        <div className="analytics-block">
          <h3>Exceções por severidade</h3>
          <ul className="analytics-list">
            <li>
              <span>Críticas</span>
              <strong>{analytics.alertBreakdown.critical}</strong>
            </li>
            <li>
              <span>Alertas</span>
              <strong>{analytics.alertBreakdown.warning}</strong>
            </li>
            <li>
              <span>Informativos</span>
              <strong>{analytics.alertBreakdown.info}</strong>
            </li>
          </ul>
        </div>

        <div className="analytics-block">
          <h3>Maior distância</h3>
          <ul className="analytics-rank">
            {analytics.topDistance.map((vehicle) => (
              <li key={`dist-${vehicle.id}`}>
                <button type="button" onClick={() => selectVehicle(vehicle.id)}>
                  <strong>{vehicle.plate}</strong>
                  <small>{vehicle.team?.prefix || vehicle.name}</small>
                </button>
                <b>{formatNumber(vehicle.distanceTodayKm, 1)} km</b>
              </li>
            ))}
            {!analytics.topDistance.length && <li className="analytics-empty">Sem dados</li>}
          </ul>
        </div>

        <div className="analytics-block">
          <h3>Mais tempo parado</h3>
          <ul className="analytics-rank">
            {analytics.topStops.map((vehicle) => (
              <li key={`stop-${vehicle.id}`}>
                <button type="button" onClick={() => selectVehicle(vehicle.id)}>
                  <strong>{vehicle.plate}</strong>
                  <small>{vehicle.team?.prefix || vehicle.name}</small>
                </button>
                <b>{formatDurationMinutes(vehicle.stoppedMinutes)}</b>
              </li>
            ))}
            {!analytics.topStops.length && <li className="analytics-empty">Sem dados</li>}
          </ul>
        </div>
      </aside>
      {analyticsOpen && (
        <button
          className="drawer-backdrop history-backdrop"
          onClick={() => {
            setAnalyticsOpen(false);
            setActiveSection("operacao");
          }}
          aria-label="Fechar análises"
        />
      )}

      <aside
        className={`history-drawer settings-drawer ${settingsOpen ? "is-open" : ""}`}
        aria-hidden={!settingsOpen}
        inert={!settingsOpen}
      >
        <div className="drawer-heading">
          <div>
            <h2>Configurações</h2>
            <p>Preferências do painel</p>
          </div>
          <button
            onClick={() => {
              setSettingsOpen(false);
              setActiveSection("operacao");
            }}
            aria-label="Fechar configurações"
          >
            <X size={20} />
          </button>
        </div>

        <div className="analytics-block">
          <h3>Fonte de dados</h3>
          <ul className="analytics-list">
            <li>
              <span>Origem</span>
              <strong>
                {data.source === "import"
                  ? data.importKind === "route"
                    ? "Importação · percurso"
                    : "Importação · excesso"
                  : data.source === "trackceo"
                    ? "Trackceo"
                    : "Demonstração"}
              </strong>
            </li>
            <li>
              <span>Dia selecionado</span>
              <strong>{formatDayLabel(selectedDay ?? data.selectedDay)}</strong>
            </li>
            <li>
              <span>Equipes carregadas</span>
              <strong>{data.vehicles.length}</strong>
            </li>
            <li>
              <span>Atualizado</span>
              <strong>{relativeTime(data.generatedAt)}</strong>
            </li>
            <li>
              <span>Histórico Trackceo (API)</span>
              <strong>
                {syncStatus?.running
                  ? syncStatus.message
                  : syncStatus?.state === "ok"
                    ? syncStatus.finishedLabel ?? "Atualizados"
                    : syncStatus?.message ?? "Aguardando"}
              </strong>
            </li>
            <li>
              <span>Abastecimentos Sou Log</span>
              <strong>
                {fuelSync?.needsOtp
                  ? "Aguardando o código"
                  : fuelSync?.needsAccess
                    ? "Aguardando acesso"
                    : fuelSync?.running
                      ? fuelSync.message
                      : fuelSync?.state === "ok"
                        ? fuelSync.finishedLabel ?? "Atualizados"
                        : fuelSync?.state === "error"
                          ? syncErrorDetail(fuelSync.message)
                          : fuelSync?.message ?? "Aguardando"}
              </strong>
            </li>
          </ul>
          {fuelSync?.manualUpload ? <FuelUpload onUploaded={() => setFuelSyncTick((tick) => tick + 1)} /> : null}
          <TeamsUpload
            onUploaded={() => {
              setTeamsConfigured(true);
              void loadDashboard(true);
            }}
          />
          <FleetUpload onUploaded={() => void loadDashboard(true)} />
          {fuelSync?.needsAccess ? (
            <form
              className="settings-form"
              onSubmit={(event) => {
                event.preventDefault();
                void submitSouLogAccess();
              }}
            >
              <label>
                E-mail ou CPF
                <input
                  value={souLogUser}
                  onChange={(event) => setSouLogUser(event.target.value)}
                  autoComplete="username"
                />
              </label>
              <label>
                Senha
                <input
                  type="password"
                  value={souLogPassword}
                  onChange={(event) => setSouLogPassword(event.target.value)}
                  autoComplete="current-password"
                />
              </label>
              <button type="submit" disabled={souLogBusy || !souLogUser || !souLogPassword}>
                Entrar no Sou Log
              </button>
            </form>
          ) : null}
          {fuelSync?.needsOtp ? (
            <form
              className="settings-form"
              onSubmit={(event) => {
                event.preventDefault();
                void submitSouLogCode();
              }}
            >
              <label>
                Código do Sou Log
                <input
                  value={souLogCode}
                  onChange={(event) => setSouLogCode(event.target.value)}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                />
              </label>
              <button type="submit" disabled={souLogBusy || souLogCode.trim().length < 4}>
                Confirmar código
              </button>
            </form>
          ) : null}
        </div>

        <div className="analytics-block">
          <h3>Mapa</h3>
          <div className="settings-toggles">
            <Switch
              icon={<Satellite size={16} aria-hidden="true" />}
              label="Satélite"
              on={basemap === "satellite"}
              onToggle={() => setBasemap((current) => (current === "satellite" ? "dark" : "satellite"))}
            />
            <Switch icon={<Fuel size={16} aria-hidden="true" />} label="Postos" on={showFuelStations} onToggle={() => setShowFuelStations((value) => !value)} />
            <Switch icon={<Warehouse size={16} aria-hidden="true" />} label="Bases" on={showBases} onToggle={() => setShowBases((value) => !value)} />
            <Switch icon={<BedDouble size={16} aria-hidden="true" />} label="Hotéis" on={showHotels} onToggle={() => setShowHotels((value) => !value)} />
          </div>
        </div>

        <OdometerSuspects suspects={mileage?.suspects ?? []} days={mileage?.days.length ?? 7} />

        <div className="analytics-block">
          <h3>Ações</h3>
          <div className="settings-actions">
            <button
              type="button"
              onClick={() => void refreshReports()}
              disabled={refreshing || Boolean(syncStatus?.running || fuelSync?.running)}
            >
              <RefreshCw
                size={16}
                className={refreshing || syncStatus?.running || fuelSync?.running ? "spin" : ""}
              />
              Atualizar dados
            </button>
            <button
              type="button"
              onClick={() => {
                setSettingsOpen(false);
                goToSection("operacao");
              }}
            >
              <Map size={16} />
              Voltar à operação
            </button>
            {auth.required ? (
              <button type="button" onClick={() => void auth.logout()}>
                <X size={16} />
                Sair
              </button>
            ) : null}
          </div>
        </div>
      </aside>
      {settingsOpen && (
        <button
          className="drawer-backdrop history-backdrop"
          onClick={() => {
            setSettingsOpen(false);
            setActiveSection("operacao");
          }}
          aria-label="Fechar configurações"
        />
      )}
    </div>
  );
}


