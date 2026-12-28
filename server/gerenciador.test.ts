import { expect, test } from "bun:test";
import { type EquipeDias, fetchEquipeDias, fetchPontoPessoas, parseEquipeDias, parsePessoas, type PontoPessoas, resetPontoCache } from "./gerenciador";

const PESSOAS: PontoPessoas = {
  ponto_ate: "2026-12-21",
  pessoas: [
    { nome: "ANA SILVA", funcao: "ELETRICISTA", dias: [{ data: "2026-12-21", entrada: "08:00", saida: "02:09", vira_a_noite: true, completo: true, trabalhado_min: 969, extra_min: 459, intervalo_min: 120, almoco_batido: true, base_min: 510, alertas: [{ codigo: "interjornada", detalhe: "9h57 entre as jornadas (mínimo 11h00)." }] }], sem_ponto: [{ data: "2026-12-20", motivo: "folga" }] },
    { nome: "BIA SOUZA", funcao: "MOTORISTA", dias: [], sem_ponto: [] }
  ]
};
const ENV = { GERENCIADOR_URL: "https://gerenciador.example.com/", GERENCIADOR_TOKEN: "segredo-123" };
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

function chamada() {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const fetcher = async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string> });
    return resposta(PESSOAS);
  };
  return { calls, fetcher: fetcher as typeof fetch };
}

test("pede ao Gerenciador com a chave no cabeçalho e devolve só o que ele mandou", async () => {
  resetPontoCache();
  const { calls, fetcher } = chamada();
  const out = await fetchPontoPessoas("MA-BCB-O006M", "2026-12-10", "2026-12-12", { env: ENV, fetch: fetcher });
  expect(out).toEqual({ ok: true, ponto: PESSOAS });
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe("https://gerenciador.example.com/api/integracao/ponto-pessoas?prefixo=MA-BCB-O006M&de=2026-12-10&ate=2026-12-12");
  expect(calls[0].headers.Authorization).toBe("Bearer segredo-123");
});

test("sem endereço ou sem chave configurados, nem tenta", async () => {
  resetPontoCache();
  const { calls, fetcher } = chamada();
  for (const env of [{}, { GERENCIADOR_URL: ENV.GERENCIADOR_URL }, { GERENCIADOR_TOKEN: "x" }]) {
    expect(await fetchPontoPessoas("X", "2026-12-10", "2026-12-12", { env, fetch: fetcher })).toEqual({ ok: false, motivo: "nao-configurado" });
  }
  expect(calls).toHaveLength(0);
});

test("endereço que não é https (fora do computador local) é recusado", async () => {
  resetPontoCache();
  const { calls, fetcher } = chamada();
  const out = await fetchPontoPessoas("X", "2026-12-10", "2026-12-12", { env: { ...ENV, GERENCIADOR_URL: "http://gerenciador.example.com" }, fetch: fetcher });
  expect(out).toEqual({ ok: false, motivo: "nao-configurado" });
  expect(calls).toHaveLength(0);
  const local = await fetchPontoPessoas("X", "2026-12-10", "2026-12-12", { env: { ...ENV, GERENCIADOR_URL: "http://127.0.0.1:5000" }, fetch: fetcher });
  expect(local.ok).toBe(true);
});

test("repete o pedido em 10 minutos sem consultar de novo, e consulta depois disso", async () => {
  resetPontoCache();
  const { calls, fetcher } = chamada();
  let agora = 1_000_000;
  const opts = { env: ENV, fetch: fetcher, now: () => agora };
  await fetchPontoPessoas("A", "2026-12-10", "2026-12-12", opts);
  agora += 9 * 60_000;
  await fetchPontoPessoas("A", "2026-12-10", "2026-12-12", opts);
  expect(calls).toHaveLength(1);
  await fetchPontoPessoas("B", "2026-12-10", "2026-12-12", opts); // outra equipe: pedido novo
  expect(calls).toHaveLength(2);
  agora += 2 * 60_000;
  await fetchPontoPessoas("A", "2026-12-10", "2026-12-12", opts);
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
    const out = await fetchPontoPessoas(`EQ${i}`, "2026-12-10", "2026-12-12", { env: ENV, fetch: fetcher });
    expect(out).toEqual({ ok: false, motivo: "indisponivel" });
    expect(JSON.stringify(out)).not.toContain("segredo");
  }
});

