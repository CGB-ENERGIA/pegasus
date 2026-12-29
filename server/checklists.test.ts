import { expect, test } from "bun:test";
import { createChecklistSource, summarizeChecklistDay } from "./checklists";

const row = (placa: string, extra: Record<string, unknown> = {}) => ({
  id: "11111111-1111-1111-1111-111111111111",
  placa,
  nome_operador: "PAULO HENRIQUE",
  nc_count: 0,
  nc_imperativos: 0,
  created_at: "2026-12-17T09:59:00+00:00",
  ...extra
});
const day = (checklists: unknown[], justificativas: unknown[] = [], ferias: unknown[] = []) =>
  summarizeChecklistDay({ checklists, justificativas, ferias });

test("checklist sem não conformidade fica como feito, com hora e operador", () => {
  expect(day([row("SOX2G09")]).SOX2G09).toEqual({
    status: "ok", id: "11111111-1111-1111-1111-111111111111", at: Date.parse("2026-12-17T09:59:00+00:00"), firstAt: Date.parse("2026-12-17T09:59:00+00:00"),
    operator: "PAULO HENRIQUE", nc: 0, blocking: 0, count: 1
  });
});

test("com NC fica em atenção; com NC impeditiva fica bloqueado", () => {
  expect(day([row("AAA1B23", { nc_count: 2 })]).AAA1B23.status).toBe("nc");
  expect(day([row("AAA1B23", { nc_count: 2, nc_imperativos: 1 })]).AAA1B23.status).toBe("blocking");
});

test("a placa casa com traço, espaço ou minúscula", () => {
  expect(Object.keys(day([row(" sox-2g09 ")]))).toEqual(["SOX2G09"]);
});

test("mais de um checklist no dia: vale o último enviado, e conta quantos foram", () => {
  const out = day([
    row("SOX2G09", { id: "22222222-2222-2222-2222-222222222222", created_at: "2026-12-17T16:00:00+00:00", nc_count: 1 }),
    row("SOX2G09")
  ]);
  expect(out.SOX2G09).toMatchObject({ id: "22222222-2222-2222-2222-222222222222", status: "nc", count: 2, firstAt: Date.parse("2026-12-17T09:59:00+00:00") });
  // A ordem em que o sistema devolve não muda nada.
  const other = day([row("SOX2G09"), row("SOX2G09", { created_at: "2026-12-17T16:00:00+00:00" })]);
  expect(other.SOX2G09).toMatchObject({ at: Date.parse("2026-12-17T16:00:00+00:00"), firstAt: Date.parse("2026-12-17T09:59:00+00:00") });
});

test("sem checklist mas com justificativa ou férias fica justificado, com o motivo", () => {
  const out = day([], [{ placa: "BBB2C34", motivo: "RESERVA" }], ["CCC3D45"]);
  expect(out.BBB2C34).toEqual({ status: "justified", reason: "RESERVA" });
  expect(out.CCC3D45).toEqual({ status: "justified", reason: "FÉRIAS" });
});

test("quem fez o checklist não vira justificado", () => {
  expect(day([row("SOX2G09")], [{ placa: "SOX2G09", motivo: "RESERVA" }], ["SOX2G09"]).SOX2G09.status).toBe("ok");
});

test("linha sem placa e resposta vazia não quebram", () => {
  expect(day([row(""), null])).toEqual({});
  expect(summarizeChecklistDay(null)).toEqual({});
});

const env = { url: "https://exemplo.supabase.co", key: "sb_publishable_teste", token: "segredo-de-teste" };

test("sem configuração não chama nada", async () => {
  let calls = 0;
  const source = createChecklistSource(() => ({}), async () => (calls++, new Response("{}")));
  expect(await source.day("2026-12-17")).toEqual({ configured: false, day: "2026-12-17", plates: {} });
  expect(calls).toBe(0);
});

test("chama a função do dia com a chave no cabeçalho e o token no corpo", async () => {
  const seen: Array<{ url: string; key: string | null; body: unknown }> = [];
  const source = createChecklistSource(() => env, async (url, init) => {
    seen.push({ url: String(url), key: new Headers(init?.headers).get("apikey"), body: JSON.parse(String(init?.body)) });
    return Response.json({ checklists: [row("SOX2G09")], justificativas: [], ferias: [] });
  });
  const out = await source.day("2026-12-17");
  expect(out.configured).toBe(true);
  expect(out.plates.SOX2G09.status).toBe("ok");
  expect(seen).toEqual([{
    url: "https://exemplo.supabase.co/rest/v1/rpc/pegasus_checklists_dia",
    key: "sb_publishable_teste",
    body: { p_token: "segredo-de-teste", p_dia: "2026-12-17" }
  }]);
});

test("guarda o dia por um minuto, para o painel não bater no Supabase a cada tela", async () => {
  let calls = 0, clock = 1_000_000;
  const source = createChecklistSource(() => env, async () => (calls++, Response.json({ checklists: [] })), () => clock);
  await source.day("2026-12-17");
  clock += 30_000;
  await source.day("2026-12-17");
  expect(calls).toBe(1);
  clock += 40_000;
  await source.day("2026-12-17");
  expect(calls).toBe(2);
});

test("falha do Supabase vira erro sem token nem chave, e não fica guardada", async () => {
  let calls = 0;
  const source = createChecklistSource(() => env, async () => {
    calls++;
    return new Response("segredo-de-teste sb_publishable_teste", { status: 500 });
  });
  const error = await source.day("2026-12-17").catch((reason: Error) => reason);
  expect((error as Error).message).toBe("O sistema de checklist respondeu HTTP 500.");
  await source.day("2026-12-17").catch(() => undefined);
  expect(calls).toBe(2);
});

test("o detalhe vem da função de detalhe; checklist que não existe devolve null", async () => {
  const bodies: unknown[] = [];
  const source = createChecklistSource(() => env, async (url, init) => {
    bodies.push([String(url), JSON.parse(String(init?.body))]);
    return Response.json(bodies.length === 1 ? { id: "11111111-1111-1111-1111-111111111111", tipo: "picape" } : null);
  });
  expect((await source.detail("11111111-1111-1111-1111-111111111111"))?.tipo).toBe("picape");
  expect(await source.detail("33333333-3333-3333-3333-333333333333")).toBeNull();
  expect(bodies[0]).toEqual(["https://exemplo.supabase.co/rest/v1/rpc/pegasus_checklist_detalhe", { p_token: "segredo-de-teste", p_id: "11111111-1111-1111-1111-111111111111" }]);
});

test("com mais de um envio no dia, os anteriores ficam guardados com hora e não conformidades", () => {
  const late = row("SOX2G09", { id: "b", created_at: "2026-12-17T16:00:00+00:00" });
  const early = row("SOX2G09", { id: "a", nc_count: 1 });
  const earlier = [{ id: "a", at: Date.parse("2026-12-17T09:59:00+00:00"), nc: 1 }];
  expect(day([late, early]).SOX2G09).toMatchObject({ id: "b", earlier });
  expect(day([early, late]).SOX2G09).toMatchObject({ id: "b", earlier });
});

test("o texto do problema é lido uma vez por checklist", async () => {
  let calls = 0;
  const source = createChecklistSource(() => env, async () => (calls++, Response.json({ id: "x", problemas: "NENHUM", descricao_problema: "FREIO BAIXO" })));
  expect(await source.problem("x")).toBe("Freio baixo");
  expect(await source.problem("x")).toBe("Freio baixo");
  expect(calls).toBe(1);
  const broken = createChecklistSource(() => env, async () => new Response("{}", { status: 500 }));
  expect(broken.problem("x")).rejects.toThrow();
});
