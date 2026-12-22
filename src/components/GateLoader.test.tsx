import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { GateLoader } from "./GateLoader";

test("o carregamento mostra as oito facetas e diz em texto o que está carregando", () => {
  const html = renderToStaticMarkup(<GateLoader label="Carregando mapa" />);
  expect(html.match(/<polygon/g)).toHaveLength(8);
  expect(html).toContain('role="status"');
  expect(html).toContain("Carregando mapa");
});
