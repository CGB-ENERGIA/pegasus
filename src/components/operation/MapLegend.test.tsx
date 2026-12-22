import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MapLegend } from "./MapLegend";

const counts = { moving: 22, service: 0, stopped: 101, offline: 60, idle: 95 };

test("a legenda nomeia só as situações que estão no mapa, com a quantidade", () => {
  const html = renderToStaticMarkup(<MapLegend counts={counts} plan={false} />);
  expect(html).toContain("Em movimento <strong>22</strong>");
  expect(html).toContain("Não rodou <strong>95</strong>");
  expect(html).not.toContain("Em serviço");
  expect(html).not.toContain("Obra programada");
  expect(html).not.toContain("Sem sinal hoje");
  expect(renderToStaticMarkup(<MapLegend counts={counts} old={77} plan={false} />)).toContain("Sem sinal hoje <strong>77</strong>");
  expect(renderToStaticMarkup(<MapLegend counts={counts} plan />)).toContain("Obra programada");
});
