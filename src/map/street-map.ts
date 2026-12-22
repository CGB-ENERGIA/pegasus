import type { LayerSpecification, Map } from "maplibre-gl";
import type { Theme } from "../theme/theme";

/**
 * As cores do mapa de ruas. O desenho é um só (vetorial); muda a hora do dia:
 * - noite: a do login, chão quase preto e ruas em vinho, mais acesas quanto maior a via;
 * - dia: chão de papel quente e ruas em rosa queimado, mais escuras quanto maior a via.
 * Nos dois, rotas e veículos são sempre o que mais chama atenção.
 */
interface StreetPalette {
  ground: string;
  land: string;
  water: string;
  river: string;
  border: string;
  building: string;
  roof: string;
  /** Autoestrada, tronco, primária, secundária, rua, caminho. */
  roads: readonly [string, string, string, string, string, string];
  /** As mesmas vias bem de perto, quando ficam largas na tela, e o contorno delas. */
  near: readonly [string, string, string, string, string, string];
  nearEdge: string;
  /** Cidade, bairro ou povoado, rua, água, ponto de interesse. */
  labels: readonly [string, string, string, string, string];
  halo: string;
  glow: number;
}

const PALETTES: Record<Theme, StreetPalette> = {
  dark: {
    ground: "#0c090a",
    land: "#130e10",
    water: "#17202a",
    river: "#1f2b38",
    border: "#4a383e",
    building: "#171013",
    roof: "#20151a",
    roads: ["#8c2745", "#7d233e", "#6b2138", "#5a1e31", "#451a28", "#2e151d"],
    near: ["#8c2745", "#7d233e", "#6b2138", "#5a1e31", "#451a28", "#2e151d"],
    nearEdge: "#0c090a",
    labels: ["#d3c8cb", "#a4989b", "#a58b93", "#7f8fa0", "#6e6165"],
    halo: "#0c090a",
    glow: 0.3
  },
  light: {
    ground: "#f3eeed",
    land: "#ebe5e3",
    water: "#c6d6df",
    river: "#b0c6d2",
    border: "#c4b3b8",
    building: "#e8e0df",
    roof: "#e0d6d5",
    roads: ["#b8627a", "#c27288", "#cf8fa0", "#d6a5b1", "#dabbc2", "#dccbce"],
    near: ["#dc9aab", "#e2aab8", "#edcbd3", "#ffffff", "#ffffff", "#fbf8f7"],
    nearEdge: "#dccfd1",
    labels: ["#3d3034", "#6d5e63", "#85636d", "#55768a", "#94858a"],
    halo: "#f8f4f3",
    glow: 0.12
  }
};

const ROADS = [/_mot_/, /_trunk_/, /_pri_/, /_sec_/, /_minor_/, /_(service|path)/];
const LABELS = [/^place_(country|state|continent|capital|city|town)/, /^place_/, /^roadname_/, /^water/, /^poi_/];
/** Até este zoom o estilo só desenha o contorno das vias; o miolo entra a partir dele. */
const FILL_ZOOM = 10;
const NEAR_ZOOM = 14;

type Paint = Record<string, unknown>;

/** Pintura de uma camada do mapa de fundo; vazia quando a camada deve ficar como está. */
export function streetPaint({ id, type }: { id: string; type: string }, tone: Theme): Paint {
  const palette = PALETTES[tone];
  if (type === "background") return { "background-color": palette.ground };
  if (type === "symbol") {
    const label = LABELS.findIndex((pattern) => pattern.test(id));
    return label < 0 ? {} : { "text-color": palette.labels[label], "text-halo-color": palette.halo };
  }
  if (type === "fill") {
    if (id === "water") return { "fill-color": palette.water };
    if (id === "building") return { "fill-color": palette.building };
    if (id === "building-top") return { "fill-color": palette.roof, "fill-outline-color": palette.ground };
    if (/^(landcover|landuse|park_)/.test(id)) return { "fill-color": palette.land };
    return {};
  }
  if (type !== "line") return {};
  if (id === "waterway") return { "line-color": palette.river };
  if (id.startsWith("boundary_")) return { "line-color": palette.border };
  if (!/^(road|tunnel|bridge)_/.test(id)) return {};
  const kind = ROADS.findIndex((pattern) => pattern.test(`${id}_`));
  if (kind < 0) return {};
  const road = palette.roads[kind];
  const near = palette.near[kind];
  if (!id.includes("_case"))
    return { "line-color": near === road ? road : ["interpolate", ["linear"], ["zoom"], 12, road, NEAR_ZOOM, near] };
  return { "line-color": ["interpolate", ["linear"], ["zoom"], FILL_ZOOM, road, FILL_ZOOM + 1, palette.nearEdge] };
}

export const AVENUE_GLOW_LAYER = "pegasus-avenue-glow";
const GLOWING = ["road_trunk_case_noramp", "road_mot_case_noramp"];

/** Pinta o mapa de ruas para o dia ou para a noite. As camadas do Pegasus não são tocadas. */
export function paintStreets(map: Map, tone: Theme) {
  const { layers, sources } = map.getStyle();
  for (const layer of layers) {
    if ("source" in layer && sources[layer.source as string]?.type === "geojson") continue;
    for (const [property, value] of Object.entries(streetPaint(layer, tone)))
      map.setPaintProperty(layer.id, property as never, value as never);
  }

  const avenues = layers.filter((layer) => GLOWING.includes(layer.id)) as Array<
    Extract<LayerSpecification, { type: "line" }>
  >;
  if (!avenues.length) return;
  if (!map.getLayer(AVENUE_GLOW_LAYER)) {
    const [first] = avenues;
    const filters = avenues.flatMap((layer) => (layer.filter ? [layer.filter] : []));
    map.addLayer(
      {
        id: AVENUE_GLOW_LAYER,
        type: "line",
        source: first.source,
        ...(first["source-layer"] ? { "source-layer": first["source-layer"] } : {}),
        ...(filters.length ? { filter: ["any", ...filters] as never } : {}),
        minzoom: 5,
        paint: {
          "line-color": "#b82054",
          "line-width": ["interpolate", ["linear"], ["zoom"], 5, 4, 10, 9, 16, 26],
          "line-blur": ["interpolate", ["linear"], ["zoom"], 5, 4, 10, 9, 16, 26]
        }
      },
      first.id
    );
  }
  map.setPaintProperty(AVENUE_GLOW_LAYER, "line-opacity", PALETTES[tone].glow);
}
