/**
 * Troca de tema com uma "revelação" circular: o tema novo se abre como um círculo a partir do botão e cobre a tela.
 * Usa a View Transitions API; sem suporte (ou com "reduzir movimento" ligado) a troca é imediata.
 */

export interface Origin {
  x: number;
  y: number;
}

interface TransitionLike {
  ready: Promise<unknown>;
  finished?: Promise<unknown>;
}

interface DocumentLike {
  startViewTransition?: (update: () => void) => TransitionLike;
  documentElement?: { animate: (keyframes: Record<string, unknown>, options: Record<string, unknown>) => unknown };
}

interface Environment {
  doc: DocumentLike;
  reducedMotion: boolean;
  size: { width: number; height: number };
}

export const REVEAL_MS = 720;

/** Raio que vai do ponto até o canto mais distante da tela. */
export const revealRadius = (x: number, y: number, width: number, height: number) =>
  Math.hypot(Math.max(x, width - x), Math.max(y, height - y));

function browserEnvironment(): Environment {
  return {
    doc: document as unknown as DocumentLike,
    reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    size: { width: window.innerWidth, height: window.innerHeight }
  };
}

export function runThemeChange(update: () => void, origin: Origin, env: Environment = browserEnvironment()): void {
  const { doc, reducedMotion, size } = env;
  if (reducedMotion || typeof doc.startViewTransition !== "function" || !doc.documentElement) {
    update();
    return;
  }
  const radius = revealRadius(origin.x, origin.y, size.width, size.height);
  const root = doc.documentElement;
  const transition = doc.startViewTransition(update);
  void transition.ready
    .then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${origin.x}px ${origin.y}px)`, `circle(${radius}px at ${origin.x}px ${origin.y}px)`] },
        { duration: REVEAL_MS, easing: "cubic-bezier(0.22, 0.8, 0.2, 1)", pseudoElement: "::view-transition-new(root)" }
      );
    })
    .catch(() => undefined);
}
