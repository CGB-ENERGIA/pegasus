import type { CSSProperties } from "react";
import { Pause, Play, X } from "lucide-react";
import type { ReplayMoment } from "../map/day-replay";
import { ScrubMarks } from "./PlaybackPoints";
import "./replay-bar.css";

interface Props {
  label: string;
  color: string;
  moment: ReplayMoment | null;
  marks: ReadonlyArray<{ key: string; at: number }>;
  progress: number;
  playing: boolean;
  onToggle(): void;
  onSeek(at: number): void;
  onClose(): void;
}

/** A reprodução de um dia da comparação: o que o carro fazia em cada horário, com a barra para ir e voltar. */
export function ReplayBar({ label, color, moment, marks, progress, playing, onToggle, onSeek, onClose }: Props) {
  return (
    <section className="replay-bar" aria-label={`Percurso de ${label}`} style={{ "--day-color": color } as CSSProperties}>
      <button type="button" className="replay-bar__play" onClick={onToggle} aria-label={playing ? "Pausar" : "Reproduzir"} title={playing ? "Pausar" : "Reproduzir"}>
        {playing ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
      </button>
      <div className="replay-bar__main">
        <p>
          <strong><i aria-hidden="true" />{label}</strong>
          {moment ? <time>{moment.time}</time> : null}
          {moment ? <span>{moment.text}</span> : null}
        </p>
        <span className="playback-track">
          <input
            type="range"
            min={0}
            max={1000}
            value={Math.round(progress * 1000)}
            aria-label="Horário do percurso"
            aria-valuetext={moment ? `${moment.time}, ${moment.text}` : undefined}
            style={{ "--fill": `${progress * 100}%` } as CSSProperties}
            onChange={(event) => onSeek(Number(event.target.value) / 1000)}
          />
          <ScrubMarks points={marks} />
        </span>
      </div>
      <button type="button" className="replay-bar__close" onClick={onClose} aria-label="Voltar a ver todos os dias" title="Voltar a ver todos os dias">
        <X size={16} aria-hidden="true" />
      </button>
    </section>
  );
}
