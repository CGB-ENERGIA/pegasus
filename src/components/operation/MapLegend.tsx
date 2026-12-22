import { FLEET_STATES, STATE_COLORS, STATE_LABELS, type FleetState } from "../../map/vehicle-groups";

/** O que cada cor do mapa quer dizer, com quantos veículos há de cada uma. */
export function MapLegend({ counts, plan }: { counts: Record<FleetState, number>; plan: boolean }) {
  return (
    <ul className="map-legend" aria-label="Legenda do mapa">
      {FLEET_STATES.filter((state) => counts[state] > 0).map((state) => (
        <li key={state}>
          <i style={{ background: STATE_COLORS[state] }} aria-hidden="true" />
          {STATE_LABELS[state]} <strong>{counts[state]}</strong>
        </li>
      ))}
      {plan && (
        <li>
          <i className="is-plan" aria-hidden="true" />
          Obra programada
        </li>
      )}
    </ul>
  );
}
