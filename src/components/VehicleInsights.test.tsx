import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { insightOfDay } from "../map/day-insights";
import { overtimeNote } from "./DayInsightsModal";
import { realWorkday, VehicleInsights } from "./VehicleInsights";

const day = "2026-12-21";
const H = (hour: number, minute = 0) => Date.parse(`${day}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00-03:00`);
const workday = (minutes: number, end: number | null) => ({ start: H(8), end, minutes, lunchMinutes: 0 }) as never;
const insight = (minutes: number, end: number | null = H(18)) => insightOfDay({ day, stops: [], workday: workday(minutes, end), distanceKm: 140.3 });

test("o cartão do veículo tem o (i) do resumo, que abre uma janela", () => {
  const html = renderToStaticMarkup(<VehicleInsights plate="RZR5J07" prefix="MA-BCB-O005M" name="" day={day} km={140.3} stops={[]} route={[]} workday={null} loading={false} />);
  expect(html).toContain('aria-label="Resumo da operação"');
  expect(html).toContain('aria-haspopup="dialog"');
  expect(html).not.toContain("insights-modal");
});

test("a frase da hora extra fala de um dia só quando é um dia só", () => {
  expect(overtimeNote([insight(9 * 60)])).toBe("acima da carga de trabalho do dia, pelo GPS");
  expect(overtimeNote([insight(8 * 60)])).toBe("a jornada não passou da carga de trabalho, pelo GPS");
  expect(overtimeNote([insight(11 * 60, null)])).toBe("a jornada ainda está em andamento");
  expect(overtimeNote([insight(9 * 60), insight(8 * 60)])).toBe("em 1 dia acima da carga de trabalho, pelo GPS");
  expect(overtimeNote([insight(8 * 60), insight(8 * 60)])).toBe("nenhum dia passou da carga de trabalho, pelo GPS");
});

test("jornada encerrada sem nenhum minuto é só um sinal solto, não uma jornada", () => {
  expect(realWorkday(workday(0, H(8)))).toBeNull();
  expect(realWorkday(null)).toBeNull();
  expect(realWorkday(workday(1, H(9)))).not.toBeNull();
  // Acabou de começar: ainda em andamento.
  expect(realWorkday(workday(0, null))).not.toBeNull();
});
