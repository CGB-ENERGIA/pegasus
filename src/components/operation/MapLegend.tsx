import { FLEET_STATES, STATE_COLORS, STATE_LABELS, type FleetState } from "../../map/vehicle-groups";

/** O que cada cor do mapa quer dizer, com quantos veículos há de cada uma. */
export function MapLegend({ counts, old = 0, plan }: { counts: Record<FleetState, number>; /** Sem sinal no dia mostrado: vazados no mapa. */ old?: number; plan: boolean }) {
  return (
    <ul className="map-legend" aria-label="Legenda do mapa">
      {FLEET_STATES.filter((state) => counts[state] > 0).map((state) => (
        <li key={state}>
          <i style={{ background: STATE_COLORS[state] }} aria-hidden="true" />
          {STATE_LABELS[state]} <strong>{counts[state]}</strong>
        </li>
      ))}
      {old > 0 && (
        <li title="Desenhados só no contorno: o lugar é o do último sinal, de antes de hoje">
          <i className="is-old" aria-hidden="true" />
          Sem sinal hoje <strong>{old}</strong>
        </li>
      )}
      {plan && (
        <li>
          <i className="is-plan" aria-hidden="true" />
          Obra programada
        </li>
      )}
    </ul>
  );
}
