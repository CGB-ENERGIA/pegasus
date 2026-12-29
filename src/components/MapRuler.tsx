import { useEffect, useRef, useState } from "react";
import maplibregl, { type GeoJSONSource, type Map } from "maplibre-gl";
import { Clock, Ruler, Trash2, Undo2, X } from "lucide-react";
import { formatDistance, letterOf, measure, type DistanceUnit } from "../map/measure";
import { durationText, tripTime } from "../map/trip-time";
import "./map-ruler.css";

type Pin = { id: number; latitude: number; longitude: number };
/** Um ponto mandado pela janela do botão direito; cada objeto novo é um alfinete novo. */
export type RulerMark = Pick<Pin, "latitude" | "longitude">;

const UNIT_KEY = "pegasus.rulerUnit";
const SOURCE = "ruler";

function readUnit(): DistanceUnit {
  try {
    return localStorage.getItem(UNIT_KEY) === "m" ? "m" : "km";
  } catch {
    return "km";
  }
}

function ensureLayers(map: Map) {
  if (!map.getSource(SOURCE)) {
    map.addSource(SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  }
  if (!map.getLayer("ruler-casing")) {
    map.addLayer({
      id: "ruler-casing",
      type: "line",
      source: SOURCE,
      filter: ["==", ["geometry-type"], "LineString"],
      paint: { "line-color": "#121010", "line-width": 5, "line-opacity": 0.55 },
      layout: { "line-cap": "round", "line-join": "round" }
    });
  }
  if (!map.getLayer("ruler-line")) {
    map.addLayer({
      id: "ruler-line",
      type: "line",
      source: SOURCE,
      filter: ["==", ["geometry-type"], "LineString"],
      paint: { "line-color": "#ffffff", "line-width": 2.2, "line-dasharray": [2, 1.5] },
      layout: { "line-join": "round" }
    });
  }
  if (!map.getLayer("ruler-labels")) {
    map.addLayer({
      id: "ruler-labels",
      type: "symbol",
      source: SOURCE,
      filter: ["==", ["geometry-type"], "Point"],
      layout: {
        "text-field": ["get", "label"],
        "text-size": 12,
        "text-font": ["Open Sans Bold", "Open Sans Regular"],
        "text-allow-overlap": true
      },
      paint: { "text-color": "#ffffff", "text-halo-color": "#7c1428", "text-halo-width": 2.4 }
    });
  }
}

/**
 * Régua do mapa. "Marcar ponto", no botão direito, coloca um alfinete; a partir do segundo aparece a distância em linha
 * reta. Alfinete arrastado mede de novo, e botão direito em cima de um alfinete o remove.
 */
export function MapRuler({ map, layersEpoch, mark }: { map: Map; layersEpoch: number; mark: RulerMark | null }) {
  const [pins, setPins] = useState<Pin[]>([]);
  const [unit, setUnit] = useState<DistanceUnit>(readUnit);
  const markers = useRef(new globalThis.Map<number, maplibregl.Marker>());
  const nextId = useRef(1);

  const placed = useRef<RulerMark | null>(null);
  useEffect(() => {
    if (!mark || placed.current === mark) return;
    placed.current = mark;
    const pin = { id: nextId.current++, latitude: mark.latitude, longitude: mark.longitude };
    setPins((current) => [...current, pin]);
  }, [mark]);

  useEffect(() => {
    try {
      localStorage.setItem(UNIT_KEY, unit);
    } catch {
      // Sem armazenamento: a unidade só não fica lembrada.
    }
  }, [unit]);

  // Alfinetes: um marcador arrastável por ponto, com a letra da posição na lista.
  useEffect(() => {
    const alive = new Set(pins.map((pin) => pin.id));
    for (const [id, marker] of markers.current) {
      if (!alive.has(id)) {
        marker.remove();
        markers.current.delete(id);
      }
    }
    pins.forEach((pin, index) => {
      let marker = markers.current.get(pin.id);
      if (!marker) {
        const element = document.createElement("div");
        element.className = "ruler-pin";
        element.title = "Arraste para mover. Botão direito remove.";
        // O maplibre posiciona o elemento de fora com transform; o desenho girado fica por dentro.
        const head = document.createElement("div");
        head.className = "ruler-pin__head";
        head.appendChild(document.createElement("span"));
        element.appendChild(head);
        element.addEventListener("contextmenu", (event) => {
          event.preventDefault();
          event.stopPropagation();
          setPins((current) => current.filter((item) => item.id !== pin.id));
        });
        marker = new maplibregl.Marker({ element, anchor: "bottom", draggable: true });
        const created = marker;
        marker.on("drag", () => {
          const { lat, lng } = created.getLngLat();
          setPins((current) => current.map((item) => (item.id === pin.id ? { ...item, latitude: lat, longitude: lng } : item)));
        });
        marker.setLngLat([pin.longitude, pin.latitude]).addTo(map);
        markers.current.set(pin.id, marker);
      }
      marker.setLngLat([pin.longitude, pin.latitude]);
      marker.getElement().querySelector("span")!.textContent = letterOf(index);
    });
  }, [map, pins]);

  useEffect(() => {
    const current = markers.current;
    return () => {
      for (const marker of current.values()) marker.remove();
      current.clear();
    };
  }, [map]);

  // Linha tracejada com a distância no meio de cada trecho.
  useEffect(() => {
    if (!layersEpoch) return;
    ensureLayers(map);
    const { segments } = measure(pins);
    const source = map.getSource(SOURCE) as GeoJSONSource | undefined;
    source?.setData({
      type: "FeatureCollection",
      features: [
        ...(pins.length >= 2
          ? [{
              type: "Feature" as const,
              properties: {},
              geometry: { type: "LineString" as const, coordinates: pins.map((pin) => [pin.longitude, pin.latitude]) }
            }]
          : []),
        ...segments.map((segment, index) => ({
          type: "Feature" as const,
          properties: { label: formatDistance(segment.meters, unit) },
          geometry: {
            type: "Point" as const,
            coordinates: [(pins[index].longitude + pins[index + 1].longitude) / 2, (pins[index].latitude + pins[index + 1].latitude) / 2]
          }
        }))
      ]
    });
  }, [map, pins, unit, layersEpoch]);

  if (!pins.length) return null;
  const { segments, totalMeters } = measure(pins);
  const time = tripTime(segments.map((segment) => segment.meters));

  return (
    <section className="map-ruler" aria-label="Régua de distância">
      <header>
        <Ruler size={15} aria-hidden="true" />
        <strong>Distância</strong>
        <div className="map-ruler__units" role="group" aria-label="Unidade de medida">
          {(["m", "km"] as const).map((option) => (
            <button key={option} type="button" aria-pressed={unit === option} onClick={() => setUnit(option)}>
              {option}
            </button>
          ))}
        </div>
        <button type="button" className="map-ruler__close" aria-label="Fechar régua" onClick={() => setPins([])}>
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      {segments.length ? (
        <div aria-live="polite">
          <p className="map-ruler__total">{formatDistance(totalMeters, unit)}</p>
          {segments.length > 1 && (
            <ul>
              {segments.map((segment) => (
                <li key={segment.from}>
                  <span>{segment.from} → {segment.to}</span>
                  <b>{formatDistance(segment.meters, unit)}</b>
                  <em>{durationText(tripTime([segment.meters])!.typical)}</em>
                </li>
              ))}
            </ul>
          )}
          <small>Em linha reta{segments.length > 1 ? ", somando os trechos" : " de A até B"}.</small>
          {time ? (
            <>
              <p className="map-ruler__time">
                <Clock size={17} aria-hidden="true" />
                <span className="sr-only">Tempo estimado: </span>cerca de {durationText(time.typical)}
              </p>
              <small>
                De carro, sem paradas. Na nossa frota, vai de {durationText(time.low)} a {durationText(time.high)}.
              </small>
            </>
          ) : null}
        </div>
      ) : (
        <p className="map-ruler__hint">Marque outro ponto com o botão direito para medir.</p>
      )}
      <footer>
        <button type="button" onClick={() => setPins((current) => current.slice(0, -1))}>
          <Undo2 size={14} aria-hidden="true" /> Desfazer
        </button>
        <button type="button" onClick={() => setPins([])}>
          <Trash2 size={14} aria-hidden="true" /> Limpar
        </button>
      </footer>
    </section>
  );
}
