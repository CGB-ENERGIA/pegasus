import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Box, MapPin, PersonStanding } from "lucide-react";
import { streetViewUrl } from "../map/preview/nearby";
import "./map-context-menu.css";

export interface MapSpot {
  latitude: number;
  longitude: number;
  /** Onde abrir, em pixels dentro do mapa. */
  x: number;
  y: number;
  title: string;
  coordinates: string;
  /** Veículo sob o clique: o preview acompanha ele. */
  vehicleId: string | null;
}

interface Props {
  spot: MapSpot;
  onMark(spot: MapSpot): void;
  onPreview(spot: MapSpot): void;
  onClose(): void;
}

const MARGIN = 10;

/** Janela do botão direito: o que fazer com o ponto clicado. */
export function MapContextMenu({ spot, onMark, onPreview, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: spot.x, top: spot.y });

  // Abre no ponto, mas sempre inteira dentro do mapa.
  useLayoutEffect(() => {
    const menu = ref.current;
    const area = menu?.offsetParent;
    if (!menu || !area) return;
    const fits = (start: number, size: number, room: number) =>
      Math.max(MARGIN, start + size + MARGIN > room ? Math.min(start - size, room - size - MARGIN) : start);
    setPlace({ left: fits(spot.x, menu.offsetWidth, area.clientWidth), top: fits(spot.y, menu.offsetHeight, area.clientHeight) });
    menu.querySelector<HTMLElement>("[role=menuitem]")?.focus({ preventScroll: true });
  }, [spot]);

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      className="map-context"
      role="menu"
      aria-label={`Opções para ${spot.title}`}
      style={place}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        const items = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=menuitem]")];
        const step = event.key === "ArrowDown" ? 1 : -1;
        items[(items.indexOf(document.activeElement as HTMLElement) + step + items.length) % items.length].focus();
      }}
    >
      <header>
        <strong>{spot.title}</strong>
        <small>{spot.coordinates}</small>
      </header>
      <button type="button" role="menuitem" onClick={() => onPreview(spot)}>
        <Box size={18} aria-hidden="true" />
        <span>
          Ver em preview
          <small>{spot.vehicleId ? "Vista 3D acompanhando o veículo" : "Vista 3D deste lugar"}</small>
        </span>
      </button>
      <a role="menuitem" href={streetViewUrl(spot.latitude, spot.longitude)} target="_blank" rel="noopener noreferrer" onClick={onClose}>
        <PersonStanding size={18} aria-hidden="true" />
        <span>
          Ver na rua
          <small>Google Street View, se houver foto</small>
        </span>
      </a>
      <button type="button" role="menuitem" onClick={() => onMark(spot)}>
        <MapPin size={18} aria-hidden="true" />
        <span>
          Marcar ponto
          <small>Com dois pontos, mede a distância</small>
        </span>
      </button>
    </div>
  );
}
