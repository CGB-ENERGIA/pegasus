import type { Map } from "maplibre-gl";

export type BasemapId = "dark" | "satellite";

export const BASEMAPS: Record<BasemapId, { label: string; style: string }> = {
  dark: {
    label: "Mapa",
    style: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json"
  },
  satellite: {
    label: "Satélite",
    // Mantido só como referência; a troca real não usa setStyle.
    style: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json"
  }
};

const SATELLITE_SOURCE = "pegasus-satellite";
const SATELLITE_LABELS_SOURCE = "pegasus-satellite-labels";
const SATELLITE_LAYER = "pegasus-satellite";
const SATELLITE_LABELS_LAYER = "pegasus-satellite-labels";

/**
 * Tudo que o Pegasus desenha (veículos, rotas, paradas, bases, programação…) vem de fontes GeoJSON;
 * o mapa de fundo é vetorial. Decidir pela fonte evita uma lista de camadas que fica desatualizada.
 */
function isOperational(map: Map, layer: { id: string; source?: unknown }) {
  if (typeof layer.source !== "string") return false;
  return map.getStyle().sources?.[layer.source]?.type === "geojson";
}

function ensureSatelliteLayers(map: Map) {
  if (!map.getSource(SATELLITE_SOURCE)) {
    map.addSource(SATELLITE_SOURCE, {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
      ],
      tileSize: 256,
      maxzoom: 18,
      attribution:
        "Powered by Esri | Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community"
    });
  }

  if (!map.getSource(SATELLITE_LABELS_SOURCE)) {
    map.addSource(SATELLITE_LABELS_SOURCE, {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
      ],
      tileSize: 256,
      maxzoom: 18,
      attribution: "Esri"
    });
  }

  // Inserir abaixo da primeira camada operacional (ou no topo do basemap).
  const beforeId =
    map.getStyle().layers?.find((layer) => isOperational(map, layer as { id: string; source?: unknown }))?.id ?? undefined;

  if (!map.getLayer(SATELLITE_LAYER)) {
    map.addLayer(
      {
        id: SATELLITE_LAYER,
        type: "raster",
        source: SATELLITE_SOURCE,
        layout: { visibility: "none" }
      },
      beforeId
    );
  }

  if (!map.getLayer(SATELLITE_LABELS_LAYER)) {
    map.addLayer(
      {
        id: SATELLITE_LABELS_LAYER,
        type: "raster",
        source: SATELLITE_LABELS_SOURCE,
        layout: { visibility: "none" },
        paint: { "raster-opacity": 0.9 }
      },
      beforeId
    );
  }
}

/** Alterna satélite sem setStyle — preserva veículos, rotas e postos. */
export function applyBasemap(map: Map, basemap: BasemapId) {
  ensureSatelliteLayers(map);
  const showSatellite = basemap === "satellite";

  for (const layer of map.getStyle().layers ?? []) {
    if (layer.id === SATELLITE_LAYER || layer.id === SATELLITE_LABELS_LAYER) continue;
    if (isOperational(map, layer as { id: string; source?: unknown })) continue;
    try {
      map.setLayoutProperty(layer.id, "visibility", showSatellite ? "none" : "visible");
    } catch {
      // Algumas camadas do estilo Carto podem não aceitar layout visibility.
    }
  }

  map.setLayoutProperty(SATELLITE_LAYER, "visibility", showSatellite ? "visible" : "none");
  map.setLayoutProperty(
    SATELLITE_LABELS_LAYER,
    "visibility",
    showSatellite ? "visible" : "none"
  );
}
