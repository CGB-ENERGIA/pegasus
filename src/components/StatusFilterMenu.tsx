import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Filter } from "lucide-react";
import { ALL_STATUS_IDS, isAllStatusSelected, STATUS_OPTIONS, type StatusId } from "../map/status-filter";

interface StatusFilterMenuProps {
  value: StatusId[];
  onChange: (next: StatusId[]) => void;
  /** Motos (da frota) entram na visão só quando marcadas. Vêm desmarcadas. */
  includeMotos: boolean;
  onIncludeMotos: (next: boolean) => void;
  /** Grupos opcionais (frota, transporte, outros) marcados. Vêm vazios. */
  includeGroups: Array<"FROTA" | "TRANSPORTE" | "RESERVA" | "OUTROS">;
  onIncludeGroups: (next: Array<"FROTA" | "TRANSPORTE" | "RESERVA" | "OUTROS">) => void;
}

const OPTIONAL: Array<{ id: "FROTA" | "TRANSPORTE" | "RESERVA" | "OUTROS"; label: string }> = [
  { id: "FROTA", label: "Frota" },
  { id: "TRANSPORTE", label: "Transporte" },
  { id: "RESERVA", label: "Reservas" },
  { id: "OUTROS", label: "Outros" }
];

/** Botão "Filtros" que abre um menu suspenso com as caixinhas de status. */
export function StatusFilterMenu({
  value,
  onChange,
  includeMotos,
  onIncludeMotos,
  includeGroups,
  onIncludeGroups
}: StatusFilterMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const allSelected = isAllStatusSelected(value);
  const hidden = !includeMotos || OPTIONAL.some((option) => !includeGroups.includes(option.id));
  const filtered = !allSelected || hidden;

  // Fecha ao clicar fora ou apertar Esc.
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="status-menu" ref={rootRef}>
      <button
        type="button"
        className="status-menu__toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
      >
        <Filter size={14} aria-hidden="true" />
        <span>Filtros</span>
        {filtered && (
          <span className="status-menu__badge">{allSelected ? "ocultos" : `${value.length}/${ALL_STATUS_IDS.length}`}</span>
        )}
        <ChevronDown size={14} aria-hidden="true" className="status-menu__caret" />
      </button>

      {open && (
        <div id={panelId} className="status-menu__panel" role="group" aria-label="Status dos veículos">
          <label className="status-check">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={(event) => onChange(event.target.checked ? [...ALL_STATUS_IDS] : [])}
            />
            <span>Todos</span>
          </label>
          {STATUS_OPTIONS.map((option) => (
            <label key={option.id} className="status-check">
              <input
                type="checkbox"
                checked={value.includes(option.id)}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...value.filter((id) => id !== option.id), option.id]
                      : value.filter((id) => id !== option.id)
                  )
                }
              />
              <span>{option.label}</span>
            </label>
          ))}
          <label className="status-check status-check--separated">
            <input type="checkbox" checked={includeMotos} onChange={(event) => onIncludeMotos(event.target.checked)} />
            <span>Motos</span>
          </label>
          {OPTIONAL.map((option) => (
            <label key={option.id} className="status-check">
              <input
                type="checkbox"
                checked={includeGroups.includes(option.id)}
                onChange={(event) =>
                  onIncludeGroups(
                    event.target.checked
                      ? [...includeGroups.filter((id) => id !== option.id), option.id]
                      : includeGroups.filter((id) => id !== option.id)
                  )
                }
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
