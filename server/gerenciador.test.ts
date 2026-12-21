import { expect, test } from "bun:test";
import { fetchPontoEquipe, parsePonto, resetPontoCache } from "./gerenciador";

const CORPO = {
  equipe: { prefixo: "MA-BCB-O006M", pessoas: 5 },
  ponto_ate: "2026-12-12",
  ultima_carga: "2026-12-12T20:00:00+00:00",
  dias: [{ data: "2026-12-10", pessoas_com_ponto: 5, trabalhado_medio_min: 540, extras_total_min: 300, extras_medio_min: 60 }]
};
const ENV = { GERENCIADOR_URL: "https://gerenciador.example.com/", GERENCIADOR_TOKEN: "segredo-123" };
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

function chamada() {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const fetcher = async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string> });
    return resposta(CORPO);
  };
  return { calls, fetcher: fetcher as typeof fetch };
}

test("pede ao Gerenciador com a chave no cabeçalho e devolve só o que ele mandou", async () => {
  resetPontoCache();
  const { calls, fetcher } = chamada();
  const out = await fetchPontoEquipe("MA-BCB-O006M", "2026-12-10", "2026-12-12", { env: ENV, fetch: fetcher });
  expect(out).toEqual({ ok: true, ponto: CORPO });
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe("https://gerenciador.example.com/api/integracao/ponto-equipe?prefixo=MA-BCB-O006M&de=2026-12-10&ate=2026-12-12");
  expect(calls[0].headers.Authorization).toBe("Bearer segredo-123");
});

test("sem endereço ou sem chave configurados, nem tenta", async () => {
  resetPontoCache();
  const { calls, fetcher } = chamada();
  for (const env of [{}, { GERENCIADOR_URL: ENV.GERENCIADOR_URL }, { GERENCIADOR_TOKEN: "x" }]) {
    expect(await fetchPontoEquipe("X", "2026-12-10", "2026-12-12", { env, fetch: fetcher })).toEqual({ ok: false, motivo: "nao-configurado" });
  }
  expect(calls).toHaveLength(0);
});

test("endereço que não é https (fora do computador local) é recusado", async () => {
  resetPontoCache();
  const { calls, fetcher } = chamada();
  const out = await fetchPontoEquipe("X", "2026-12-10", "2026-12-12", { env: { ...ENV, GERENCIADOR_URL: "http://gerenciador.example.com" }, fetch: fetcher });
  expect(out).toEqual({ ok: false, motivo: "nao-configurado" });
  expect(calls).toHaveLength(0);
  const local = await fetchPontoEquipe("X", "2026-12-10", "2026-12-12", { env: { ...ENV, GERENCIADOR_URL: "http://127.0.0.1:5000" }, fetch: fetcher });
  expect(local.ok).toBe(true);
});

test("repete o pedido em 10 minutos sem consultar de novo, e consulta depois disso", async () => {
  resetPontoCache();
  const { calls, fetcher } = chamada();
  let agora = 1_000_000;
  const opts = { env: ENV, fetch: fetcher, now: () => agora };
  await fetchPontoEquipe("A", "2026-12-10", "2026-12-12", opts);
  agora += 9 * 60_000;
  await fetchPontoEquipe("A", "2026-12-10", "2026-12-12", opts);
  expect(calls).toHaveLength(1);
  await fetchPontoEquipe("B", "2026-12-10", "2026-12-12", opts); // outra equipe: pedido novo
  expect(calls).toHaveLength(2);
  agora += 2 * 60_000;
  await fetchPontoEquipe("A", "2026-12-10", "2026-12-12", opts);
  expect(calls).toHaveLength(3);
});

test("qualquer falha vira 'indisponível', sem derrubar e sem vazar a chave", async () => {
  resetPontoCache();
  const falhas: Array<typeof fetch> = [
    (async () => { throw new Error("rede caiu: Bearer segredo-123"); }) as unknown as typeof fetch,
    (async () => resposta({ erro: "Chave da integração inválida." }, 401)) as unknown as typeof fetch,
    (async () => resposta({ erro: "Integração não configurada." }, 503)) as unknown as typeof fetch,
    (async () => new Response("<html>erro</html>", { status: 200 })) as unknown as typeof fetch,
    (async () => resposta({ equipe: "estragada" })) as unknown as typeof fetch
  ];
  for (const [i, fetcher] of falhas.entries()) {
    const out = await fetchPontoEquipe(`EQ${i}`, "2026-12-10", "2026-12-12", { env: ENV, fetch: fetcher });
    expect(out).toEqual({ ok: false, motivo: "indisponivel" });
    expect(JSON.stringify(out)).not.toContain("segredo");
  }
});

test("falha não fica guardada por muito tempo: depois de 1 minuto tenta de novo", async () => {
  resetPontoCache();
  let n = 0;
  const fetcher = (async () => (++n === 1 ? resposta({}, 500) : resposta(CORPO))) as unknown as typeof fetch;
  let agora = 0;
  const opts = { env: ENV, fetch: fetcher, now: () => agora };
  expect((await fetchPontoEquipe("A", "2026-12-10", "2026-12-12", opts)).ok).toBe(false);
  expect((await fetchPontoEquipe("A", "2026-12-10", "2026-12-12", opts)).ok).toBe(false); // ainda no 1 min: não insiste
  expect(n).toBe(1);
  agora += 61_000;
  expect((await fetchPontoEquipe("A", "2026-12-10", "2026-12-12", opts)).ok).toBe(true);
});

test("a resposta é conferida: dia com número estranho é descartado", () => {
  expect(parsePonto(CORPO)).toEqual(CORPO);
  expect(parsePonto({ ...CORPO, dias: [...CORPO.dias, { data: "x", pessoas_com_ponto: "5" }, null, { ...CORPO.dias[0], data: "2026-12-11", extras_medio_min: -3 }] })?.dias).toEqual(CORPO.dias);
  expect(parsePonto({ ...CORPO, ponto_ate: "ontem" })?.ponto_ate).toBeNull();
  expect(parsePonto(null)).toBeNull();
  expect(parsePonto({ dias: [] })).toBeNull();
});
