import "./operation.css";

export interface CounterPillsProps {
  rodaram: number;
  naoRodaram: number;
  active: "rodaram" | "nao" | null;
  onToggle: (kind: "rodaram" | "nao") => void;
}

export function CounterPills({ rodaram, naoRodaram, active, onToggle }: CounterPillsProps) {
  return (
    <div className="op-counters" role="group" aria-label="Situação do dia">
      <button
        type="button"
        className="op-counter"
        aria-pressed={active === "rodaram"}
        onClick={() => onToggle("rodaram")}
      >
        <span className="op-dot op-dot--ran" aria-hidden="true" />
        <strong>{rodaram}</strong>
        <span>Rodaram</span>
      </button>
      <button
        type="button"
        className="op-counter"
        aria-pressed={active === "nao"}
        onClick={() => onToggle("nao")}
      >
        <span className="op-dot op-dot--idle" aria-hidden="true" />
        <strong>{naoRodaram}</strong>
        <span>Não rodaram</span>
      </button>
    </div>
  );
}
