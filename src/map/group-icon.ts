import type { Map } from "maplibre-gl";
import type { Theme } from "../theme/theme";
import { FLEET_STATES, STATE_COLORS, facetShares, type FleetGroup, type FleetState } from "./vehicle-groups";

/** O losango da marca como contagem: aro de oito facetas com a situação do grupo e o total no meio. */

const PREFIX = "grupo:";
const WIDTHS = [38, 44, 52] as const;
const TALL = 1.24;
const RATIO = 2;

const sizeFor = (count: number) => (count < 10 ? 0 : count < 100 ? 1 : 2);

/** De dia o miolo é papel; de noite e no satélite, asfalto. */
const TONES: Record<Theme, { core: string; seam: string }> = {
  dark: { core: "#161113", seam: "#0c090a" },
  light: { core: "#ffffff", seam: "#3d3034" }
};
export const GROUP_INK: Record<Theme, string> = { dark: "#ffffff", light: "#1d1819" };

/** O nome da imagem traz o desenho inteiro, para ser criada só quando aparece no mapa. */
export const groupIcon = (group: Pick<FleetGroup, "counts" | "members">, tone: Theme) =>
  `${PREFIX}${tone}:${sizeFor(group.members.length)}:${facetShares(group.counts).map((state) => FLEET_STATES.indexOf(state)).join("")}`;

const OUTLINE = [[0, -1], [1, -0.4], [1, 0.4], [0, 1], [-1, 0.4], [-1, -0.4]] as const;

function draw(tone: Theme, size: number, facets: FleetState[]) {
  const { core, seam } = TONES[tone];
  const width = WIDTHS[size] * RATIO;
  const height = Math.round(width * TALL);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const outline = (scale: number) => {
    context.beginPath();
    for (const [x, y] of OUTLINE) context.lineTo(width / 2 + x * scale * (width / 2), height / 2 + y * scale * (height / 2));
    context.closePath();
  };

  outline(1);
  context.fillStyle = seam;
  context.fill();
  context.save();
  outline(0.92);
  context.clip();
  const reach = height;
  facets.forEach((state, index) => {
    const from = -Math.PI / 2 + (index * Math.PI) / 4;
    context.beginPath();
    context.moveTo(width / 2, height / 2);
    context.arc(width / 2, height / 2, reach, from, from + Math.PI / 4);
    context.closePath();
    context.fillStyle = STATE_COLORS[state];
    context.fill();
    // Alterna um tom, como no corte das facetas do logo.
    if (index % 2) {
      context.fillStyle = "rgb(12 9 10 / 0.16)";
      context.fill();
    }
    context.strokeStyle = seam;
    context.lineWidth = 1.2 * RATIO;
    context.stroke();
  });
  context.restore();
  outline(0.68);
  context.fillStyle = core;
  context.fill();
  return context.getImageData(0, 0, width, height);
}

/** Cria sob demanda os losangos que o mapa pede. */
export function serveGroupIcons(map: Map) {
  map.on("styleimagemissing", ({ id }) => {
    if (!id.startsWith(PREFIX) || map.hasImage(id)) return;
    const [tone, size, facets] = id.slice(PREFIX.length).split(":");
    const image = draw(tone as Theme, Number(size), [...facets].map((index) => FLEET_STATES[Number(index)]));
    if (image) map.addImage(id, image, { pixelRatio: RATIO });
  });
}
