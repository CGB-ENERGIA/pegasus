import { expect, spyOn, test } from "bun:test";
import { apiPathname, handle } from "./app";
import { createSessionToken } from "./auth";
import { store } from "./storage";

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

test("ponto da equipe: sem o pedido completo é 400", async () => {
  const response = await handle(req("http://x/api/ponto-equipe?prefixo=MA-BCB-O006M"));
  expect(response?.status).toBe(400);
});

test("ponto por pessoa: também confere o pedido", async () => {
  expect((await handle(req("http://x/api/ponto-pessoas?prefixo=MA-BCB-O006M")))?.status).toBe(400);
  // O SGPO aceita até 31 dias por consulta.
  expect((await handle(req("http://x/api/si-equipe?prefixo=MA-BCB-O006M&de=2026-11-01&ate=2027-01-02")))?.status).toBe(400);
});

test("ponto da equipe: sem o Gerenciador configurado responde 'não configurado', sem erro", async () => {
  const antes = { url: process.env.GERENCIADOR_URL, token: process.env.GERENCIADOR_TOKEN };
  delete process.env.GERENCIADOR_URL;
  delete process.env.GERENCIADOR_TOKEN;
  try {
    const response = await handle(req("http://x/api/ponto-equipe?prefixo=MA-BCB-O006M&de=2026-12-10&ate=2026-12-12"));
    expect(response?.status).toBe(200);
    expect(await response!.json()).toEqual({ ok: false, motivo: "nao-configurado" });
  } finally {
    if (antes.url !== undefined) process.env.GERENCIADOR_URL = antes.url;
    if (antes.token !== undefined) process.env.GERENCIADOR_TOKEN = antes.token;
  }
});

// --- Programação para o tablet -----------------------------------------------------------------

