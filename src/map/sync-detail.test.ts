import { expect, test } from "bun:test";
import { syncErrorDetail } from "./sync-detail";

test("tira o log do navegador, os códigos de cor e a URL do erro do robô", () => {
  const raw =
    'page.goto: net::ERR_ABORTED at https://portal.exemplo.com.br/Fuel/Relatorio.cfm\nCall log:\n\u001b[2m  - navigating to "https://portal.exemplo.com.br/Fuel/Relatorio.cfm", waiting until "domcontentloaded"\u001b[22m\n';
  expect(syncErrorDetail(raw)).toBe("page.goto: net::ERR_ABORTED");
});

test("mensagem que já é curta e em português fica como está", () => {
  expect(syncErrorDetail("O Sou Log não concluiu o acesso.")).toBe("O Sou Log não concluiu o acesso.");
});

test("sem mensagem, ou só com log, cai no texto padrão", () => {
  expect(syncErrorDetail("")).toBe("Não foi possível atualizar.");
  expect(syncErrorDetail(null)).toBe("Não foi possível atualizar.");
  expect(syncErrorDetail("Call log:\n - navigating")).toBe("Não foi possível atualizar.");
});

test("mensagem enorme é cortada", () => {
  const out = syncErrorDetail("x".repeat(500));
  expect(out.length).toBe(161);
  expect(out.endsWith("…")).toBe(true);
});
