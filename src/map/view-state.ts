import { ALL_STATUS_IDS, type StatusId } from "./status-filter";

/** Último estado da tela que o usuário deixou: seleção, dia, filtros, camadas e mapa base. */
export const VIEW_KEY = "pegasus.view";

/** Comparação de dias da mesma equipe que estava aberta (mesmo formato de `CompareSelection`). */
export interface SavedCompare {
  plate: string;
  prefix: string;
  name: string;
  base?: string;
  /** Dias em AAAA-MM-DD, sem repetir; no mínimo 2. */
  days: string[];
}

export interface ViewState {
  selectedId: string | null;
  /** null = ao vivo; "AAAA-MM-DD" = histórico daquele dia. */
  selectedDay: string | null;
  counterFocus: "rodaram" | "nao" | null;
  /** null = o padrão da tela (aberto só em telas largas). */
  sideMenuOpen: boolean | null;
  lunchLayer: boolean;
  showFuelStations: boolean;
  showHotels: boolean;
  /** Camada com as bases da empresa. */
  showBases: boolean;
  /** Camada Programação. Nome novo de propósito: o antigo `showPlan` ficou salvo desligado de quando esse era o padrão. */
  planLayer: boolean;
  basemap: "dark" | "satellite";
  /** Status marcados no painel de filtros; todos marcados = sem filtro. */
  statusFilters: StatusId[];
  /** Motos (vindas da frota) entram na visão só quando marcadas. */
  includeMotos: boolean;
  /** Grupos opcionais marcados no filtro (FROTA, TRANSPORTE, OUTROS). Vêm vazios. */
  includeGroups: Array<"FROTA" | "TRANSPORTE" | "RESERVA" | "OUTROS">;
  /** Grupos, subgrupos e bases marcados na árvore de equipes; vazio = sem filtro. */
  groupSelection: string[];
  /** Comparação de dias aberta; null = fechada. */
  compare: SavedCompare | null;
}

export const DEFAULT_VIEW: ViewState = {
  selectedId: null,
  selectedDay: null,
  counterFocus: null,
  sideMenuOpen: null,
  lunchLayer: false,
  showFuelStations: true,
  showHotels: true,
  showBases: true,
  planLayer: true,
  basemap: "dark",
  statusFilters: [...ALL_STATUS_IDS],
  includeMotos: false,
  includeGroups: [],
  groupSelection: [],
  compare: null
};

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
/** Lista salva de status: só ids conhecidos, sem repetir. Lista vazia é válida (nenhum marcado). */
function parseStatusIds(value: unknown): StatusId[] {
  if (!Array.isArray(value)) return [...ALL_STATUS_IDS];
  const known = new Set<string>(ALL_STATUS_IDS);
  return [...new Set(value.filter((item): item is StatusId => typeof item === "string" && known.has(item)))];
}
/** Grupos opcionais marcados: só ids conhecidos, sem repetir. */
function parseGroupIds(value: unknown): Array<"FROTA" | "TRANSPORTE" | "RESERVA" | "OUTROS"> {
  if (!Array.isArray(value)) return [];
  const known = ["FROTA", "TRANSPORTE", "RESERVA", "OUTROS"] as const;
  return [...new Set(value.filter((item): item is (typeof known)[number] => typeof item === "string" && (known as readonly string[]).includes(item)))];
}
/** Comparação salva: só vale com placa e pelo menos 2 dias válidos; qualquer outra coisa é descartada. */
function parseCompare(value: unknown): SavedCompare | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const c = value as Record<string, unknown>;
  if (typeof c.plate !== "string" || !c.plate.trim() || !Array.isArray(c.days)) return null;
  const days = [...new Set(c.days.filter((day): day is string => typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day)))];
  if (days.length < 2) return null;
  return {
    plate: c.plate,
    prefix: typeof c.prefix === "string" ? c.prefix : "",
    name: typeof c.name === "string" ? c.name : "",
    ...(typeof c.base === "string" && c.base ? { base: c.base } : {}),
    days
  };
}
const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);

/** Lê o texto salvo. Qualquer campo inválido volta ao padrão, sem derrubar a tela. */
export function parseViewState(raw: string | null): ViewState {
  if (!raw) return { ...DEFAULT_VIEW };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_VIEW };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return { ...DEFAULT_VIEW };
  const d = data as Record<string, unknown>;
  return {
    selectedId: typeof d.selectedId === "string" && d.selectedId ? d.selectedId : null,
    selectedDay: typeof d.selectedDay === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.selectedDay) ? d.selectedDay : null,
    counterFocus: d.counterFocus === "rodaram" || d.counterFocus === "nao" ? d.counterFocus : null,
    sideMenuOpen: typeof d.sideMenuOpen === "boolean" ? d.sideMenuOpen : null,
    lunchLayer: bool(d.lunchLayer, DEFAULT_VIEW.lunchLayer),
    showFuelStations: bool(d.showFuelStations, DEFAULT_VIEW.showFuelStations),
    showHotels: bool(d.showHotels, DEFAULT_VIEW.showHotels),
    showBases: bool(d.showBases, DEFAULT_VIEW.showBases),
    planLayer: bool(d.planLayer, DEFAULT_VIEW.planLayer),
    basemap: pick(d.basemap, ["dark", "satellite"] as const, DEFAULT_VIEW.basemap),
    statusFilters: parseStatusIds(d.statusFilters),
    includeMotos: bool(d.includeMotos, DEFAULT_VIEW.includeMotos),
    includeGroups: parseGroupIds(d.includeGroups),
    groupSelection: Array.isArray(d.groupSelection)
      ? [...new Set(d.groupSelection.filter((item): item is string => typeof item === "string" && item !== ""))]
      : [],
    compare: parseCompare(d.compare)
  };
}

type Reader = { getItem(key: string): string | null };
type Writer = { setItem(key: string, value: string): void };

export function readViewState(storage: Reader | undefined): ViewState {
  try {
    return parseViewState(storage ? storage.getItem(VIEW_KEY) : null);
  } catch {
    return { ...DEFAULT_VIEW };
  }
}

export function writeViewState(storage: Writer | undefined, state: ViewState) {
  try {
    storage?.setItem(VIEW_KEY, JSON.stringify(state));
  } catch {
    // Armazenamento cheio ou bloqueado: a tela segue funcionando sem lembrar.
  }
}