const CHAVE = "t".repeat(32);
const ROTA = "http://x/api/tablet/programacao";
const comChave = (chave = CHAVE, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${chave}`, ...extra });

/** Roda com essas variáveis de ambiente e devolve as de antes no fim (undefined = sem a variável). */
async function comAmbiente(valores: Record<string, string | undefined>, corpo: () => Promise<void>) {
  const definir = (nome: string, valor: string | undefined) => {
    if (valor === undefined) delete process.env[nome];
    else process.env[nome] = valor;
  };
  const antes = Object.keys(valores).map((nome) => [nome, process.env[nome]] as const);
  for (const [nome, valor] of Object.entries(valores)) definir(nome, valor);
  try {
    await corpo();
  } finally {
    for (const [nome, valor] of antes) definir(nome, valor);
  }
}
const BASE = { TABLET_TOKEN: CHAVE, TABLET_ORIGIN: undefined, SGPO_URL: undefined, SGPO_TOKEN: undefined };
const situacao = async (url: string, headers: Record<string, string> = {}, method = "GET") =>
  (await handle(new Request(url, { headers, method })))?.status;

test("tablet: sem chave de verdade no servidor, ninguém entra", async () => {
  await comAmbiente({ ...BASE, TABLET_TOKEN: undefined }, async () => {
    expect(await situacao(`${ROTA}?equipe=MA-BCB-O001M`, comChave(""))).toBe(503);
  });
  await comAmbiente({ ...BASE, TABLET_TOKEN: "curta" }, async () => {
    expect(await situacao(`${ROTA}?equipe=MA-BCB-O001M`, comChave("curta"))).toBe(503);
  });
});

test("tablet: chave errada, ausente ou só o cookie do painel é 401", async () => {
  await comAmbiente({ ...BASE, APP_PASSWORD: "painel-de-teste" }, async () => {
    const cookie = `pegasus_session=${await createSessionToken()}`;
    expect(await situacao("http://x/api/sgpo/status", { cookie })).toBe(200);
    expect(await situacao(`${ROTA}?equipe=MA-BCB-O001M`, comChave("x", { "x-forwarded-for": "10.0.0.1" }))).toBe(401);
    expect(await situacao(`${ROTA}?equipe=MA-BCB-O001M`, { "x-forwarded-for": "10.0.0.1" })).toBe(401);
    expect(await situacao(`${ROTA}?equipe=MA-BCB-O001M`, { cookie, "x-forwarded-for": "10.0.0.1" })).toBe(401);
  });
});

test("tablet: muitas chaves erradas bloqueiam só quem erra", async () => {
  await comAmbiente(BASE, async () => {
    const origem = { "x-forwarded-for": "10.0.0.2" };
    for (let i = 0; i < 8; i += 1) expect(await situacao(ROTA, comChave("x", origem))).toBe(401);
    expect(await situacao(ROTA, comChave("x", origem))).toBe(429);
    expect(await situacao(ROTA, comChave(CHAVE, origem))).toBe(400);
  });
});

test("tablet: confere método, equipe e se o SGPO está ligado", async () => {
  await comAmbiente(BASE, async () => {
    expect(await situacao(`${ROTA}?equipe=MA-BCB-O001M`, comChave(), "POST")).toBe(405);
    expect(await situacao(`${ROTA}?equipe=`, comChave())).toBe(400);
    expect(await situacao(`${ROTA}?equipe=---`, comChave())).toBe(400);
    expect(await situacao(`${ROTA}?equipe=${"A".repeat(41)}`, comChave())).toBe(400);
    expect(await situacao(`${ROTA}?equipe=MA-BCB-O001M`, comChave())).toBe(503);
  });
});

test("tablet: a origem do aplicativo vale na consulta prévia e nos erros", async () => {
  await comAmbiente(BASE, async () => {
    const previa = await handle(new Request(ROTA, { method: "OPTIONS" }));
    expect(previa?.status).toBe(204);
    expect(previa?.headers.get("access-control-allow-headers")).toBe("Authorization");
    expect(previa?.headers.get("access-control-allow-origin")).toBe("https://operacao.cgbengenharia.app");
    const erro = await handle(new Request(ROTA, { headers: { "x-forwarded-for": "10.0.0.3" } }));
    expect(erro?.status).toBe(401);
    expect(erro?.headers.get("access-control-allow-origin")).toBe("https://operacao.cgbengenharia.app");
  });
});

test("tablet: com tudo certo responde a programação da equipe", async () => {
  await comAmbiente({ ...BASE, SGPO_URL: "https://sgpo.teste", SGPO_TOKEN: "x" }, async () => {
    const pedido = () => handle(new Request(`${ROTA}?equipe=MA-BCB-O001M`, { headers: comChave() }));
    const dia = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
    const arquivos: Record<string, unknown> = {
      "sgpo/meta.json": { lastSyncAt: null, lastError: null, updatedAt: Date.now() },
      [`sgpo/${dia}.json`]: { items: [{ id: 7, data: dia, horario: "08:00", status: "PROGRAMADA", equipe: "MA-BCB-O001M", nota: "430135000", municipio: null, localizacao: null, pgs: [], reprogramadaParaId: null }] }
    };
    const leitura = spyOn(store, "getBytes").mockImplementation(async (key) =>
      key in arquivos ? new TextEncoder().encode(JSON.stringify(arquivos[key])) : null
    );
    try {
      const response = await pedido();
      expect(response?.status).toBe(200);
      expect(await response!.json()).toMatchObject({ dia, equipe: "MA-BCB-O001M", obras: [{ id: 7, ordem: 1, nota: "430135000" }] });

      leitura.mockImplementation(async () => { throw new Error("detalhe interno"); });
      const falha = await pedido();
      expect(falha?.status).toBe(502);
      expect(await falha!.text()).not.toContain("detalhe interno");
    } finally {
      leitura.mockRestore();
    }
  });
});

test("tablet: a chave dele não abre o painel", async () => {
  await comAmbiente({ ...BASE, APP_PASSWORD: "painel-de-teste" }, async () => {
    expect(await situacao("http://x/api/dashboard", comChave())).toBe(401);
  });
});

test("orientação do alerta: a resposta já traz a nota nova; pedido errado e armazenamento fora do ar dizem coisas diferentes", async () => {
  const saved: string[] = [];
  const put = spyOn(store, "putBytes").mockImplementation(async (key) => void saved.push(key));
  // A listagem ainda não reflete o que acabou de ser gravado.
  const list = spyOn(store, "list").mockResolvedValue([]);
  const send = async (body: unknown) => {
    const response = await handle(new Request("http://x/api/orientacoes", { method: "POST", headers: { cookie: `pegasus_session=${await createSessionToken()}` }, body: JSON.stringify(body) }));
    return { status: response!.status, data: (await response!.json()) as { notes?: Array<{ note: string }>; error?: string } };
  };
  try {
    const good = await send({ placa: "UHY-2C41", nota: "Falei com o supervisor", origem: "todos" });
    expect([good.status, good.data.notes?.map((item) => item.note)]).toEqual([200, ["Falei com o supervisor"]]);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toStartWith("orientacoes/UHY2C41/");
    expect(await send({ placa: "UHY2C41", nota: " " })).toEqual({ status: 400, data: { error: "Escreva a orientação." } });
    put.mockRejectedValue(new Error("Vercel Blob: detalhe interno"));
    const down = await send({ placa: "UHY2C41", nota: "oi" });
    expect([down.status, down.data.error]).toEqual([502, "Não foi possível salvar agora. Tente de novo."]);
  } finally {
    put.mockRestore();
    list.mockRestore();
  }
});