test("falha não fica guardada por muito tempo: depois de 1 minuto tenta de novo", async () => {
  resetPontoCache();
  let n = 0;
  const fetcher = (async () => (++n === 1 ? resposta({}, 500) : resposta(PESSOAS))) as unknown as typeof fetch;
  let agora = 0;
  const opts = { env: ENV, fetch: fetcher, now: () => agora };
  expect((await fetchPontoPessoas("A", "2026-12-10", "2026-12-12", opts)).ok).toBe(false);
  expect((await fetchPontoPessoas("A", "2026-12-10", "2026-12-12", opts)).ok).toBe(false); // ainda no 1 min: não insiste
  expect(n).toBe(1);
  agora += 61_000;
  expect((await fetchPontoPessoas("A", "2026-12-10", "2026-12-12", opts)).ok).toBe(true);
});

test("por pessoa: só passa adiante o que a tela usa, e descarta o que veio torto", () => {
  const extra = { ...PESSOAS, pessoas: [{ ...PESSOAS.pessoas[0], chapa: "12345", dias: [{ ...PESSOAS.pessoas[0].dias[0], motivo: "x" }, { data: "ontem" }, null] }, { nome: 5 }, null] };
  expect(parsePessoas(extra)).toEqual({ ...PESSOAS, pessoas: [PESSOAS.pessoas[0]] });
  expect(parsePessoas({ pessoas: "x" })).toBeNull();
  expect(parsePessoas(null)).toBeNull();
});

test("por pessoa: Gerenciador antigo, sem o intervalo nem o almoço batido, continua servindo", () => {
  const { intervalo_min: _, almoco_batido: __, base_min: ___, alertas: ____, ...antigo } = PESSOAS.pessoas[0].dias[0];
  expect(parsePessoas({ ...PESSOAS, pessoas: [{ ...PESSOAS.pessoas[0], dias: [antigo] }] })?.pessoas[0].dias[0]).toMatchObject({ intervalo_min: null, almoco_batido: null, base_min: null, alertas: [] });
  expect(parsePessoas({ pessoas: [{ nome: "ANA", dias: [] }] })?.pessoas[0].sem_ponto).toEqual([]);
});

const ESCALA: EquipeDias = {
  ponto_ate: "2026-12-27",
  pessoas: [{
    nome: "ANA SILVA", funcao: "ELETRICISTA",
    dias: [
      { data: "2026-12-28", situacao: "trabalha", entrada: "07:00", saida: "17:30", avisos: [{ tipo: "entrada", motivo: "Art. 66: a jornada terminou às 21:16; são 11h de descanso até a próxima.", a_partir: "08:16" }] },
      { data: "2026-12-29", situacao: "folga", entrada: null, saida: null, avisos: [] }
    ]
  }]
};

test("equipe dos próximos dias: rota própria, e só o que a tela conhece passa adiante", async () => {
  resetPontoCache();
  const urls: string[] = [];
  const fetcher = (async (url: string) => (urls.push(url), resposta(ESCALA))) as unknown as typeof fetch;
  expect(await fetchEquipeDias("X", "2026-12-28", "2026-12-29", { env: ENV, fetch: fetcher })).toEqual({ ok: true, ponto: ESCALA });
  expect(urls[0]).toBe("https://gerenciador.example.com/api/integracao/equipe-dias?prefixo=X&de=2026-12-28&ate=2026-12-29");
  const torto = { ...ESCALA, pessoas: [{ ...ESCALA.pessoas[0], chapa: "1", dias: [{ data: "2026-12-28", situacao: "FER", entrada: "7h", saida: null, avisos: [{ tipo: "outro", motivo: "x" }, null] }, { data: "x" }] }, null] };
  expect(parseEquipeDias(torto)?.pessoas).toEqual([{ nome: "ANA SILVA", funcao: "ELETRICISTA", dias: [{ data: "2026-12-28", situacao: null, entrada: null, saida: null, avisos: [] }] }]);
  expect(parseEquipeDias({ pessoas: "x" })).toBeNull();
});
