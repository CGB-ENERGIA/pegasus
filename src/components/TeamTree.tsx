import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { groupByBase, groupByProcess, groupBySubProcess, OPTIONAL_GROUPS, splitByRunning, type GroupId } from "../map/team-groups";

interface TeamTreeProps<T extends { id: string; team?: { processo: string; base?: string } }> {
  vehicles: T[];
  selectedId: string | null;
  /** Com busca ou filtro de status ativos, todos os grupos e bases com resultado abrem sozinhos. */
  forceOpen: boolean;
  renderItem: (vehicle: T) => ReactNode;
  /** Quem rodou no dia; os que não rodaram ficam numa seção separada dentro de cada base. */
  isRunning: (vehicle: T) => boolean;
  /** Mostrado quando não há nenhum veículo. */
  emptyText: string;
  /** Grupos opcionais (frota, transporte, outros) marcados no filtro. Os desmarcados não aparecem. */
  includedGroups: readonly string[];
}

const TITLES: Record<GroupId, string> = {
  GOMAN: "GOMAN",
  GERE: "GERE",
  GSTC: "GSTC",
  ADM: "ADM",
  PLA: "PLA",
  SPOT: "SPOT",
  LEVANTADOR: "Levantadores",
  FROTA: "Frota",
  TRANSPORTE: "Transporte",
  OUTROS: "Outros"
};

const baseKey = (group: GroupId, code: string) => `${group}/${code}`;

/** GERAL (todos) → processo (GOMAN, GERE…) → base (Bacabal, Santa Inês…) → veículos. */
export function TeamTree<T extends { id: string; team?: { processo: string; base?: string } }>({
  vehicles,
  selectedId,
  forceOpen,
  renderItem,
  isRunning,
  includedGroups,
  emptyText
}: TeamTreeProps<T>) {
  const groups = useMemo(
    () => groupByProcess(vehicles).filter((group) => !OPTIONAL_GROUPS.has(group.id) || includedGroups.includes(group.id)),
    [vehicles, includedGroups]
  );
  const [generalOpen, setGeneralOpen] = useState(true);
  const [open, setOpen] = useState<Set<GroupId>>(new Set());
  const [openBases, setOpenBases] = useState<Set<string>>(new Set());
  const baseId = useId();

  // Ao selecionar um veículo (no mapa ou nos rankings), o processo e a base dele abrem.
  useEffect(() => {
    if (!selectedId) return;
    for (const group of groups) {
      const vehicle = group.vehicles.find((item) => item.id === selectedId);
      if (!vehicle) continue;
      const code = (vehicle.team?.base ?? "").trim().toUpperCase();
      setGeneralOpen(true);
      setOpen((current) => (current.has(group.id) ? current : new Set(current).add(group.id)));
      setOpenBases((current) => (current.has(baseKey(group.id, code)) ? current : new Set(current).add(baseKey(group.id, code))));
      break;
    }
  }, [selectedId, groups]);

  const toggle = (id: GroupId) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleBase = (key: string) =>
    setOpenBases((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const runBlock = (title: string, list: T[]) => (
    <div className="team-tree__run" key={title}>
      <p className="team-tree__run-title">
        {title} <span className="team-tree__count">{list.length}</span>
      </p>
      <div className="vehicle-list team-tree__list">{list.map((vehicle) => renderItem(vehicle))}</div>
    </div>
  );

  const renderRuns = (list: T[]) => {
    const { running, idle } = splitByRunning(list, isRunning);
    return (
      <>
        {running.length > 0 && runBlock("Rodaram no dia", running)}
        {idle.length > 0 && runBlock("Não rodaram no dia", idle)}
      </>
    );
  };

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
                  <div id={`${baseId}-${group.id}`} className="team-tree__bases">
                    {(group.id === "GOMAN" ? groupBySubProcess(group.vehicles) : groupByBase(group.vehicles)).map((base) => {
                      const key = baseKey(group.id, base.code);
                      const baseOpen = forceOpen || openBases.has(key);
                      return (
                        <section key={key} className="team-tree__base">
                          <h4>
                            <button
                              type="button"
                              aria-expanded={baseOpen}
                              aria-controls={`${baseId}-${group.id}-${base.code || "sem"}`}
                              onClick={() => toggleBase(key)}
                            >
                              <ChevronDown size={13} aria-hidden="true" />
                              <span>{base.label}</span>
                              <span className="team-tree__count">{base.vehicles.length}</span>
                            </button>
                          </h4>
                          {baseOpen && (
                            <div id={`${baseId}-${group.id}-${base.code || "sem"}`} className="team-tree__runs">
                              {renderRuns(base.vehicles)}
                            </div>
                          )}
                        </section>
                      );
                    })}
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
