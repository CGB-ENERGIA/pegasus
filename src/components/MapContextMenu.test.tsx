import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MapContextMenu, type MapSpot } from "./MapContextMenu";

const spot: MapSpot = {
  latitude: -3.97045,
  longitude: -45.66618,
  x: 0,
  y: 0,
  title: "Ponto no mapa",
  coordinates: "-3,97045, -45,66618",
  vehicleId: null,
};
const nothing = () => undefined;
const html = renderToStaticMarkup(<MapContextMenu spot={spot} onMark={nothing} onPreview={nothing} onClose={nothing} />);

test("o menu do ponto abre a rua direto, em outra aba, sem passar pelo 3D", () => {
  const link = html.match(/<a [^>]*>/)?.[0] ?? "";
  expect(link).toContain("map_action=pano&amp;viewpoint=-3.970450,-45.666180");
  expect(link).toContain('target="_blank"');
  expect(link).toContain('rel="noopener noreferrer"');
  expect(link).toContain('role="menuitem"');
  expect(html).toContain("Ver na rua");
});

test("as outras opções continuam no menu", () => {
  expect(html).toContain("Ver em preview");
  expect(html).toContain("Marcar ponto");
  expect(html.match(/role="menuitem"/g)).toHaveLength(3);
});
