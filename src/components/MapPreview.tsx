import { useEffect, useRef, useState } from "react";
import { ExternalLink, Pause, RotateCw, X } from "lucide-react";
import type { TeamPlan, Vehicle } from "../types";
import type { Glider } from "../map/glide";
import { describePlace, nearbyVehicles, streetViewUrl } from "../map/preview/nearby";
import type { Preview } from "../map/preview/preview-scene";
import { GateLoader } from "./GateLoader";
import type { MapSpot } from "./MapContextMenu";
import "./map-preview.css";

const SPIN_KEY = "pegasus.previewSpin";

function readSpin() {
  try {
    return localStorage.getItem(SPIN_KEY) !== "off";
  } catch {
    return true;
  }
}

interface Props {
  spot: MapSpot;
  vehicles: Vehicle[];
  plan: TeamPlan[];
  glider: Glider;
  onSelect(id: string): void;
  onClose(): void;
}

/** Preview: o lugar visto em 3D, com a frota em volume. O 3D só é baixado quando a janela abre. */
export default function MapPreview({ spot, vehicles, plan, glider, onSelect, onClose }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const preview = useRef<Preview | null>(null);
  const [spin, setSpin] = useState(readSpin);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [motionless] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const latest = useRef({ vehicles, plan, onSelect, spin });
  latest.current = { vehicles, plan, onSelect, spin };

  useEffect(() => {
    const container = stage.current;
    if (!container) return;
    const controller = new AbortController();
    let opened: Preview | null = null;
    setState("loading");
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
                spin: latest.current.spin,
                motionless,
                onReady: () => !controller.signal.aborted && setState("ready"),
                onGrab: () => setSpin(false),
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
      opened?.close();
      preview.current = null;
    };
  }, [spot, glider, motionless]);

  useEffect(() => preview.current?.setVehicles(vehicles), [vehicles]);
  useEffect(() => panel.current?.focus({ preventScroll: true }), []);

  const toggleSpin = () => {
    const next = !spin;
    setSpin(next);
    preview.current?.setSpin(next);
    try {
      localStorage.setItem(SPIN_KEY, next ? "on" : "off");
    } catch {
      // Sem armazenamento: a escolha só não fica lembrada.
    }
  };

  const followed = vehicles.find((vehicle) => vehicle.id === spot.vehicleId) ?? null;
  const { latitude, longitude } = followed ?? spot;
  const { title, coordinates } = followed ? describePlace(latitude, longitude, followed) : spot;
  const near = nearbyVehicles(vehicles, latitude, longitude).filter(({ vehicle }) => vehicle.id !== spot.vehicleId).length;

  return (
    <section
      ref={panel}
      className="map-preview"
      role="dialog"
      aria-label={`Preview de ${title}`}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onClose();
      }}
    >
      <header>
        <div>
          <strong>{title}</strong>
          <small>{coordinates}</small>
        </div>
        {!motionless && state !== "failed" ? (
          <button type="button" className="compact-button" aria-pressed={spin} onClick={toggleSpin}>
            {spin ? <Pause size={15} aria-hidden="true" /> : <RotateCw size={15} aria-hidden="true" />}
            <span>{spin ? "Parar giro" : "Girar"}</span>
          </button>
        ) : null}
        <a
          className="compact-button"
          href={streetViewUrl(latitude, longitude)}
          target="_blank"
          rel="noopener noreferrer"
          title="Abre o Google Street View em outra aba. Nem todo lugar tem foto."
        >
          <ExternalLink size={15} aria-hidden="true" />
          <span>Ver na rua</span>
        </a>
        <button type="button" className="icon-button" aria-label="Fechar preview" onClick={onClose}>
          <X size={17} aria-hidden="true" />
        </button>
      </header>
      <div className="map-preview__stage" data-state={state}>
        <div ref={stage} className="map-preview__scene" />
        {state === "loading" ? <GateLoader label="Montando a vista 3D" /> : null}
        {state === "failed" ? (
          <p className="map-preview__failed" role="alert">
            Não foi possível montar a vista 3D neste aparelho. Você ainda pode usar “Ver na rua”.
          </p>
        ) : null}
      </div>
      <footer>
        <span>
          {near ? `${near} ${near === 1 ? "veículo" : "veículos"} por perto` : "Nenhum outro veículo por perto"}
        </span>
        <span className="map-preview__hint">Arraste para mover. Com o botão direito, gire e incline.</span>
      </footer>
    </section>
  );
}
