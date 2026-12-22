import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { LoginScreen } from "./LoginScreen";

const render = (configured: boolean) =>
  renderToStaticMarkup(
    <LoginScreen configured={configured} leaving={false} onSubmit={async () => null} onGone={() => undefined} />
  );

test("o campo de senha existe desde a primeira pintura, sem esperar a cena 3D", () => {
  const html = render(true);
  expect(html).toContain('<label for="auth-password">Senha de acesso</label>');
  expect(html).toMatch(/<input[^>]*type="password"/);
  expect(html).toContain('autoComplete="current-password"');
  expect(html).toMatch(/<button[^>]*aria-label="Entrar"/);
  expect(html).toMatch(/<canvas[^>]*aria-hidden="true"/);
});

test("sem senha no servidor explica o que falta e não mostra o campo", () => {
  const html = render(false);
  expect(html).toContain("APP_PASSWORD");
  expect(html).not.toContain("<input");
});
