import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { ArrowLeft, ArrowRight, Flag, MapPin, Pause, Play, Repeat, X } from "lucide-react";
import type { ReplayMoment } from "../map/day-replay";
import { historyDuration } from "../map/day-history";
import type { ReplaySection, SectionLeg } from "../map/replay-section";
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
  /** As marcas do trecho, na ordem em que foram postas: nenhuma, uma ou as duas. */
  flags: readonly number[];
  section: ReplaySection | null;
  onFlags(flags: number[]): void;
  /** Arrastando uma marca: o carro vai junto. */
  onDragFlag(flags: number[], at: number): void;
  onClose(): void;
}

/** A reprodução de um dia da comparação: o que o carro fazia em cada horário, com a barra para ir e voltar. */
export function ReplayBar({ label, color, moment, marks, progress, playing, onToggle, onSeek, flags, section, onFlags, onDragFlag, onClose }: Props) {
  const track = useRef<HTMLSpanElement>(null);
  const letter = (index: number) => (flags.length === 2 && flags[index] > flags[1 - index] ? "B" : "A");
  const move = (index: number, at: number) => {
    const next = Math.min(1, Math.max(0, at));
    onDragFlag(flags.map((flag, other) => (other === index ? next : flag)), next);
  };
  const drag = (index: number) => (event: PointerEvent<HTMLButtonElement>) => {
    const box = track.current?.getBoundingClientRect();
    if (!box || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    move(index, (event.clientX - box.left - KNOB) / (box.width - 2 * KNOB));
  };
  const nudge = (index: number) => (event: KeyboardEvent) => {
    const step = { ArrowLeft: -0.005, ArrowRight: 0.005 }[event.key];
    if (!step) return;
    event.preventDefault();
    move(index, flags[index] + step);
  };
  const [from, to] = flags.length === 2 ? [Math.min(...flags), Math.max(...flags)] : [0, 0];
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
        <span ref={track} className={`playback-track ${flags.length === 2 ? "has-cut" : ""}`} style={{ "--from": from, "--to": to } as CSSProperties}>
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
          {flags.map((flag, index) => (
            <button
              key={index}
              type="button"
              role="slider"
              className="replay-flag"
              style={{ "--at": flag } as CSSProperties}
              aria-label={letter(index) === "A" ? "Começo do trecho" : "Fim do trecho"}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(flag * 100)}
              title="Arraste para ajustar"
              onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
              onPointerMove={drag(index)}
              onKeyDown={nudge(index)}
            >
              {letter(index)}
            </button>
          ))}
        </span>
      </div>
      <button
        type="button"
        className="replay-bar__mark"
        disabled={flags.length === 1 && Math.abs(progress - flags[0]) < 0.002}
        onClick={() => onFlags(flags.length === 2 ? [] : [...flags, progress])}
        title={flags.length === 2 ? "Voltar ao dia inteiro" : flags.length ? "Leve o carro até o outro ponto e marque o fim" : "Avaliar só um pedaço do percurso, a partir daqui"}
      >
        <Flag size={14} aria-hidden="true" />
        {flags.length === 2 ? "Limpar trecho" : flags.length ? "Marcar fim" : "Marcar trecho"}
      </button>
      <button type="button" className="replay-bar__close" onClick={onClose} aria-label="Voltar a ver todos os dias" title="Voltar a ver todos os dias">
        <X size={16} aria-hidden="true" />
      </button>
      {section ? <Section section={section} /> : null}
    </section>
  );
}

/** O puxador da barra anda de 6,5 px até 6,5 px antes do fim, e as marcas também. */
const KNOB = 6.5;
const kmText = (value: number) => `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;
const roadText = (leg: SectionLeg) => `${kmText(leg.km)}${leg.stoppedMinutes ? `, ${historyDuration(leg.stoppedMinutes)} parado` : ""}`;

function Section({ section }: { section: ReplaySection }) {
  const { trip } = section;
  return (
    <div className="replay-section" aria-live="polite">
      {trip ? (
        <dl>
          <div>
            <dt><ArrowRight size={14} aria-hidden="true" />Ida</dt>
            <dd>{historyDuration(trip.go.minutes)}</dd>
            <dd className="replay-section__note">{trip.go.from} às {trip.go.to}</dd>
            <dd className="replay-section__note">{roadText(trip.go)}</dd>
          </div>
          <div>
            <dt><MapPin size={14} aria-hidden="true" />No local</dt>
            <dd>{trip.stay.minutes ? historyDuration(trip.stay.minutes) : "não parou"}</dd>
            <dd className="replay-section__note">{trip.stay.place}</dd>
          </div>
          <div>
            <dt><ArrowLeft size={14} aria-hidden="true" />Volta</dt>
            <dd>{trip.back ? historyDuration(trip.back.minutes) : "não voltou"}</dd>
            <dd className="replay-section__note">{trip.back ? `${trip.back.from} às ${trip.back.to}` : "a A nesse dia"}</dd>
            {trip.back ? <dd className="replay-section__note">{roadText(trip.back)}</dd> : null}
          </div>
          {trip.back ? (
            <div>
              <dt><Repeat size={14} aria-hidden="true" />Ida e volta</dt>
              <dd>{historyDuration(trip.go.minutes + trip.back.minutes)}</dd>
              <dd className="replay-section__note">{kmText(trip.go.km + trip.back.km)}</dd>
            </div>
          ) : null}
        </dl>
      ) : (
        <p>Nesse trecho o carro não saiu do lugar.</p>
      )}
      <p>
        Trecho de A a B: {section.from} às {section.to}, {historyDuration(section.minutes)} e {kmText(section.km)}{section.stoppedMinutes ? `, com ${historyDuration(section.stoppedMinutes)} parado` : ""}.
      </p>
    </div>
  );
}
