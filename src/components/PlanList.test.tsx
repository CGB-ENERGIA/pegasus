import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { PlannedWork, TeamPlan } from "../types";
import { PlanList, workLabel } from "./PlanList";

const work = (more: Partial<PlannedWork> = {}) =>
  ({ id: 1, order: 1, time: "07:00", status: "ANDAMENTO", kind: null, category: null, pep: null, note: null, city: "SANTA INES", latitude: -3.7, longitude: -45.4, points: [], ...more }) as PlannedWork;
const list = (item: PlannedWork, selectedId: number | null = null, km = 274) =>
  renderToStaticMarkup(<PlanList team={{ prefix: "MA-BCB-O001M", vehicleId: "a", vehicleName: null, works: [item] } as TeamPlan} stale={false} selectedId={selectedId} onSelect={() => undefined} selectedDistanceKm={selectedId ? km : null} />);

test("a obra é um botão que mostra o local no mapa", () => {
  expect(list(work())).toContain('title="Ver informações e mostrar no mapa"');
});

test("obra com localização suspeita também abre no mapa, e continua avisando", () => {
  const html = list(work({ suspect: true }), 1);
  expect(html).toContain("plan-pick");
  expect(html).toContain('aria-pressed="true"');
  expect(html).toContain("Localização suspeita");
  expect(html).toContain("274 km do trajeto do veículo");
});

test("sem coordenada, a obra abre as informações, sem prometer o mapa", () => {
  const nowhere = work({ latitude: null, longitude: null, si: "221956" });
  const html = list(nowhere);
  expect(html).toContain("sem localização");
  expect(html).not.toContain("no mapa");
  expect(html).not.toContain("221956");
  expect(list(nowhere, 1)).toContain("221956");
  expect(list(nowhere, 1)).not.toContain("google.com/maps");
});

test("PEP e nota ficam à vista; o resto abre no clique", () => {
  const item = work({ pep: "MA-2601112UNR3.L.0012", note: "430135101", period: "INTEGRAL", time: null });
  expect(list(item)).toContain("430135101");
  expect(list(item)).toContain("MA-2601112UNR3.L.0012");
  expect(list(item)).not.toContain("Dia inteiro");
  expect(list(item, 1)).toContain("Dia inteiro");
  expect(list(item, 1)).toContain("https://www.google.com/maps/search/?api=1&amp;query=-3.7,-45.4");
});

test("folga não conta como obra", () => {
  const html = list(work({ note: "FOLGA (DSR)", pep: "FOLGA (DSR)", city: null, latitude: null, longitude: null }));
  expect(html).toContain("Folga (DSR)");
  expect(html).not.toContain("1 obra");
  expect(html).not.toContain("Obra programada");
});

test("no mapa, a obra suspeita avisa que o local é suspeito", () => {
  expect(workLabel(work())).toBe("SANTA INES");
  expect(workLabel(work({ suspect: true }))).toBe("SANTA INES (local suspeito)");
  expect(workLabel(work({ city: null }))).toBe("Obra");
});

test("obra em cima do trajeto não fala em 0 km", () => {
  expect(list(work(), 1, 0.02)).toContain("No trajeto do veículo");
  expect(list(work(), 1, 0.02)).not.toContain("0 km");
});

test("EME sem local mostra que o ponto é estimado e de onde ele veio", () => {
  const eme = work({ category: "eme", pep: "EME", time: null, estimated: { minutes: 135, cityKm: 3 } });
  expect(list(eme)).toContain("sem horário · local estimado");
  expect(list(eme, 1)).toContain("Onde o carro mais ficou parado");
  expect(list(eme, 1)).toContain("2h15");
  expect(list(eme, 1)).not.toContain("trajeto do veículo");
  expect(list(eme, 1)).not.toContain("km de SANTA INES");
  // Longe da cidade da obra, avisa: pode não ser ali.
  expect(list(work({ estimated: { minutes: 135, cityKm: 48.2 } }), 1)).toContain("a 48 km de SANTA INES");
  expect(workLabel(eme)).toBe("SANTA INES (local estimado)");
});
