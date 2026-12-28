import { isDayOff } from "../src/map/si-rule";
import type { PlannedWork } from "../src/types";
import { safeEqual } from "./auth";
import { normalizeKey } from "./keys";
import { buildDayPlan, loadSuspectChecker, readDayPlan } from "./sgpo";
import type { Store } from "./storage";

/**
 * Programação de hoje de uma equipe, para o tablet dela (CGB Operação).
 * O tablet tem chave própria (`TABLET_TOKEN`), que não abre mais nada. A chave vai dentro do aplicativo,
 * então aqui só sai o que a equipe já sabe: nada de veículo, posição, paradas, pessoas, horas ou valores.
 */

export interface ObraTablet {
  id: number;
  /** Posição na ordem do dia, a partir de 1. */
  ordem: number;
  horario: string | null;
  situacao: string;
  municipio: string | null;
  nota: string | null;
  pep: string | null;
  /** "FOLGA (DSR)": lançamento do planejamento que não é obra; nota, pep e lugar vêm nulos. */
  folga: string | null;
  lugar: { latitude: number; longitude: number; origem: "obra" | "pg" } | null;
  /** O SGPO tem coordenada, mas longe demais do município: não mandar a equipe para lá. */
  localSuspeito: boolean;
}

export interface ProgramacaoTablet {
  dia: string;
  equipe: string;
  atualizadoEm: number | null;
  desatualizado: boolean;
  obras: ObraTablet[];
}

/** Chave curta é recusada: evita que alguém reaproveite a senha do painel. */
const MIN_KEY_LENGTH = 32;
const tabletKey = () => (process.env.TABLET_TOKEN ?? "").trim();

export const tabletKeyConfigured = () => tabletKey().length >= MIN_KEY_LENGTH;

export const tabletKeyMatches = (request: Request) =>
  tabletKeyConfigured() && safeEqual(request.headers.get("authorization") ?? "", `Bearer ${tabletKey()}`);

function lugarDe(work: PlannedWork): ObraTablet["lugar"] {
  if (work.suspect) return null;
  if (work.latitude !== null && work.longitude !== null) return { latitude: work.latitude, longitude: work.longitude, origem: "obra" };
  const [pg] = work.points;
  return pg ? { latitude: pg.latitude, longitude: pg.longitude, origem: "pg" } : null;
}

function toObra(work: PlannedWork): ObraTablet {
  const folga = isDayOff(work.note) ? work.note!.trim() : null;
  return {
    id: work.id,
    ordem: work.order,
    horario: work.time,
    situacao: work.status,
    municipio: work.city,
    nota: folga ? null : work.note,
    pep: folga ? null : work.pep,
    folga,
    lugar: folga ? null : lugarDe(work),
    localSuspeito: !folga && work.suspect === true
  };
}

export async function programacaoDaEquipe(equipe: string, deps: { store?: Store; now?: number } = {}): Promise<ProgramacaoTablet> {
  const now = deps.now ?? Date.now();
  const dia = new Date(now - 3 * 3600_000).toISOString().slice(0, 10);
  const [{ items, meta }, isSuspect] = await Promise.all([readDayPlan(dia, deps), loadSuspectChecker(dia, deps)]);
  const key = normalizeKey(equipe);
  // O mesmo prefixo pode vir escrito de mais de uma forma: tudo vira uma equipe só, numa ordem só.
  const daEquipe = items.filter((item) => normalizeKey(item.equipe) === key).map((item) => ({ ...item, equipe }));
  const plan = buildDayPlan(dia, daEquipe, [], meta, now, isSuspect);
  return { dia, equipe, atualizadoEm: plan.updatedAt, desatualizado: plan.stale, obras: (plan.teams[0]?.works ?? []).map(toObra) };
}
