import { beforeAll, expect, test } from "bun:test";

beforeAll(() => {
  process.env.APP_PASSWORD = "senha-de-teste-123";
  delete process.env.SESSION_SECRET;
});

const load = () => import("./auth");

test("aceita só a senha certa", async () => {
  const auth = await load();
  expect(auth.passwordMatches("senha-de-teste-123")).toBe(true);
  expect(auth.passwordMatches("senha-de-teste-124")).toBe(false);
  expect(auth.passwordMatches("")).toBe(false);
});

test("o token criado é válido e expira", async () => {
  const auth = await load();
  const now = Date.now();
  const token = await auth.createSessionToken(now);
  expect(await auth.isValidSessionToken(token, now + 1000)).toBe(true);
  expect(await auth.isValidSessionToken(token, now + 8 * 24 * 60 * 60 * 1000)).toBe(false);
});

test("token adulterado é recusado", async () => {
  const auth = await load();
  const token = await auth.createSessionToken();
  const [expires, signature] = token.split(".");
  expect(await auth.isValidSessionToken(`${Number(expires) + 1}.${signature}`)).toBe(false);
  // troca o último caractere por outro diferente (com "0" fixo, 1 em 16 assinaturas ficaria igual)
  const outro = signature.endsWith("0") ? "1" : "0";
  expect(await auth.isValidSessionToken(`${expires}.${signature.slice(0, -1)}${outro}`)).toBe(false);
  expect(await auth.isValidSessionToken("lixo")).toBe(false);
  expect(await auth.isValidSessionToken(null)).toBe(false);
});

test("requisição sem cookie é recusada e com cookie é aceita", async () => {
  const auth = await load();
  const token = await auth.createSessionToken();
  expect(await auth.isAuthenticated(new Request("http://x/api/dashboard"))).toBe(false);
  const withCookie = new Request("http://x/api/dashboard", {
    headers: { cookie: `outro=1; pegasus_session=${encodeURIComponent(token)}` }
  });
  expect(await auth.isAuthenticated(withCookie)).toBe(true);
});

test("o cookie de sessão é HttpOnly, SameSite e Secure em https", async () => {
  const auth = await load();
  const cookie = auth.sessionCookie("abc.def", true);
  expect(cookie).toContain("HttpOnly");
  expect(cookie).toContain("SameSite=Lax");
  expect(cookie).toContain("Secure");
  expect(auth.sessionCookie("abc.def", false)).not.toContain("Secure");
});

test("bloqueia depois de muitas tentativas erradas", async () => {
  const auth = await load();
  const now = Date.now();
  for (let i = 0; i < 8; i += 1) auth.recordLoginFailure("1.2.3.4", now);
  expect(auth.loginAllowed("1.2.3.4", now + 1000)).toBe(false);
  expect(auth.loginAllowed("1.2.3.4", now + 61_000)).toBe(true);
  expect(auth.loginAllowed("9.9.9.9", now)).toBe(true);
});
