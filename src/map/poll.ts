/** Consulta repetida que só trabalha com a tela aberta. Aba escondida não gasta rede; ao voltar, atualiza na hora. */
export interface PollHost {
  now: () => number;
  visible: () => boolean;
  /** Agenda uma vez; devolve como cancelar. */
  later: (run: () => void, ms: number) => () => void;
  /** Avisa quando a tela volta a aparecer; devolve como parar de avisar. */
  onReturn: (run: () => void) => () => void;
}

const browser: PollHost = {
  now: () => Date.now(),
  visible: () => document.visibilityState === "visible",
  later: (run, ms) => {
    const timer = window.setTimeout(run, ms);
    return () => window.clearTimeout(timer);
  },
  onReturn: (run) => {
    const changed = () => {
      if (document.visibilityState === "visible") run();
    };
    document.addEventListener("visibilitychange", changed);
    return () => document.removeEventListener("visibilitychange", changed);
  }
};

/** A primeira consulta é de quem chama. `every` em função permite acelerar enquanto algo está em andamento. */
export function pollWhileVisible(run: () => unknown, every: number | (() => number), host: PollHost = browser): () => void {
  const wait = () => (typeof every === "function" ? every() : every);
  let last = host.now();
  let cancel: (() => void) | null = null;
  const schedule = () => {
    cancel?.();
    cancel = host.later(tick, Math.max(0, last + wait() - host.now()));
  };
  const tick = () => {
    cancel = null;
    // Escondida: para aqui; a volta da tela retoma.
    if (!host.visible()) return;
    if (host.now() - last >= wait()) {
      last = host.now();
      run();
    }
    schedule();
  };
  const stopReturn = host.onReturn(tick);
  schedule();
  return () => {
    cancel?.();
    stopReturn();
  };
}
