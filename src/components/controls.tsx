import type { ReactNode } from "react";

/** Os controles do painel. O visual está em `controls.css`; as regras de uso, no DESIGN.md. */

interface ToggleProps {
  icon: ReactNode;
  label: string;
  on: boolean;
  onToggle: () => void;
}

/** Camada do mapa que liga e desliga. O losango cheio ou vazio repete o que a cor diz. */
export function LayerToggle({ icon, label, on, onToggle }: ToggleProps) {
  return (
    <button type="button" className="layer-toggle" aria-pressed={on} aria-label={label} title={on ? `Ocultar ${label}` : `Mostrar ${label}`} onClick={onToggle}>
      {icon}
      <span className="map-chrome-label">{label}</span>
      <i className="mark" aria-hidden="true" />
    </button>
  );
}

/** Escolha entre poucas opções que se excluem. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string; icon?: ReactNode }>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={option.value === value} aria-label={option.label} title={option.label} onClick={() => onChange(option.value)}>
          {option.icon}
          <span className={option.icon ? "map-chrome-label" : undefined}>{option.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Preferência que vale na hora, sem botão de salvar. */
export function Switch({ icon, label, on, onToggle }: ToggleProps) {
  return (
    <button type="button" role="switch" aria-checked={on} className="setting-switch" onClick={onToggle}>
      {icon}
      <span>{label}</span>
      <i className="facet-switch" aria-hidden="true" />
    </button>
  );
}
