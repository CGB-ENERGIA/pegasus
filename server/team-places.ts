import type { TeamPlace } from "../src/map/team-places";
import { getJson } from "./storage";

/** Hotéis e lugares de alimentação das equipes, do armazenamento privado. Sem a lista, tudo segue sem os nomes. */
export const TEAM_PLACES_KEY = "pois/equipe.json";
const CACHE_MS = 10 * 60_000;

export function parsePlaces(payload: unknown): TeamPlace[] {
  const list = payload && typeof payload === "object" ? (payload as { places?: unknown }).places : null;
  return (Array.isArray(list) ? list : []).flatMap((raw): TeamPlace[] => {
    const { name, kind, latitude, longitude } = (raw ?? {}) as Record<string, unknown>;
    if (typeof name !== "string" || !name.trim() || (kind !== "hotel" && kind !== "food")) return [];
    if (typeof latitude !== "number" || typeof longitude !== "number" || !Number.isFinite(latitude) || !Number.isFinite(longitude) || (!latitude && !longitude)) return [];
    return [{ name: name.trim(), kind, latitude, longitude }];
  });
}

/** Relida igual, devolve o mesmo objeto: quem guardou contas feitas com ela não precisa refazer. */
export function createTeamPlaces(read: () => Promise<unknown>, now: () => number = Date.now) {
  let known: TeamPlace[] = [];
  let checkedAt = Number.NEGATIVE_INFINITY;
  let reading: Promise<void> | null = null;
  return async (): Promise<TeamPlace[]> => {
    if (now() - checkedAt >= CACHE_MS) {
      reading ??= read()
        .then((payload) => {
          const next = parsePlaces(payload);
          if (JSON.stringify(next) !== JSON.stringify(known)) known = next;
        })
        .catch(() => undefined)
        .finally(() => {
          checkedAt = now();
          reading = null;
        });
      await reading;
    }
    return known;
  };
}

export const teamPlaces = createTeamPlaces(() => getJson(TEAM_PLACES_KEY));
