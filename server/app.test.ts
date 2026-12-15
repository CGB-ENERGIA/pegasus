import { expect, test } from "bun:test";
import { apiPathname, handle } from "./app";

const req = (url: string, headers: Record<string, string> = {}) => new Request(url, { headers });

test("usa o caminho da própria URL quando ele é da API", () => {
  expect(apiPathname(req("https://x.app/api/dashboard?day=2026-12-14"))).toBe("/api/dashboard");
});

test("recupera o caminho original quando a função recebe /api/server", () => {
  expect(apiPathname(req("https://x.app/api/server", { "x-vercel-original-path": "/api/mileage" }))).toBe("/api/mileage");
  expect(apiPathname(req("https://x.app/api/server?path=cron/sync"))).toBe("/api/cron/sync");
});

test("ignora caminho original que não é da API", () => {
  expect(apiPathname(req("https://x.app/api/server", { "x-vercel-original-path": "/index.html" }))).toBe("/api/server");
});

test("devolve null para o que não é API (a interface é servida por outro lado)", async () => {
  expect(await handle(req("http://x/index.html"))).toBeNull();
  expect(await handle(req("http://x/assets/app.js"))).toBeNull();
});

test("health responde sem login", async () => {
  const response = await handle(req("http://x/api/health"));
  expect(response?.status).toBe(200);
  expect((await response!.json()).ok).toBe(true);
});

test("rota desconhecida da API é 404", async () => {
  const response = await handle(req("http://x/api/nao-existe"));
  expect(response?.status).toBe(404);
});
