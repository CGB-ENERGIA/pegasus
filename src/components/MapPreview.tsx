import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ExternalLink, Footprints, LocateFixed, Orbit, Pause, Play, RotateCw, X } from "lucide-react";
import type { TeamPlan, Vehicle } from "../types";
import type { Glider } from "../map/glide";
import { describePlace, nearbyVehicles, streetViewUrl } from "../map/preview/nearby";
import type { Preview, PreviewMode } from "../map/preview/preview-scene";
import type { Ride, RidePose } from "../map/preview/ride";
import { currentPoint } from "../map/playback-points";
import { loadTrace, type DayTrace } from "../map/trace-load";
import { GateLoader } from "./GateLoader";
import type { MapSpot } from "./MapContextMenu";
import { PlaybackPoints, ScrubMarks } from "./PlaybackPoints";
import { Segmented } from "./controls";
import "./map-preview.css";

/** Metros por segundo na reprodução; 1× é o passo de um carro na estrada. */
const SPEEDS = { "1": 25, "5": 125, "15": 375 } as const;
type Speed = keyof typeof SPEEDS;

/** Escolhas do preview, lembradas entre uma abertura e outra. */
interface Choices {
  mode: PreviewMode;
  spin: boolean;
  speed: Speed;
}
const CHOICES_KEY = "pegasus.preview";

function readChoices(): Choices {
  let saved: Partial<Choices> = {};
  try {
    saved = JSON.parse(localStorage.getItem(CHOICES_KEY) ?? "{}") as Partial<Choices>;
  } catch {
    // Sem armazenamento ou valor estragado: vale o padrão.
  }
  return {
    mode: saved.mode === "walk" ? "walk" : "orbit",
    spin: saved.spin !== false,
    speed: saved.speed && saved.speed in SPEEDS ? saved.speed : "5"
  };
}

type RouteState = "off" | "loading" | "on" | "empty" | "failed";

const clock = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" });

function describeRide({ stoppedMinutes, jumped, kmh }: RidePose) {
  if (jumped) return "Sem sinal neste trecho";
  if (!stoppedMinutes) return `${Math.round(kmh)} km/h`;
  const hours = Math.floor(stoppedMinutes / 60);
  return `Parado ${hours ? `${hours}h${String(stoppedMinutes % 60).padStart(2, "0")}` : `${stoppedMinutes} min`}`;
}

const MOVES: Record<string, string> = { w: "w", a: "a", s: "s", d: "d", q: "q", e: "e", arrowup: "arrowup", arrowdown: "arrowdown", arrowleft: "arrowleft", arrowright: "arrowright", shift: "shift" };

interface Props {
  spot: MapSpot;
  vehicles: Vehicle[];
  plan: TeamPlan[];
  glider: Glider;
  /** Dia do histórico; null no ao vivo. */
  day: string | null;
  onSelect(id: string): void;
  onClose(): void;
}

