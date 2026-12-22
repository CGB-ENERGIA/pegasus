import { BASE_LABELS, groupBySubProcess, groupIdOf } from "./team-groups";

/**
 * Marcações do painel "Equipes e veículos". Cada chave é um nó da árvore:
 * grupo ("GERE"), subgrupo do GOMAN ("GOMAN/PODA") ou base ("GERE/BCB", "GOMAN/PODA/BCB").
 * Lista vazia = sem filtro. A lista nunca guarda um nó junto com um ancestral dele.
 */
type Selectable = { team?: { processo: string; base?: string }; sector?: string };
export type SelectionState = "checked" | "partial" | "none";

/** Caminho do veículo na árvore, do grupo até a base. */
export function selectionPath(vehicle: Selectable): string[] {
  const group = groupIdOf(vehicle);
  const parts: string[] = [group];
  if (group === "GOMAN") parts.push(groupBySubProcess([vehicle])[0]?.code ?? "GOMAN");
  parts.push((vehicle.team?.base ?? "").trim().toUpperCase());
  return parts.map((_, index) => parts.slice(0, index + 1).join("/"));
}

/** `pathOf` troca a árvore: a página de Alertas põe as motos à parte. */
export function filterBySelection<T extends Selectable>(vehicles: T[], selection: readonly string[], pathOf: (vehicle: T) => string[] = selectionPath): T[] {
  if (!selection.length) return vehicles;
  const selected = new Set(selection);
  return vehicles.filter((vehicle) => pathOf(vehicle).some((key) => selected.has(key)));
}

const isInside = (key: string, ancestor: string) => key.startsWith(`${ancestor}/`);

export function selectionState(key: string, selection: readonly string[]): SelectionState {
  if (selection.some((item) => item === key || isInside(key, item))) return "checked";
  if (selection.some((item) => isInside(item, key))) return "partial";
  return "none";
}

/**
 * Marca ou desmarca um nó. Marcar um pai absorve os filhos; marcar o último filho vira o pai;
 * desmarcar um filho de um pai marcado mantém os irmãos. `vehicles` diz quais filhos existem.
 */
export function toggleSelection<T extends Selectable>(selection: readonly string[], key: string, vehicles: T[], pathOf: (vehicle: T) => string[] = selectionPath): string[] {
  const paths = vehicles.map((vehicle) => pathOf(vehicle));
  const childrenOf = (parent: string) => [
    ...new Set(
      paths.flatMap((path) => {
        const child = path[path.indexOf(parent) + 1];
        return path.includes(parent) && child ? [child] : [];
      })
    )
  ];

  if (selectionState(key, selection) === "checked") {
    let next = selection.filter((item) => item !== key);
    const ancestor = selection.find((item) => isInside(key, item));
    if (ancestor) {
      next = next.filter((item) => item !== ancestor);
      let current = ancestor;
      while (current !== key) {
        const children = childrenOf(current);
        const onPath = children.find((child) => child === key || isInside(key, child));
        next.push(...children.filter((child) => child !== onPath));
        if (!onPath) break;
        current = onPath;
      }
    }
    return next;
  }

  let next = [...selection.filter((item) => !isInside(item, key)), key];
  let node = key;
  while (node.includes("/")) {
    const parent = node.slice(0, node.lastIndexOf("/"));
    const siblings = childrenOf(parent);
    if (!siblings.length || !siblings.every((child) => next.includes(child))) break;
    next = [...next.filter((item) => !siblings.includes(item)), parent];
    node = parent;
  }
  return next;
}

/** Texto curto do que está marcado, para o aviso de filtro. */
export function describeSelection(selection: readonly string[]): string {
  const label = (key: string) => {
    const [group, ...rest] = key.split("/");
    if (group === "GOMAN") {
      const [sub, base] = rest;
      if (sub === undefined) return group;
      return base === undefined ? sub : `${sub} › ${BASE_LABELS[base] ?? (base || "Sem base")}`;
    }
    const [base] = rest;
    return base === undefined ? group : `${group} › ${BASE_LABELS[base] ?? (base || "Sem base")}`;
  };
  if (selection.length > 3) return `${selection.slice(0, 2).map(label).join(", ")} e mais ${selection.length - 2}`;
  return selection.map(label).join(", ");
}
