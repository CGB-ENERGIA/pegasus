import { useEffect, useRef, type CSSProperties } from "react";
import "./playback-points.css";

interface Point {
  key: string;
  title: string;
  timestamp: number;
  at: number;
  minutes: number;
}

const clock = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" });
const duration = (minutes: number) => (minutes < 60 ? `${Math.round(minutes)} min` : `${(minutes / 60).toFixed(1)} h`);

/** Os momentos marcados sobre a barra de progresso. */
export function ScrubMarks({ points }: { points: ReadonlyArray<{ key: string; at: number }> }) {
  return (
    <>
      {points.map((point) => (
        <i key={point.key} className="scrub-mark" aria-hidden="true" style={{ "--at": point.at } as CSSProperties} />
      ))}
    </>
  );
}

/** A lista dos momentos; escolher um leva a reprodução até lá. */
export function PlaybackPoints<P extends Point>({ points, current, onPick }: { points: readonly P[]; current: number; onPick(point: P): void }) {
  const list = useRef<HTMLOListElement>(null);
  // Acompanha a reprodução sem rolar o resto do cartão.
  useEffect(() => {
    const box = list.current;
    const item = box?.children[current] as HTMLElement | undefined;
    if (!box || !item) return;
    box.scrollTop = item.offsetTop - box.clientHeight / 2 + item.offsetHeight / 2;
    box.scrollLeft = item.offsetLeft - box.clientWidth / 2 + item.offsetWidth / 2;
  }, [current]);
  if (points.length < 2) return null;
  return (
    <ol ref={list} className="playback-points" aria-label="Pontos do dia">
      {points.map((point, index) => (
        <li key={point.key}>
          <button type="button" aria-current={index === current ? "step" : undefined} onClick={() => onPick(point)}>
            <time>{clock.format(point.timestamp)}</time>
            <span>{point.title}</span>
            {point.minutes >= 1 ? <small>{duration(point.minutes)}</small> : null}
          </button>
        </li>
      ))}
    </ol>
  );
}
