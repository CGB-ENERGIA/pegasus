import { describe, expect, test } from "bun:test";
import { ALERT_BLINK_LEVELS, ALERT_BLINK_MS, ALERT_RED, ALERT_RING, alertOpacityExpression, blinkLevel, hasLostSignal } from "./vehicle-alert";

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

  describe("perdeu o sinal", () => {
    const hora = (h: number, m = 0) => Date.parse(`2026-12-21T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00-03:00`);
    const agora = hora(17, 40);
    const rodou = { distanceTodayKm: 40.4, movingMinutes: 0, route: [] };
    const naoRodou = { distanceTodayKm: 0, movingMinutes: 0, route: [] };
    const base = { status: "offline" as const, ...rodou, lastUpdate: hora(10, 30), latitude: -3.7, longitude: -45.9 };

    test("sem comunicação, rodou hoje e calado há horas: alerta", () => {
      expect(hasLostSignal(base, agora)).toBe(true);
    });

    test("não alerta quem não rodou (parado no pátio) nem quem não está sem comunicação", () => {
      expect(hasLostSignal({ ...base, ...naoRodou }, agora)).toBe(false);
      expect(hasLostSignal({ ...base, status: "moving" }, agora)).toBe(false);
      expect(hasLostSignal({ ...base, status: "stopped" }, agora)).toBe(false);
    });

    test("silêncio curto não é alerta: só a partir de 2 horas sem sinal", () => {
      expect(hasLostSignal({ ...base, lastUpdate: agora - 119 * 60_000 }, agora)).toBe(false);
      expect(hasLostSignal({ ...base, lastUpdate: agora - 120 * 60_000 }, agora)).toBe(true);
    });

    test("parado dentro de uma base não é sinal perdido em campo", () => {
      expect(hasLostSignal({ ...base, latitude: -3.6818, longitude: -45.39644 }, agora)).toBe(false);
    });

    test("só vale o sinal perdido hoje: dia anterior (ou histórico) não alerta", () => {
      expect(hasLostSignal({ ...base, lastUpdate: hora(23, 30) - 24 * 3600_000 }, agora)).toBe(false);
      expect(hasLostSignal({ ...base, lastUpdate: 0 }, agora)).toBe(false);
    });
  });

  test("o alerta é vermelho", () => {
    expect(ALERT_RED).toMatch(/^#ff[0-5][0-9a-f]{3}$/i);
  });

  test("o anel de pulso nasce visível junto do veículo e se expande até sumir, antes da próxima piscada", () => {
    expect(ALERT_RING.start.radius).toBeLessThan(ALERT_RING.end.radius);
    expect(ALERT_RING.start.opacity).toBeGreaterThan(0);
    expect(ALERT_RING.end.opacity).toBe(0);
    // O preenchimento leve nunca fica em 0 enquanto o anel é visível: o MapLibre não desenha círculo com opacidade 0.
    expect(ALERT_RING.start.fill).toBeGreaterThan(0);
    expect(ALERT_RING.start.fill).toBeLessThan(ALERT_RING.start.opacity);
    expect(ALERT_RING.end.fill).toBe(0);
    expect(ALERT_RING.expandMs).toBeLessThan(ALERT_BLINK_MS);
  });
});
