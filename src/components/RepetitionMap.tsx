import { useEffect, useRef, useState } from "react";
import maplibregl, { LngLatBounds, type ExpressionSpecification, type GeoJSONSource, type Map as MapLibre } from "maplibre-gl";
import { BASEMAPS } from "../map/basemaps";
import { BASES } from "../map/bases";
import type { Flow } from "../map/repetition-page";
import { paintStreets } from "../map/street-map";
import type { Theme } from "../theme/theme";

const COLORS: Record<Theme, { line: string; text: string; halo: string }> = {
  dark: { line: "#e0627f", text: "#f5f4f4", halo: "#121010" },
  light: { line: "#a0183c", text: "#1d1819", halo: "#ffffff" }
};
const empty = { type: "FeatureCollection" as const, features: [] };

interface Props {
  flows: Flow[];
  /** Equipe em destaque; null mostra todas por igual. */
  activeId: string | null;
  /** Equipe escolhida: o mapa vai até ela. */
  chosenId: string | null;
  theme: Theme;
  onChoose(id: string): void;
}

/** A base e o local para onde cada equipe voltou. */
export default function RepetitionMap({ flows, activeId, chosenId, theme, onChoose }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const [ready, setReady] = useState(false);
  const latest = useRef({ onChoose, theme });
  latest.current = { onChoose, theme };

  useEffect(() => {
    if (!container.current) return;
    const created = new maplibregl.Map({
      container: container.current,
      style: BASEMAPS.dark.style,
      center: [-44.9, -4.5],
      zoom: 5.6,
      attributionControl: { compact: true },
      dragRotate: false,
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2)
    });
    map.current = created;
    created.touchZoomRotate.disableRotation();
    created.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    created.once("style.load", () => paintStreets(created, latest.current.theme));
    created.once("load", () => {
      const credits = container.current?.querySelector(".maplibregl-ctrl-attrib");
      credits?.classList.remove("maplibregl-compact-show");
      credits?.removeAttribute("open");
      created.addSource("flows", { type: "geojson", data: empty });
      created.addSource("ends", { type: "geojson", data: empty });
      created.addSource("bases", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: BASES.map((base) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [base.longitude, base.latitude] } }))
        }
      });
      // Já na cor do tema: sem isso as camadas nascem pretas e clareiam à vista.
      const colors = COLORS[latest.current.theme];
      created.addLayer({ id: "flow-hit", type: "line", source: "flows", paint: { "line-color": "#000", "line-opacity": 0.001, "line-width": 14 } });
      created.addLayer({
        id: "flows",
        type: "line",
        source: "flows",
        layout: { "line-cap": "round" },
        paint: { "line-color": colors.line, "line-opacity": 0.72, "line-width": ["interpolate", ["linear"], ["get", "days"], 2, 1.8, 7, 6.5] }
      });
      created.addLayer({ id: "areas", type: "circle", source: "ends", paint: { "circle-color": colors.line, "circle-stroke-color": colors.halo, "circle-radius": ["interpolate", ["linear"], ["get", "days"], 2, 3.5, 7, 8], "circle-stroke-width": 1.5 } });
      created.addLayer({ id: "bases", type: "circle", source: "bases", paint: { "circle-color": colors.halo, "circle-stroke-color": colors.line, "circle-radius": 5.5, "circle-stroke-width": 2 } });
      created.addLayer({
        id: "names",
        type: "symbol",
        source: "ends",
        layout: { "text-field": ["get", "name"], "text-size": 12, "text-font": ["Open Sans Bold", "Open Sans Regular"], "text-anchor": "top", "text-offset": [0, 0.7], "text-max-width": 11, "text-padding": 6 },
        paint: { "text-color": colors.text, "text-halo-color": colors.halo, "text-halo-width": 2 }
      });
      const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10, className: "vehicle-hover-popup", maxWidth: "260px" });
      created.on("mousemove", "flow-hit", (event) => {
        const { title, detail } = event.features?.[0]?.properties ?? {};
        created.getCanvas().style.cursor = "pointer";
        const card = document.createElement("div");
        card.className = "vehicle-hover-card";
        const name = document.createElement("strong");
        name.textContent = String(title ?? "");
        const line = document.createElement("span");
        line.textContent = String(detail ?? "");
        card.append(name, line);
        popup.setLngLat(event.lngLat).setDOMContent(card).addTo(created);
      });
      created.on("mouseleave", "flow-hit", () => {
        created.getCanvas().style.cursor = "";
        popup.remove();
      });
      created.on("click", "flow-hit", (event) => {
        const id = event.features?.[0]?.properties?.id;
        if (typeof id === "string") latest.current.onChoose(id);
      });
      setReady(true);
    });
    const observer = new ResizeObserver(() => created.resize());
    observer.observe(container.current);
    return () => {
      observer.disconnect();
      created.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const current = map.current;
    if (!current || !ready) return;
    const colors = COLORS[theme];
    paintStreets(current, theme);
    const strength: ExpressionSpecification = ["match", ["get", "id"], activeId ?? "", 1, activeId ? 0.12 : 0.72];
    current.setPaintProperty("flows", "line-color", colors.line);
    current.setPaintProperty("flows", "line-opacity", strength);
    current.setPaintProperty("areas", "circle-color", colors.line);
    current.setPaintProperty("areas", "circle-opacity", strength);
    current.setPaintProperty("areas", "circle-stroke-color", colors.halo);
    current.setPaintProperty("areas", "circle-stroke-opacity", strength);
    current.setPaintProperty("bases", "circle-color", colors.halo);
    current.setPaintProperty("bases", "circle-stroke-color", colors.line);
    current.setPaintProperty("names", "text-color", colors.text);
    current.setPaintProperty("names", "text-halo-color", colors.halo);
  }, [activeId, ready, theme]);

  useEffect(() => {
    const current = map.current;
    if (!current || !ready) return;
    (current.getSource("flows") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: flows.map(({ line, ...flow }) => ({
        type: "Feature",
        properties: { ...flow, title: `${flow.from} → ${flow.to}`, detail: `No local em ${flow.days} dias · ${Math.round(flow.km)} km` },
        geometry: { type: "LineString", coordinates: line }
      }))
    });
    (current.getSource("ends") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: flows.map((flow) => ({
        type: "Feature",
        properties: { id: flow.id, days: flow.days, name: flow.id === chosenId ? flow.to : "" },
        geometry: { type: "Point", coordinates: flow.line[flow.line.length - 1] }
      }))
    });
  }, [chosenId, flows, ready]);

  // Enquadra a equipe escolhida ou, sem escolha, tudo o que está na lista.
  useEffect(() => {
    const current = map.current;
    if (!current || !ready) return;
    const own = flows.filter((flow) => flow.id === chosenId);
    const points = (own.length ? own : flows).flatMap((flow) => flow.line);
    if (!points.length) return;
    const bounds = points.reduce((result, point) => result.extend(point), new LngLatBounds(points[0], points[0]));
    current.fitBounds(bounds, { padding: 46, maxZoom: 11, duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 650 });
  }, [chosenId, flows, ready]);

  return <div ref={container} className="repetition-map__canvas" aria-label="Mapa das bases e dos locais repetidos" />;
}
