import { useId, useState } from "react";
import { ChevronDown, Filter, Settings, X } from "lucide-react";
import { hasActiveFilters, type FilterOptions, type TeamFilters } from "../../map/team-filter";
import "./operation.css";

export interface FilterBarProps {
  filters: TeamFilters;
  options: FilterOptions;
  onChange: (filters: TeamFilters) => void;
  onClear: () => void;
  /** false: sem cadastro de equipes, mostra só o aviso com o atalho para Configurações. */
  registryReady: boolean;
  shown: number;
  total: number;
  onOpenSettings?: () => void;
  /** Grupos marcados na árvore de equipes; null = nenhum. */
  groupLabel?: string | null;
  onClearGroups?: () => void;
}

const LABELS: Record<keyof TeamFilters, string> = {
  gerencia: "Gerência",
  coordenador: "Coordenador",
  supervisor: "Supervisor",
  tipoVeiculo: "Tipo de veículo"
};

function Select({
  label,
  value,
  placeholder,
  values,
  disabled,
  onPick
}: {
  label: string;
  value: string | null;
  placeholder: string;
  values: string[];
  disabled?: boolean;
  onPick: (value: string | null) => void;
}) {
  const id = useId();
  return (
    <div className="op-select" data-active={Boolean(value)}>
      <label htmlFor={id} className="op-sr-only">
        {label}
      </label>
      <select
        id={id}
        value={value ?? ""}
        disabled={disabled}
        onChange={(event) => onPick(event.target.value || null)}
      >
        <option value="">{placeholder}</option>
        {values.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </select>
      <ChevronDown size={14} aria-hidden="true" />
    </div>
  );
}

export function FilterBar({
  filters,
  options,
  onChange,
  onClear,
  registryReady,
  shown,
  total,
  onOpenSettings,
  groupLabel,
  onClearGroups
}: FilterBarProps) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const active = (Object.keys(LABELS) as Array<keyof TeamFilters>).filter((key) => filters[key]);

  // Mudar um nível limpa os de baixo da hierarquia; a tela normaliza o restante com as opções novas.
  const pickGerencia = (value: string | null) =>
    onChange({ ...filters, gerencia: value, coordenador: null, supervisor: null });
  const pickCoordenador = (value: string | null) => onChange({ ...filters, coordenador: value, supervisor: null });

  return (
    <section className="op-filters" aria-label="Filtros de equipe" data-open={open}>
      <button
        type="button"
        className="op-filters__toggle"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((value) => !value)}
      >
        <Filter size={15} aria-hidden="true" />
        Filtros
        {active.length > 0 && <span className="op-badge">{active.length}</span>}
        <span className="op-filters__toggle-count" aria-hidden="true">
          {shown} de {total}
        </span>
        <ChevronDown size={14} aria-hidden="true" className="op-filters__toggle-caret" />
      </button>

      <div id={bodyId} className="op-filters__body">
        {!registryReady ? (
          <>
            <p className="op-filters__notice" role="status">
              <span>Envie a planilha de equipes para filtrar por gerência, coordenador e supervisor.</span>
              {onOpenSettings && (
                <button type="button" onClick={onOpenSettings}>
                  <Settings size={13} aria-hidden="true" /> Abrir Configurações
                </button>
              )}
            </p>
            {options.tipos.length > 0 && (
              <div className="op-field">
                <Select
                  label="Tipo de veículo"
                  value={filters.tipoVeiculo}
                  placeholder="Todos os tipos"
                  values={options.tipos}
                  onPick={(value) => onChange({ ...filters, tipoVeiculo: value })}
                />
              </div>
            )}
          </>
        ) : (
          <>
            <div className="op-filters__fields">
              <div className="op-field" role="group" aria-label="Gerência e Coordenador">
                <Select
                  label="Gerência"
                  value={filters.gerencia}
                  placeholder="Todas as gerências"
                  values={options.gerencias}
                  onPick={pickGerencia}
                />
                <Select
                  label="Coordenador"
                  value={filters.coordenador}
                  placeholder="Todos os coordenadores"
                  values={options.coordenadores}
                  disabled={!filters.gerencia}
                  onPick={pickCoordenador}
                />
              </div>

              <div className="op-field">
                <Select
                  label="Supervisor"
                  value={filters.supervisor}
                  placeholder="Todos os supervisores"
                  values={options.supervisores}
                  onPick={(value) => onChange({ ...filters, supervisor: value })}
                />
              </div>

              <div className="op-field">
                <Select
                  label="Tipo de veículo"
                  value={filters.tipoVeiculo}
                  placeholder="Todos os tipos"
                  values={options.tipos}
                  disabled={options.tipos.length === 0}
                  onPick={(value) => onChange({ ...filters, tipoVeiculo: value })}
                />
              </div>

              <p className="op-count" aria-live="polite">
                Mostrando <strong>{shown}</strong> de <strong>{total}</strong>
              </p>
            </div>

            {active.length > 0 && (
              <div className="op-filters__active">
                <ul className="op-tags" aria-label="Filtros ativos">
                  {active.map((key) => (
                    <li key={key}>
                      <button
                        type="button"
                        className="op-tag"
                        aria-label={`Remover filtro ${LABELS[key]}: ${filters[key]}`}
                        onClick={() => onChange({ ...filters, [key]: null })}
                      >
                        <span>{filters[key]}</span>
                        <X size={12} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
                {hasActiveFilters(filters) && (
                  <button type="button" className="op-link" onClick={onClear}>
                    Limpar filtros
                  </button>
                )}
              </div>
            )}
          </>
        )}
        {groupLabel && (
          <div className="op-filters__active">
            <ul className="op-tags" aria-label="Grupos marcados">
              <li>
                <button type="button" className="op-tag" aria-label={`Remover filtro de grupos: ${groupLabel}`} onClick={onClearGroups}>
                  <span>{groupLabel}</span>
                  <X size={12} aria-hidden="true" />
                </button>
              </li>
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
