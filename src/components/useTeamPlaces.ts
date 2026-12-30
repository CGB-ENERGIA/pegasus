import { useEffect, useState } from "react";
import type { TeamPlace } from "../map/team-places";

const NONE: TeamPlace[] = [];

/** Os lugares das equipes, lidos uma vez ao entrar. Sem eles, as paradas só ficam sem o nome. */
export function useTeamPlaces(): TeamPlace[] {
  const [places, setPlaces] = useState(NONE);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/lugares")
      .then(async (response) => (response.ok ? ((await response.json()) as { places: TeamPlace[] }).places : NONE))
      .then((list) => {
        if (!cancelled && list.length) setPlaces(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return places;
}
