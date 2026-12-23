import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { PlannedWork, TeamPlan } from "../types";
import { PlanList, workLabel } from "./PlanList";

const work = (more: Partial<PlannedWork> = {}) =>
  ({ id: 1, order: 1, time: "07:00", status: "ANDAMENTO", kind: null, category: null, pep: null, note: null, city: "SANTA INES", latitude: -3.7, longitude: -45.4, points: [], ...more }) as PlannedWork;
const list = (item: PlannedWork, selectedId: number | null = null) =>
  renderToStaticMarkup(<PlanList team={{ prefix: "MA-BCB-O001M", vehicleId: "a", vehicleName: null, works: [item] } as TeamPlan} stale={false} selectedId={selectedId} onSelect={() => undefined} selectedDistanceKm={selectedId ? 274 : null} />);

test("a obra é um botão que mostra o local no mapa", () => {
  expect(list(work())).toContain('title="Mostrar este local no mapa"');
});

test("obra com localização suspeita também abre no mapa, e continua avisando", () => {
  const html = list(work({ suspect: true }), 1);
  expect(html).toContain("plan-pick");
  expect(html).toContain('aria-pressed="true"');
  expect(html).toContain("Localização suspeita");
  expect(html).toContain("274 km do trajeto do veículo");
});

test("sem coordenada não há o que mostrar", () => {
  const html = list(work({ latitude: null, longitude: null }));
  expect(html).not.toContain("plan-pick");
  expect(html).toContain("sem localização");
});

test("no mapa, a obra suspeita avisa que o local é suspeito", () => {
  expect(workLabel(work())).toBe("SANTA INES");
  expect(workLabel(work({ suspect: true }))).toBe("SANTA INES (local suspeito)");
  expect(workLabel(work({ city: null }))).toBe("Obra");
});
