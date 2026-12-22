import { GATE_FACETS } from "../auth/scene/choreography";
import "./gate-loader.css";

/** O losango do login como carregamento: as oito facetas acendem em volta do vão. */
export function GateLoader({ label }: { label: string }) {
  return (
    <div className="gate-loader" role="status">
      <svg viewBox="-2.05 -3.05 4.1 6.1" aria-hidden="true">
        {GATE_FACETS.map(({ color, points }, index) => (
          <polygon
            key={index}
            points={points.map(([x, y]) => `${x},${-y}`).join(" ")}
            fill={color}
            style={{ animationDelay: `${index * 0.14 - 1.12}s` }}
          />
        ))}
      </svg>
      <span>{label}</span>
    </div>
  );
}
