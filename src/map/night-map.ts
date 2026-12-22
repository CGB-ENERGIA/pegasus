import type { LayerSpecification, Map } from "maplibre-gl";

/**
 * O mapa escuro com a noite do login: chão quase preto e ruas em vinho, mais acesas quanto maior a via.
 * As ruas ficam sempre bem abaixo do brilho das rotas e dos veículos, que são o assunto do mapa.
 */
const GROUND = "#0c090a";
const LABEL_HALO = "#0c090a";
const ROADS: ReadonlyArray<[RegExp, string]> = [
  [/_mot_/, "#8c2745"],
  [/_trunk_/, "#7d233e"],
  [/_pri_/, "#6b2138"],
  [/_sec_/, "#5a1e31"],
  [/_minor_/, "#451a28"],
  [/_(service|path)/, "#2e151d"]
];
/** Até este zoom o estilo só desenha o contorno das vias; o miolo entra a partir dele. */
const FILL_ZOOM = 10;

const LABELS: ReadonlyArray<[RegExp, string]> = [
  [/^place_(country|state|continent|capital|city|town)/, "#d3c8cb"],
  [/^place_/, "#a4989b"],
  [/^roadname_/, "#a58b93"],
  [/^water/, "#7f8fa0"],
  [/^poi_/, "#6e6165"]
];

type Paint = Record<string, unknown>;

/** Pintura noturna de uma camada do mapa de fundo; vazia quando a camada deve ficar como está. */
export function nightPaint({ id, type }: { id: string; type: string }): Paint {
  if (type === "background") return { "background-color": GROUND };
  if (type === "symbol") {
    const label = LABELS.find(([pattern]) => pattern.test(id));
    return label ? { "text-color": label[1], "text-halo-color": LABEL_HALO } : {};
  }
  if (type === "fill") {
    if (id === "water") return { "fill-color": "#17202a" };
    if (id === "building") return { "fill-color": "#171013" };
    if (id === "building-top") return { "fill-color": "#20151a", "fill-outline-color": GROUND };
    if (/^(landcover|landuse|park_)/.test(id)) return { "fill-color": "#130e10" };
    return {};
  }
  if (type !== "line") return {};
  if (id === "waterway") return { "line-color": "#1f2b38" };
  if (id.startsWith("boundary_")) return { "line-color": "#4a383e" };
  if (!/^(road|tunnel|bridge)_/.test(id)) return {};
  const road = ROADS.find(([pattern]) => pattern.test(`${id}_`))?.[1];
  if (!road) return {};
  if (!id.includes("_case")) return { "line-color": road };
  return { "line-color": ["interpolate", ["linear"], ["zoom"], FILL_ZOOM, road, FILL_ZOOM + 1, GROUND] };
}

export const NIGHT_GLOW_LAYER = "pegasus-night-glow";
const GLOWING = ["road_trunk_case_noramp", "road_mot_case_noramp"];

/** Pinta o mapa de fundo. Roda uma vez, depois que o estilo carrega; as camadas do Pegasus não são tocadas. */
export function applyNightMap(map: Map) {
  const { layers, sources } = map.getStyle();
  for (const layer of layers) {
    if ("source" in layer && sources[layer.source as string]?.type === "geojson") continue;
    for (const [property, value] of Object.entries(nightPaint(layer)))
      map.setPaintProperty(layer.id, property as never, value as never);
  }

  const avenues = layers.filter((layer) => GLOWING.includes(layer.id)) as Array<
    Extract<LayerSpecification, { type: "line" }>
  >;
  if (!avenues.length || map.getLayer(NIGHT_GLOW_LAYER)) return;
  const [first] = avenues;
  const filters = avenues.flatMap((layer) => (layer.filter ? [layer.filter] : []));
  map.addLayer(
    {
      id: NIGHT_GLOW_LAYER,
      type: "line",
      source: first.source,
      ...(first["source-layer"] ? { "source-layer": first["source-layer"] } : {}),
      ...(filters.length ? { filter: ["any", ...filters] as never } : {}),
      minzoom: 5,
      paint: {
        "line-color": "#b82054",
        "line-opacity": 0.3,
        "line-width": ["interpolate", ["linear"], ["zoom"], 5, 4, 10, 9, 16, 26],
        "line-blur": ["interpolate", ["linear"], ["zoom"], 5, 4, 10, 9, 16, 26]
      }
    },
    first.id
  );
}
