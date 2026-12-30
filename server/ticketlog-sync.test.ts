import { expect, test } from "bun:test";
import { apiStatus } from "./ticketlog-sync";

const NOW = Date.parse("2026-12-30T10:00:00-03:00");
const index = { days: { "2026-12-29": { rev: 5, count: 135 }, "2026-12-30": { rev: 9, count: 82 } } };

test("pela API, diz quando leu, quantos tem e quando mudou, e não pede planilha", () => {
  const status = apiStatus({ ranAt: NOW, okAt: NOW - 60_000, error: null, read: {} }, index, NOW);
  expect(status).toMatchObject({ state: "ok", finishedLabel: "30/12 09:59", transactions: 217, revision: "9", needsAccess: false, error: null });
  expect(status.manualUpload).toBeUndefined();
});

test("falha passageira não vira aviso; a que dura mais de 30 min, sim", () => {
  const failing = (minutes: number) => apiStatus({ ranAt: NOW, okAt: NOW - minutes * 60_000, error: "A Ticket Log não respondeu.", read: {} }, index, NOW);
  expect(failing(20).state).toBe("ok");
  expect(failing(40)).toMatchObject({ state: "error", message: "A Ticket Log não respondeu." });
  expect(apiStatus({ ranAt: NOW, okAt: null, error: "A Ticket Log não aceitou o acesso. Confira o token.", read: {} }, null, NOW).state).toBe("error");
  expect(apiStatus(null, null, NOW).state).toBe("idle");
});
