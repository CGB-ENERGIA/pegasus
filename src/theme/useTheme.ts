import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { applyTheme, nextTheme, readTheme, writeTheme, type Theme } from "./theme";
import { runThemeChange, type Origin } from "./reveal";

const themeColorMeta = () => document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');

/** Tema da página: lê a escolha guardada, aplica no documento e troca com a revelação circular a partir de `origin`. */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => readTheme(typeof window === "undefined" ? undefined : window.localStorage));
  const current = useRef(theme);

  useEffect(() => {
    current.current = theme;
    applyTheme(document.documentElement, themeColorMeta(), theme);
    writeTheme(window.localStorage, theme);
  }, [theme]);

  const toggle = useCallback((origin: Origin) => {
    const next = nextTheme(current.current);
    runThemeChange(() => {
      // Dentro da transição o documento precisa já estar no tema novo: aplica na hora, não só no efeito.
      applyTheme(document.documentElement, themeColorMeta(), next);
      flushSync(() => setTheme(next));
    }, origin);
  }, []);

  return { theme, toggle };
}
