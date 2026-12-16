import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { groupByProcess, type GroupId } from "../map/team-groups";

interface TeamTreeProps<T extends { id: string; team?: { processo: string } }> {
  vehicles: T[];
  selectedId: string | null;
  /** Com busca ou filtro de status ativos, todos os grupos com resultado abrem sozinhos. */
  forceOpen: boolean;
  renderItem: (vehicle: T) => ReactNode;
  /** Mostrado quando não há nenhum veículo. */
  emptyText: string;
}

const TITLES: Record<GroupId, string> = {
  GOMAN: "GOMAN",
  GERE: "GERE",
  GSTC: "GSTC",
  SPOT: "SPOT",
  SESMT: "SESMT",
  ADM: "ADM",
  FROTA: "FROTA",
  TRANSPORTE: "Transporte",
  PLA: "PLA",
  OUTROS: "Outros"
};

/** GERAL (todos) → GOMAN, GERE, GSTC, Outros → veículos de cada grupo. */
export function TeamTree<T extends { id: string; team?: { processo: string } }>({
  vehicles,
  selectedId,
  forceOpen,
  renderItem,
  emptyText
}: TeamTreeProps<T>) {
  const groups = useMemo(() => groupByProcess(vehicles), [vehicles]);
  const [generalOpen, setGeneralOpen] = useState(true);
  const [open, setOpen] = useState<Set<GroupId>>(new Set());
  const baseId = useId();

  // Ao selecionar um veículo (no mapa ou nos rankings), o grupo dele abre.
  useEffect(() => {
    if (!selectedId) return;
    const group = groups.find((item) => item.vehicles.some((vehicle) => vehicle.id === selectedId));
    if (group) {
      setGeneralOpen(true);
      setOpen((current) => (current.has(group.id) ? current : new Set(current).add(group.id)));
    }
  }, [selectedId, groups]);

  const toggle = (id: GroupId) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="team-tree">
      <button
        type="button"
        className="team-tree__general"
        aria-expanded={generalOpen}
        aria-controls={`${baseId}-groups`}
        onClick={() => setGeneralOpen((value) => !value)}
      >
        <ChevronDown size={16} aria-hidden="true" />
        <strong>Geral</strong>
        <span className="team-tree__count">{vehicles.length}</span>
      </button>

      {generalOpen && (
        <div id={`${baseId}-groups`} className="team-tree__groups">
          {!vehicles.length && <p className="team-tree__empty">{emptyText}</p>}
          {groups.map((group) => {
            const isOpen = group.vehicles.length > 0 && (forceOpen || open.has(group.id));
            return (
              <section key={group.id} className="team-tree__group">
                <h3>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`${baseId}-${group.id}`}
                    disabled={!group.vehicles.length}
                    onClick={() => toggle(group.id)}
                  >
                    <ChevronDown size={14} aria-hidden="true" />
                    <span>{TITLES[group.id]}</span>
                    <span className="team-tree__count">{group.vehicles.length}</span>
                  </button>
                </h3>
                {isOpen && (
                  <div id={`${baseId}-${group.id}`} className="vehicle-list team-tree__list">
                    {group.vehicles.map((vehicle) => renderItem(vehicle))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
