import { describe, expect, test } from "bun:test";
import { revealRadius, runThemeChange } from "./reveal";

describe("revelação circular da troca de tema", () => {
  test("o raio vai do ponto até o canto mais distante da tela", () => {
    expect(revealRadius(0, 0, 300, 400)).toBe(500);
    expect(revealRadius(300, 400, 300, 400)).toBe(500);
    expect(Math.round(revealRadius(150, 200, 300, 400))).toBe(250);
  });

  test("sem suporte a View Transitions, troca o tema na hora", () => {
    let trocou = 0;
    runThemeChange(() => (trocou += 1), { x: 10, y: 10 }, { doc: {}, reducedMotion: false, size: { width: 800, height: 600 } });
    expect(trocou).toBe(1);
  });

  test("com movimento reduzido, troca na hora mesmo havendo suporte", () => {
    let trocou = 0;
    let usouTransicao = false;
    const doc = {
      startViewTransition: () => {
        usouTransicao = true;
        return { ready: Promise.resolve(), finished: Promise.resolve() };
      }
    };
    runThemeChange(() => (trocou += 1), { x: 10, y: 10 }, { doc, reducedMotion: true, size: { width: 800, height: 600 } });
    expect(trocou).toBe(1);
    expect(usouTransicao).toBe(false);
  });

  test("com suporte, a troca roda dentro da transição e o círculo é animado a partir do ponto", async () => {
    let trocou = 0;
    const animacoes: Array<{ keyframes: unknown; options: Record<string, unknown> }> = [];
    const doc = {
      startViewTransition: (callback: () => void) => {
        callback();
        return { ready: Promise.resolve(), finished: Promise.resolve() };
      },
      documentElement: { animate: (keyframes: unknown, options: Record<string, unknown>) => animacoes.push({ keyframes, options }) }
    };
    runThemeChange(() => (trocou += 1), { x: 40, y: 30 }, { doc, reducedMotion: false, size: { width: 300, height: 400 } });
    await Promise.resolve();
    expect(trocou).toBe(1);
    expect(animacoes).toHaveLength(1);
    expect(animacoes[0].keyframes).toEqual({ clipPath: ["circle(0px at 40px 30px)", `circle(${revealRadius(40, 30, 300, 400)}px at 40px 30px)`] });
    expect(animacoes[0].options.pseudoElement).toBe("::view-transition-new(root)");
  });
});