/** Preview: o lugar em 3D, com ruas, casas e a frota. O 3D só é baixado quando a janela abre. */
export default function MapPreview({ spot, vehicles, plan, glider, day, onSelect, onClose }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const preview = useRef<Preview | null>(null);
  const [choices, setChoices] = useState(readChoices);
  /** Girando agora: pegar a câmera para o giro, sem mudar a preferência guardada. */
  const [spinning, setSpinning] = useState(choices.spin);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [away, setAway] = useState(false);
  const [route, setRoute] = useState<RouteState>("off");
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState<{ distance: number; pose: RidePose } | null>(null);
  const ride = useRef<Ride | null>(null);
  const trace = useRef<AbortController | null>(null);
  const [motionless] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const latest = useRef({ vehicles, plan, onSelect, choices });
  latest.current = { vehicles, plan, onSelect, choices };

  const choose = (change: Partial<Choices>) => {
    const next = { ...choices, ...change };
    setChoices(next);
    try {
      localStorage.setItem(CHOICES_KEY, JSON.stringify(next));
    } catch {
      // Sem armazenamento: a escolha só não fica lembrada.
    }
  };

  useEffect(() => {
    const container = stage.current;
    if (!container) return;
    const controller = new AbortController();
    let opened: Preview | null = null;
    const live = <A extends unknown[]>(run: (...args: A) => void) => (...args: A) => void (controller.signal.aborted || run(...args));
    setState("loading");
    setSpinning(latest.current.choices.spin);
    setAway(false);
    setRoute("off");
    setPlaying(false);
    setProgress(null);
    ride.current = null;
    void import("../map/preview/preview-scene")
      .then(({ openPreview }) =>
        controller.signal.aborted
          ? null
          : openPreview(
              {
                container,
                latitude: spot.latitude,
                longitude: spot.longitude,
                followId: spot.vehicleId,
                vehicles: latest.current.vehicles,
                plan: latest.current.plan,
                glider,
                mode: latest.current.choices.mode,
                spin: latest.current.choices.spin,
                motionless,
                onReady: live(() => setState("ready")),
                onGrab: live(() => setSpinning(false)),
                onAway: live(setAway),
                onRide: live((pose: RidePose, distance: number, ended: boolean) => {
                  setProgress({ pose, distance });
                  if (ended) setPlaying(false);
                }),
                onSelect: (id) => latest.current.onSelect(id)
              },
              controller.signal
            )
      )
      .then((scene) => {
        if (controller.signal.aborted) scene?.close();
        else preview.current = opened = scene;
      })
      .catch(() => !controller.signal.aborted && setState("failed"));
    return () => {
      controller.abort();
      trace.current?.abort();
      opened?.close();
      preview.current = null;
    };
  }, [spot, glider, motionless]);

  useEffect(() => preview.current?.setVehicles(vehicles), [vehicles]);
  useEffect(() => panel.current?.focus({ preventScroll: true }), []);

  const followed = vehicles.find((vehicle) => vehicle.id === spot.vehicleId) ?? null;
  const { latitude, longitude } = followed ?? spot;
  const { title, coordinates } = followed ? describePlace(latitude, longitude, followed) : spot;
  const near = nearbyVehicles(vehicles, latitude, longitude).filter(({ vehicle }) => vehicle.id !== spot.vehicleId).length;

  const play = (value: boolean, speed = choices.speed) => {
    preview.current?.playRide(value, SPEEDS[speed]);
    setPlaying(value);
  };

  /** Busca o percurso do dia, encaixa nas ruas e começa a passear. */
  const startRoute = async () => {
    if (!followed) return;
    trace.current?.abort();
    const controller = new AbortController();
    trace.current = controller;
    setRoute("loading");
    let found: DayTrace | null = null;
    let failed = false;
    await loadTrace({
      imei: followed.imei,
      day,
      lastUpdate: followed.lastUpdate,
      known: null,
      signal: controller.signal,
      onTrace: (value) => (found = value),
      onState: (value) => (failed = value.phase === "failed")
    });
    if (controller.signal.aborted) return;
    const points = (found as DayTrace | null)?.route ?? [];
    if (!points.length) return setRoute(failed ? "failed" : "empty");
    const { loadRide } = await import("../map/preview/load-ride");
    const built = await loadRide(points).catch(() => null);
    if (controller.signal.aborted) return;
    if (!built || !preview.current) return setRoute("empty");
    ride.current = built;
    preview.current.setRide(built);
    setProgress({ distance: 0, pose: built.at(0) });
    setRoute("on");
    play(true);
  };

  const leaveRoute = () => {
    preview.current?.leaveRide();
    preview.current?.setRide(null);
    ride.current = null;
    setPlaying(false);
    setProgress(null);
    setRoute("off");
  };

  const onKey = (event: KeyboardEvent<HTMLElement>, down: boolean) => {
    if (down && event.key === "Escape") {
      event.stopPropagation();
      onClose();
      return;
    }
    if ((event.target as HTMLElement).tagName === "INPUT" || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = MOVES[event.key.toLowerCase()];
    if (!key) return;
    if (key.startsWith("arrow")) event.preventDefault();
    preview.current?.press(key, down);
  };

  const hold = (key: string) => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      preview.current?.press(key, true);
    },
    onPointerUp: () => preview.current?.press(key, false),
    onPointerCancel: () => preview.current?.press(key, false),
    onKeyDown: (event: KeyboardEvent) => (event.key === "Enter" || event.key === " ") && preview.current?.press(key, true),
    onKeyUp: () => preview.current?.press(key, false),
    onContextMenu: (event: { preventDefault(): void }) => event.preventDefault()
  });

  const ready = state === "ready";
  const total = ride.current?.length ?? 1;
  const part = progress ? progress.distance / total : 0;
  const paused = !playing && part > 0 && part < 1;
  const built = ride.current;
  const points = built
    ? [
        { key: "start", title: "Início", timestamp: built.at(0).timestamp, at: 0, minutes: 0 },
        // Parada no primeiro sinal é onde o carro dormiu: o "Início" já a representa.
        ...built.stops().filter((stop) => stop.timestamp > built.at(0).timestamp).map((stop, index) => ({
          key: `stop-${index}`,
          title: `Parada ${index + 1}`,
          timestamp: stop.timestamp,
          at: stop.distance / total,
          minutes: stop.minutes
        })),
        { key: "end", title: "Fim", timestamp: built.at(total).timestamp, at: 1, minutes: 0 }
      ]
    : [];
  const walking = choices.mode === "walk";

  return (
    <section
      ref={panel}
      className="map-preview"
      role="dialog"
      aria-label={`Preview de ${title}`}
      tabIndex={-1}
      onKeyDown={(event) => onKey(event, true)}
      onKeyUp={(event) => onKey(event, false)}
      onBlur={() => preview.current?.releaseKeys()}
    >
      <header>
        <div>
          <strong>{title}</strong>
          <small>
            {coordinates}
            {` · ${near ? `${near} ${near === 1 ? "veículo" : "veículos"} por perto` : "nenhum outro veículo por perto"}`}
          </small>
        </div>
        <a
          className="compact-button"
          href={streetViewUrl(latitude, longitude)}
          target="_blank"
          rel="noopener noreferrer"
          title="Abre o Google Street View em outra aba, no lugar que está na tela. Nem todo lugar tem foto."
          onClick={(event) => {
            const looking = preview.current?.looking();
            if (looking) event.currentTarget.href = streetViewUrl(looking.latitude, looking.longitude);
          }}
        >
          <ExternalLink size={15} aria-hidden="true" />
          <span>Ver na rua</span>
        </a>
        <button type="button" className="icon-button" aria-label="Fechar preview" onClick={onClose}>
          <X size={17} aria-hidden="true" />
        </button>
      </header>

      <div className="map-preview__stage" data-state={state} data-mode={choices.mode}>
        <div ref={stage} className="map-preview__scene" />
        {state === "loading" ? <GateLoader label="Montando a vista 3D" /> : null}
        {state === "failed" ? (
          <p className="map-preview__failed" role="alert">
            Não foi possível montar a vista 3D neste aparelho. Você ainda pode usar “Ver na rua”.
          </p>
        ) : null}
        {ready && away ? (
          <button type="button" className="compact-button map-preview__back" onClick={() => preview.current?.recenter()}>
            <LocateFixed size={15} aria-hidden="true" />
            <span>{spot.vehicleId ? "Voltar ao veículo" : "Voltar ao ponto"}</span>
          </button>
        ) : null}
        {ready && walking ? (
          <div className="map-preview__pad" role="group" aria-label="Andar">
            <button type="button" aria-label="Para a frente" {...hold("go")}><ArrowUp size={19} aria-hidden="true" /></button>
            <button type="button" aria-label="Para a esquerda" {...hold("left")}><ArrowLeft size={19} aria-hidden="true" /></button>
            <button type="button" aria-label="Para trás" {...hold("back")}><ArrowDown size={19} aria-hidden="true" /></button>
            <button type="button" aria-label="Para a direita" {...hold("right")}><ArrowRight size={19} aria-hidden="true" /></button>
          </div>
        ) : null}
      </div>

      {route === "on" && progress ? (
        <div className="map-preview__ride" role="group" aria-label="Reprodução da rota">
          <button type="button" className="playback-toggle" onClick={() => play(!playing)}>
            {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
            {playing ? "Pausar" : paused ? "Retomar" : "Reproduzir"}
          </button>
          <label className="playback-scrub">
            <span className="sr-only">Ponto da rota</span>
            <span className="playback-track">
            <input
              type="range"
              min={0}
              max={1000}
              value={Math.round(part * 1000)}
              style={{ "--fill": `${part * 100}%` } as CSSProperties}
              onChange={(event) => preview.current?.seekRide((Number(event.target.value) / 1000) * total)}
            />
              <ScrubMarks points={points} />
            </span>
          </label>
          <output>
            <b>{clock.format(progress.pose.timestamp)}</b> {describeRide(progress.pose)}
          </output>
          <Segmented
            label="Velocidade"
            value={choices.speed}
            onChange={(speed) => {
              choose({ speed });
              if (playing) preview.current?.playRide(true, SPEEDS[speed]);
              else preview.current?.setRideSpeed(SPEEDS[speed]);
            }}
            options={(Object.keys(SPEEDS) as Speed[]).map((speed) => ({ value: speed, label: `${speed}×` }))}
          />
          <button type="button" className="icon-button" aria-label="Sair da rota" title="Sair da rota" onClick={leaveRoute}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {route === "on" && progress ? (
        <PlaybackPoints points={points} current={currentPoint(points, part)} onPick={(point) => preview.current?.seekRide(point.at * total)} />
      ) : null}

      <footer>
        <Segmented
          label="Como se mover"
          value={choices.mode}
          onChange={(mode) => {
            choose({ mode });
            preview.current?.setMode(mode);
          }}
          options={[
            { value: "orbit", label: "Girar em volta", icon: <Orbit size={15} aria-hidden="true" /> },
            { value: "walk", label: "Andar", icon: <Footprints size={15} aria-hidden="true" /> }
          ]}
        />
        {!walking && !motionless && route !== "on" ? (
          <button
            type="button"
            className="compact-button"
            aria-pressed={spinning}
            onClick={() => {
              setSpinning(!spinning);
              choose({ spin: !spinning });
              preview.current?.setSpin(!spinning);
            }}
          >
            {spinning ? <Pause size={15} aria-hidden="true" /> : <RotateCw size={15} aria-hidden="true" />}
            <span>{spinning ? "Parar giro" : "Giro automático"}</span>
          </button>
        ) : null}
        {followed && route !== "on" ? (
          <button type="button" className="compact-button" disabled={!ready || route === "loading"} onClick={() => void startRoute()}>
            <Play size={15} aria-hidden="true" />
            <span>{route === "loading" ? "Preparando a rota…" : "Reproduzir rota"}</span>
          </button>
        ) : null}
        <p className="map-preview__hint" role="status">
          {route === "empty"
            ? "Sem percurso para reproduzir neste dia."
            : route === "failed"
              ? "A TrackCEO não respondeu. Tente de novo em instantes."
              : walking
                ? "Arraste para olhar. Clique no chão ou use W A S D para andar; a roda sobe e desce."
                : "Arraste para girar e incline. Com o botão direito, arrasta o mapa."}
        </p>
      </footer>
    </section>
  );
}
