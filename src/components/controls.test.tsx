import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { NO_FILTERS } from "../map/team-filter";
import { LayerToggle, Segmented, Switch } from "./controls";
import { FilterBar } from "./operation/FilterBar";

test("a camada diz se está ligada para quem não vê a cor", () => {
  const html = renderToStaticMarkup(<LayerToggle icon={null} label="Postos" on onToggle={() => undefined} />);
  expect(html).toContain('aria-pressed="true"');
  expect(html).toContain("Postos");
});

test("as opções lado a lado dizem qual está escolhida", () => {
  const html = renderToStaticMarkup(
    <Segmented label="Fundo do mapa" value="satellite" onChange={() => undefined} options={[{ value: "dark", label: "Mapa" }, { value: "satellite", label: "Satélite" }]} />
  );
  expect(html).toMatch(/aria-label="Fundo do mapa"/);
  expect(html).toMatch(/aria-pressed="false"[^>]*>(?:(?!<\/button>).)*Mapa/);
  expect(html).toMatch(/aria-pressed="true"[^>]*>(?:(?!<\/button>).)*Satélite/);
});

test("o interruptor é um switch de verdade", () => {
  const html = renderToStaticMarkup(<Switch icon={null} label="Hotéis" on={false} onToggle={() => undefined} />);
  expect(html).toContain('role="switch"');
  expect(html).toContain('aria-checked="false"');
});

const options = { gerencias: ["GERE"], coordenadores: [], supervisores: ["ANA"], tipos: ["MUNCK"] };
const bar = (filters: Partial<typeof NO_FILTERS>) =>
  renderToStaticMarkup(
    <FilterBar filters={{ ...NO_FILTERS, ...filters }} options={options} onChange={() => undefined} onClear={() => undefined} registryReady shown={35} total={284} />
  );

test("o filtro escolhido se limpa nele mesmo, sem repetir o valor numa segunda linha", () => {
  const html = bar({ tipoVeiculo: "MUNCK" });
  expect(html).toContain('aria-label="Limpar Tipo de veículo: MUNCK"');
  expect(html.match(/>MUNCK</g)).toHaveLength(1); // só a opção do seletor
  expect(html).not.toContain("Limpar filtros");
});

test("com mais de um filtro, um botão limpa todos; sem filtro, não há o que limpar", () => {
  expect(bar({ tipoVeiculo: "MUNCK", supervisor: "ANA" })).toContain("Limpar filtros");
  expect(bar({})).not.toContain("Limpar");
});
