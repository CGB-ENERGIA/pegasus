import { useEffect, useRef, useState } from "react";
import { ChevronDown, Users } from "lucide-react";
import { formatNumber } from "../../format";
import { describeSelection, selectionState } from "../../map/group-selection";
import type { TeamNode } from "../../map/team-scope";

interface Props {
  nodes: TeamNode[];
  groups: string[];
  /** Quantos veículos o filtro deixa passar, e quantos há. */
  shown: number;
  total: number;
  onToggle: (key: string) => void;
  onClear: () => void;
}

/** Escolha de grupos, como no painel "Equipes e veículos": grupo, processo e base, com caixas de marcação. */
export function TeamFilter({ nodes, groups, shown, total, onToggle, onClear }: Props) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const expand = (key: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const rows = (list: TeamNode[], level: number) =>
    list.map((node) => {
      const state = selectionState(node.key, groups);
      const isOpen = expanded.has(node.key);
      return (
        <li key={node.key}>
          <div className="team-filter__row" style={{ paddingLeft: level * 20 }}>
            {node.children.length ? (
              <button type="button" className="team-filter__expand" aria-expanded={isOpen} aria-label={`${isOpen ? "Fechar" : "Abrir"} ${node.label}`} onClick={() => expand(node.key)}>
                <ChevronDown size={15} aria-hidden="true" />
              </button>
            ) : (
              <span className="team-filter__expand" />
            )}
            <label>
              <input
                type="checkbox"
                checked={state === "checked"}
                ref={(input) => {
                  if (input) input.indeterminate = state === "partial";
                }}
                onChange={() => onToggle(node.key)}
              />
              <span>{node.label}</span>
              <small>{formatNumber(node.count)}</small>
            </label>
          </div>
          {isOpen && node.children.length ? <ul>{rows(node.children, level + 1)}</ul> : null}
        </li>
      );
    });

  return (
    <div className="team-filter" ref={box}>
      <button ref={button} type="button" className={`compact-button team-filter__button${groups.length ? " is-filtered" : ""}`} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>
        <Users size={15} aria-hidden="true" />
        <span>{groups.length ? describeSelection(groups) : "Todas as equipes"}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {open ? (
        <div className="team-filter__panel" role="dialog" aria-label="Filtrar por equipes">
          <header>
            <span>{formatNumber(shown)} de {formatNumber(total)} veículos</span>
            <button type="button" disabled={!groups.length} onClick={onClear}>Todas as equipes</button>
          </header>
          <ul>{rows(nodes, 0)}</ul>
        </div>
      ) : null}
    </div>
  );
}
