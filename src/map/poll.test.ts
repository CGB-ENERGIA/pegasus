import { expect, test } from "bun:test";
import { pollWhileVisible, type PollHost } from "./poll";

function fake() {
  let now = 0, visible = true, timer: { at: number; run: () => void } | null = null;
  let back: (() => void) | null = null;
  const host: PollHost = {
    now: () => now,
    visible: () => visible,
    later: (run, ms) => { const mine = { at: now + ms, run }; timer = mine; return () => { if (timer === mine) timer = null; }; },
    onReturn: (run) => { back = run; return () => { back = null; }; }
  };
  return {
    host,
    pass(ms: number) { const end = now + ms; while (timer && timer.at <= end) { const due = timer; now = due.at; timer = null; due.run(); } now = end; },
    hide: () => { visible = false; },
    show: () => { visible = true; back?.(); },
    idle: () => !timer && !back
  };
}

test("consulta no ritmo pedido enquanto a tela está aberta", () => {
  const page = fake(); let runs = 0;
  pollWhileVisible(() => runs++, 60, page.host);
  page.pass(59); expect(runs).toBe(0);
  page.pass(1); expect(runs).toBe(1);
  page.pass(120); expect(runs).toBe(3);
});

test("escondida não consulta; ao voltar atualiza na hora se o prazo passou", () => {
  const page = fake(); let runs = 0;
  pollWhileVisible(() => runs++, 60, page.host);
  page.hide(); page.pass(600); expect(runs).toBe(0);
  page.show(); expect(runs).toBe(1);
  page.pass(60); expect(runs).toBe(2);
  page.hide(); page.pass(10); page.show(); expect(runs).toBe(2);
  page.pass(50); expect(runs).toBe(3);
});

test("o ritmo pode mudar de uma volta para a outra", () => {
  const page = fake(); let runs = 0, busy = true;
  pollWhileVisible(() => runs++, () => (busy ? 4 : 30), page.host);
  page.pass(8); expect(runs).toBe(2);
  busy = false;
  page.pass(29); expect(runs).toBe(2);
  page.pass(1); expect(runs).toBe(3);
});

test("parar encerra o relógio e o aviso de volta", () => {
  const page = fake(); let runs = 0;
  const stop = pollWhileVisible(() => runs++, 60, page.host);
  stop(); page.pass(600);
  expect([runs, page.idle()]).toEqual([0, true]);
});
