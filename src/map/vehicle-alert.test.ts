import { describe, expect, test } from "bun:test";
import { ALERT_BLINK_LEVELS, ALERT_BLINK_MS, alertOpacityExpression, blinkLevel, hasLostSignal } from "./vehicle-alert";

describe("alerta de sem comunicação", () => {
  test("a opacidade acompanha o nível do piscar e esmaece junto com o veículo fora do destaque", () => {
    expect(alertOpacityExpression(1)).toEqual(["case", ["==", ["get", "dim"], 1], 0.28, 1]);
    expect(alertOpacityExpression(0.1)).toEqual(["case", ["==", ["get", "dim"], 1], 0.028, 0.1]);
  });

  test("o piscar alterna entre aceso e quase apagado, começando aceso", () => {
    expect(blinkLevel(0)).toBe(ALERT_BLINK_LEVELS.on);
    expect(blinkLevel(1)).toBe(ALERT_BLINK_LEVELS.off);
    expect(blinkLevel(2)).toBe(ALERT_BLINK_LEVELS.on);
    expect(ALERT_BLINK_LEVELS.off).toBeGreaterThan(0);
    expect(ALERT_BLINK_LEVELS.off).toBeLessThan(ALERT_BLINK_LEVELS.on);
  });

  test("o intervalo é de meio segundo a um segundo (visível sem irritar)", () => {
    expect(ALERT_BLINK_MS).toBeGreaterThanOrEqual(500);
    expect(ALERT_BLINK_MS).toBeLessThanOrEqual(1000);
  });

  test("só alerta o veículo sem comunicação que rodou hoje (não o que está parado no pátio)", () => {
    const rodou = { distanceTodayKm: 40.4, movingMinutes: 0, route: [] };
    const naoRodou = { distanceTodayKm: 0, movingMinutes: 0, route: [] };
    expect(hasLostSignal({ status: "offline", ...rodou })).toBe(true);
    expect(hasLostSignal({ status: "offline", ...naoRodou })).toBe(false);
    expect(hasLostSignal({ status: "moving", ...rodou })).toBe(false);
    expect(hasLostSignal({ status: "stopped", ...rodou })).toBe(false);
  });
});
