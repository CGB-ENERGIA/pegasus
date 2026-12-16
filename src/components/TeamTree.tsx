import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { selectionState } from "../map/group-selection";
import { groupByBase, groupByProcess, groupBySubProcess, hideEmptyGroups, OPTIONAL_GROUPS, sortByPrefix, splitByRunning, type GroupId } from "../map/team-groups";

interface TeamTreeProps<T extends { id: string; team?: { processo: string; base?: string; prefix?: string } }> {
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
  /** Grupos, subgrupos e bases marcados para aparecer no mapa. Vazio = todos. */
  selection: readonly string[];
  onToggleSelection: (key: string) => void;
}

function TreeCheck({ nodeKey, label, selection, onToggle }: {
  nodeKey: string;
  label: string;
  selection: readonly string[];
  onToggle: (key: string) => void;
}) {
  const state = selectionState(nodeKey, selection);
  return (
    <label className="team-tree__check">
      <input
        type="checkbox"
        checked={state === "checked"}
        ref={(input) => {
          if (input) input.indeterminate = state === "partial";
        }}
        aria-label={`Mostrar ${label} no mapa`}
        onChange={() => onToggle(nodeKey)}
      />
    </label>
  );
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
  RESERVA: "Reservas",
  OUTROS: "Outros"
};

const baseKey = (group: GroupId, code: string) => `${group}/${code}`;
/** Código do subgrupo do GOMAN (mesma regra de groupBySubProcess). */
const subCode = (vehicle: { team?: { processo: string } }) => {
  const processo = (vehicle.team?.processo ?? "").trim().toUpperCase();
  return processo === "SPOT - CONSTRUÇÃO" ? "CONSTRUÇÃO - SPOT" : processo || "GOMAN";
};

/** GERAL (todos) → processo (GOMAN, GERE…) → base (Bacabal, Santa Inês…) → veículos. */
export function TeamTree<T extends { id: string; team?: { processo: string; base?: string; prefix?: string } }>({
  vehicles,
  selectedId,
  forceOpen,
  renderItem,
  isRunning,
  includedGroups,
  emptyText,
  selection,
  onToggleSelection
}: TeamTreeProps<T>) {
  const groups = useMemo(
    () =>
      hideEmptyGroups(groupByProcess(vehicles)).filter((group) => !OPTIONAL_GROUPS.has(group.id) || includedGroups.includes(group.id)),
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
      const keys =
        group.id === "GOMAN"
          ? [`GOMAN/${subCode(vehicle)}`, `GOMAN/${subCode(vehicle)}/${code}`]
          : [baseKey(group.id, code)];
      setOpenBases((current) => new Set([...current, ...keys]));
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
      <div className="vehicle-list team-tree__list">{sortByPrefix(list).map((vehicle) => renderItem(vehicle))}</div>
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

  // Lista de subgrupos. Dentro do GOMAN, cada subgrupo (construção, poda…) abre as bases; nos demais, as bases abrem os veículos.
  const renderSubsections = (
    prefix: string,
    items: Array<{ code: string; label: string; vehicles: T[] }>,
    nest: boolean
  ): ReactNode =>
    items.map((item) => {
      const key = `${prefix}/${item.code}`;
      const itemOpen = forceOpen || openBases.has(key);
      const domId = `${baseId}-${key.replace(/[^A-Za-z0-9]/g, "_")}`;
      return (
        <section key={key} className="team-tree__base">
          <div className="team-tree__row">
            <TreeCheck nodeKey={key} label={item.label} selection={selection} onToggle={onToggleSelection} />
            <h4>
              <button type="button" aria-expanded={itemOpen} aria-controls={domId} onClick={() => toggleBase(key)}>
                <ChevronDown size={13} aria-hidden="true" />
                <span>{item.label}</span>
                <span className="team-tree__count">{item.vehicles.length}</span>
              </button>
            </h4>
          </div>
          {itemOpen && (
            <div id={domId} className={nest ? "team-tree__bases team-tree__bases--nested" : "team-tree__runs"}>
              {nest ? renderSubsections(key, groupByBase(item.vehicles), false) : renderRuns(item.vehicles)}
            </div>
          )}
        </section>
      );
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
                <div className="team-tree__row">
                <TreeCheck nodeKey={group.id} label={TITLES[group.id]} selection={selection} onToggle={onToggleSelection} />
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
                </div>
                {isOpen && (
                  <div id={`${baseId}-${group.id}`} className="team-tree__bases">
                    {group.id === "GOMAN"
                      ? renderSubsections(group.id, groupBySubProcess(group.vehicles), true)
                      : renderSubsections(group.id, groupByBase(group.vehicles), false)}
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
