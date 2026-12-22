import type { Map } from "maplibre-gl";
import type { Theme } from "../theme/theme";
import type { MapSurface } from "./basemaps";
import { vehicleIcon } from "./vehicle-icon";

/**
 * Cores do mapa que dependem do tema. Os rótulos do Pegasus (bases, postos, hotéis, programação…) foram desenhados
 * com texto claro e halo escuro para o mapa escuro; no claro viram texto escuro (do mesmo matiz) com halo branco.
 */
const DARK_HALO = "#121010";
const LIGHT_HALO = "#ffffff";
const LIGHT_TEXT: Record<string, string> = {
  "#f4efef": "#1d1819",
  "#f5f4f4": "#1d1819",
  "#f4a4b8": "#a0183c",
  "#e8f3ea": "#1f5a35",
  "#f3ead8": "#5b3f12"
};
const DEFAULT_LIGHT_TEXT = "#1d1819";

/**
 * Qual conjunto de cores usar para o que o Pegasus desenha sobre o mapa. Depende do fundo que está no mapa, não do tema
 * da página: o claro só vale sobre o mapa claro; o satélite é escuro nos dois temas.
 */
export const paintThemeFor = (surface: MapSurface): Theme => (surface === "light" ? "light" : "dark");

/** Cores originais (escuro) de cada camada, guardadas na primeira vez para poder voltar. */
const originals = new WeakMap<Map, Record<string, { text: string; halo: string }>>();

export function applyMapTheme(map: Map, theme: Theme): void {
  const store = originals.get(map) ?? {};
  originals.set(map, store);
  const light = theme === "light";
  const sources = map.getStyle().sources ?? {};

  for (const layer of map.getStyle().layers ?? []) {
    if (layer.type !== "symbol" || typeof (layer as { source?: unknown }).source !== "string") continue;
    if (sources[(layer as { source: string }).source]?.type !== "geojson") continue;
    const paint = (layer as { paint?: Record<string, unknown> }).paint ?? {};
    const saved = store[layer.id];
    const halo = saved?.halo ?? paint["text-halo-color"];
    const text = saved?.text ?? paint["text-color"];
    // Só rótulo com halo escuro: número dentro de bolinha escura (sem halo) continua branco.
    if (halo !== DARK_HALO || typeof text !== "string") continue;
    store[layer.id] = { text, halo };
    map.setPaintProperty(layer.id, "text-color", light ? (LIGHT_TEXT[text.toLowerCase()] ?? DEFAULT_LIGHT_TEXT) : text);
    map.setPaintProperty(layer.id, "text-halo-color", light ? LIGHT_HALO : halo);
  }

  for (const id of ["vehicle-points", "playback-point"]) if (map.getLayer(id)) map.setLayoutProperty(id, "icon-image", vehicleIcon(theme));

  // Disco atrás do veículo escolhido: escuro no mapa escuro, branco no claro.
  if (map.getLayer("vehicle-halo")) map.setPaintProperty("vehicle-halo", "circle-color", light ? LIGHT_HALO : DARK_HALO);
}
