/** Tema claro/escuro do Pegasus: a escolha fica guardada no aparelho e vira o atributo `data-theme` da página. */

export type Theme = "dark" | "light";

export const THEME_KEY = "pegasus-theme";

/** Cor da barra do navegador (meta theme-color) em cada tema: o fundo da página. */
export const THEME_COLORS: Record<Theme, string> = { dark: "#0f0c0d", light: "#f1ecec" };

type Leitura = Pick<Storage, "getItem">;
type Gravacao = Pick<Storage, "setItem">;

/** Sem escolha guardada vale o escuro, a identidade do Pegasus. */
export function readTheme(storage: Leitura | undefined): Theme {
  try {
    return storage?.getItem(THEME_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function writeTheme(storage: Gravacao | undefined, theme: Theme): void {
  try {
    storage?.setItem(THEME_KEY, theme);
  } catch {
    // Armazenamento cheio ou bloqueado: o tema vale só nesta visita.
  }
}

export const nextTheme = (theme: Theme): Theme => (theme === "dark" ? "light" : "dark");

export function applyTheme(
  root: { dataset: Record<string, string | undefined> },
  themeColorMeta: { content: string } | null,
  theme: Theme
): void {
  root.dataset.theme = theme;
  if (themeColorMeta) themeColorMeta.content = THEME_COLORS[theme];
}
