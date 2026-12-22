import { describe, expect, test } from "bun:test";
import { THEME_COLORS, THEME_KEY, applyTheme, nextTheme, readTheme, writeTheme } from "./theme";

const memoria = (inicial?: string) => {
  const dados = new Map<string, string>(inicial === undefined ? [] : [[THEME_KEY, inicial]]);
  return { getItem: (k: string) => dados.get(k) ?? null, setItem: (k: string, v: string) => void dados.set(k, v), dados };
};

describe("tema claro/escuro", () => {
  test("sem escolha guardada, o tema é o escuro (a identidade do Pegasus)", () => {
    expect(readTheme(memoria())).toBe("dark");
    expect(readTheme(undefined)).toBe("dark");
  });

  test("lê a escolha guardada e ignora lixo", () => {
    expect(readTheme(memoria("light"))).toBe("light");
    expect(readTheme(memoria("dark"))).toBe("dark");
    expect(readTheme(memoria("azul"))).toBe("dark");
  });

  test("grava a escolha; armazenamento bloqueado não derruba nada", () => {
    const m = memoria();
    writeTheme(m, "light");
    expect(m.dados.get(THEME_KEY)).toBe("light");
    const quebrado = { getItem: () => { throw new Error("bloqueado"); }, setItem: () => { throw new Error("cheio"); } };
    expect(() => writeTheme(quebrado, "light")).not.toThrow();
    expect(readTheme(quebrado)).toBe("dark");
  });

  test("alterna entre os dois", () => {
    expect(nextTheme("dark")).toBe("light");
    expect(nextTheme("light")).toBe("dark");
  });

  test("aplica o tema na página: atributo data-theme e a cor da barra do navegador", () => {
    const meta = { content: "" };
    const root = { dataset: {} as Record<string, string> };
    applyTheme(root, meta, "light");
    expect(root.dataset.theme).toBe("light");
    expect(meta.content).toBe(THEME_COLORS.light);
    applyTheme(root, meta, "dark");
    expect(root.dataset.theme).toBe("dark");
    expect(meta.content).toBe(THEME_COLORS.dark);
    expect(() => applyTheme(root, null, "light")).not.toThrow();
  });
});
