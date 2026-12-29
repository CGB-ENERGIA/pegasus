import { useCallback, useEffect, useRef, useState } from "react";
import type { Coordinate } from "../types";
import { nextHold } from "../map/day-replay";
import { resumeFrom } from "../map/playback-points";

/** O percurso inteiro passa neste tempo, igual à reprodução do cartão do veículo. */
const DURATION_MS = 28_000;
/** A barra anda pela distância: sem descansar, uma parada de uma hora passaria num quadro só. */
const HOLD_MS = 1_300;

/** Reproduz um percurso, ou só o trecho marcado nele (`cut`), descansando em cada parada (`holds`, de 0 a 1, em ordem): o mapa lê `progressRef` a cada quadro; a barra acompanha `progress`, mais devagar. */
export function useReplay(route: Coordinate[], holds: readonly number[], cut: readonly [number, number] | null) {
  const [begin, finish] = cut ?? [0, 1];
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const progressRef = useRef(0);

  const seek = useCallback((at: number) => {
    progressRef.current = Math.min(1, Math.max(0, at));
    setProgress(progressRef.current);
  }, []);

  useEffect(() => {
    if (!playing || route.length < 2) return;
    // Quem pediu menos movimento vê o percurso pronto e anda pela barra.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      seek(finish);
      setPlaying(false);
      return;
    }
    let frame = 0;
    let shownAt = 0;
    let last = performance.now();
    let heldUntil = 0;
    const tick = (now: number) => {
      const from = progressRef.current;
      const to = now < heldUntil ? from : Math.min(finish, from + Math.max(0, now - last) / DURATION_MS);
      const hold = nextHold(holds, from, to);
      if (hold !== null) heldUntil = now + HOLD_MS;
      progressRef.current = hold ?? to;
      last = now;
      const ended = progressRef.current >= finish;
      if (ended || hold !== null || now - shownAt >= 80) {
        shownAt = now;
        setProgress(progressRef.current);
      }
      if (ended) setPlaying(false);
      else frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [finish, holds, playing, route, seek]);

  const start = useCallback(() => {
    seek(0);
    setPlaying(true);
  }, [seek]);
  const pause = useCallback(() => {
    setPlaying(false);
    setProgress(progressRef.current);
  }, []);
  const toggle = useCallback(() => {
    if (playing) return pause();
    const at = resumeFrom(true, progressRef.current);
    // Fora do trecho marcado, ou no fim dele: começa pelo começo do trecho.
    seek(at >= begin && at < finish ? at : begin);
    setPlaying(true);
  }, [begin, finish, pause, playing, seek]);

  return { playing, progress, progressRef, start, pause, toggle, seek };
}
