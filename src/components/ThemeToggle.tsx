import { useId, useRef, useState, type MouseEvent } from "react";
import type { Theme } from "../theme/theme";
import type { Origin } from "../theme/reveal";
import "./theme-toggle.css";

interface Props {
  theme: Theme;
  onToggle: (origin: Origin) => void;
}

const RAYS = Array.from({ length: 8 }, (_, index) => index * 45);

/**
 * Botão de tema: um pedaço de céu. No escuro, a lua e as estrelas que piscam; no claro, o sol vinho com raios e
 * nuvens. A bolinha atravessa a pílula (esticando no caminho), a lua vira sol e o tema novo se abre da posição do botão.
 */
export function ThemeToggle({ theme, onToggle }: Props) {
  const maskId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [moving, setMoving] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const light = theme === "light";

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    const rect = (button.current ?? event.currentTarget).getBoundingClientRect();
    setMoving(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMoving(false), 760);
    onToggle({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  };

  return (
    <button
      ref={button}
      type="button"
      role="switch"
      aria-checked={light}
      aria-label="Tema claro"
      title={light ? "Voltar ao tema escuro" : "Mudar para o tema claro"}
      className={`theme-toggle${moving ? " is-moving" : ""}`}
      data-state={theme}
      onClick={handleClick}
    >
      <span className="theme-toggle__sky theme-toggle__sky--night" aria-hidden="true" />
      <span className="theme-toggle__sky theme-toggle__sky--day" aria-hidden="true" />
      <span className="theme-toggle__stars" aria-hidden="true">
        <i style={{ left: "52%", top: "22%", ["--d" as string]: "0s" }} />
        <i style={{ left: "66%", top: "52%", ["--d" as string]: "0.7s" }} />
        <i style={{ left: "78%", top: "24%", ["--d" as string]: "1.3s" }} />
        <i style={{ left: "58%", top: "68%", ["--d" as string]: "0.35s" }} />
      </span>
      <span className="theme-toggle__clouds" aria-hidden="true">
        <i className="theme-toggle__cloud theme-toggle__cloud--a" />
        <i className="theme-toggle__cloud theme-toggle__cloud--b" />
      </span>
      <span className="theme-toggle__orb" aria-hidden="true">
        <span className="theme-toggle__body">
          <svg viewBox="0 0 32 32" focusable="false">
            <defs>
              <mask id={maskId}>
                <rect width="32" height="32" fill="#fff" />
                <circle className="theme-toggle__bite" cx="22" cy="11" r="7.6" fill="#000" />
              </mask>
              <radialGradient id={`${maskId}-sun`} cx="35%" cy="30%" r="80%">
                <stop offset="0" stopColor="#ff9db4" />
                <stop offset="0.55" stopColor="#e0527a" />
                <stop offset="1" stopColor="#b82054" />
              </radialGradient>
            </defs>
            <g className="theme-toggle__rays">
              {RAYS.map((angle, index) => (
                <line
                  key={angle}
                  x1="16"
                  y1="2.6"
                  x2="16"
                  y2="6.2"
                  style={{ ["--a" as string]: `${angle}deg`, ["--i" as string]: index }}
                />
              ))}
            </g>
            <circle className="theme-toggle__sun" cx="16" cy="16" r="8.2" fill={`url(#${maskId}-sun)`} />
            <g className="theme-toggle__moon" mask={`url(#${maskId})`}>
              <circle cx="16" cy="16" r="8.8" fill="#f1ecee" />
              <circle cx="11.5" cy="19.5" r="1.5" fill="#d3c9cd" />
              <circle cx="15.5" cy="22.5" r="1" fill="#d3c9cd" />
              <circle cx="9.5" cy="14" r="1" fill="#d3c9cd" />
            </g>
          </svg>
        </span>
      </span>
    </button>
  );
}
