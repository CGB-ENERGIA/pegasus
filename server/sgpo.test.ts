import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFsStore } from "./storage";
import {
  fetchProgramacoes,
  isActiveStatus,
  parseProgramacoes,
  buildDayPlan,
  matchVehicles,
  readDayPlan,
  syncSgpo,
  upsertProgramacoes,
  type SgpoMeta,
  type SgpoProgramacao
} from "./sgpo";

const AMOSTRA = {
  programacoes: [
    {
      id: 1079010,
      data: "2026-12-16",
      horario: null,
      periodo: "INTEGRAL",
      status: "PROGRAMADA",
      tipo: null,
      categoria: "obra",
      equipe: "MA-BCB-O001M",
      pep: "MA-2600412MEL1.3.0001",
      nota: "430135000",
      municipio: "SANTA INES",
      alimentador: null,
      localizacao: { latitude: -4.19297, longitude: -44.56583, origem: "obra" },
      pgs: [{ codigo: "3009181 [FU]", latitude: -4.2, longitude: -44.5 }],
      reprogramada_para_id: null,
      atualizado_em: "2026-12-15T10:20:00-03:00"
    }
  ],
  total: 1,
  truncado: false
};

test("converte a resposta do SGPO para o formato do Pegasus", () => {
  const { items, truncated } = parseProgramacoes(AMOSTRA);
  expect(truncated).toBe(false);
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({
    id: 1079010,
    data: "2026-12-16",
    equipe: "MA-BCB-O001M",
    status: "PROGRAMADA",
    municipio: "SANTA INES",
    reprogramadaParaId: null,
    atualizadoEm: "2026-12-15T10:20:00-03:00"
  });
  expect(items[0].localizacao).toEqual({ latitude: -4.19297, longitude: -44.56583, origem: "obra" });
  expect(items[0].pgs).toEqual([{ codigo: "3009181 [FU]", latitude: -4.2, longitude: -44.5 }]);
});

test("zera coordenada inválida e descarta ponto inválido", () => {
  const sujo = {
    programacoes: [
      {
        ...AMOSTRA.programacoes[0],
        localizacao: { latitude: 0, longitude: 0, origem: "obra" },
        pgs: [
          { codigo: "A", latitude: "x", longitude: 1 },
          { codigo: "B", latitude: -4, longitude: -44 }
        ]
      }
    ]
  };
  const { items } = parseProgramacoes(sujo);
  expect(items[0].localizacao).toBeNull();
  expect(items[0].pgs.map((p) => p.codigo)).toEqual(["B"]);
});

test("descarta item sem id, data ou equipe e aceita localizacao null", () => {
  const base = AMOSTRA.programacoes[0];
  const { items } = parseProgramacoes({
    programacoes: [
      { ...base, id: null },
      { ...base, equipe: "" },
      { ...base, data: null },
      { ...base, id: 2, localizacao: null }
    ]
  });
  expect(items.map((i) => i.id)).toEqual([2]);
  expect(items[0].localizacao).toBeNull();
});

test("indica resposta truncada", () => {
  expect(parseProgramacoes({ programacoes: [], total: 6000, truncado: true }).truncated).toBe(true);
});

test("corpo que não é objeto vira lista vazia", () => {
  expect(parseProgramacoes(null).items).toEqual([]);
  expect(parseProgramacoes("lixo").items).toEqual([]);
  expect(parseProgramacoes({ programacoes: "x" }).items).toEqual([]);
});

test("status que ficam fora das rotas", () => {
  for (const s of ["CANCELADA", "CANCELAR", "REPROGRAMAR"]) expect(isActiveStatus(s)).toBe(false);
  for (const s of ["PROGRAMADA", "ANDAMENTO", "CONCLUIDA", "OBRA_CONCLUIDA", "INCIDENTE"]) {
    expect(isActiveStatus(s)).toBe(true);
  }
});

test("monta a consulta com o cabeçalho do token", async () => {
  let visto: { url: string; token: string | null } | null = null;
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    visto = { url, token: new Headers(init?.headers).get("X-Integracao-Token") };
    return Response.json(AMOSTRA);
  }) as unknown as typeof fetch;
  await fetchProgramacoes(
    { from: "2026-12-14", to: "2026-12-18", team: "MA-BCB-O001M", changedSince: "2026-12-15T10:00:00-03:00" },
    { fetchImpl, url: "https://sgpo.exemplo/api/programacoes", token: "t0ken-de-teste" }
  );
  const u = new URL(visto!.url);
  expect(u.searchParams.get("de")).toBe("2026-12-14");
  expect(u.searchParams.get("ate")).toBe("2026-12-18");
  expect(u.searchParams.get("equipe")).toBe("MA-BCB-O001M");
  expect(u.searchParams.get("alteradas_desde")).toBe("2026-12-15T10:00:00-03:00");
  expect(visto!.token).toBe("t0ken-de-teste");
});

test("consulta de um dia usa o parâmetro data", async () => {
  let url = "";
  const fetchImpl = (async (u: string) => {
    url = u;
    return Response.json(AMOSTRA);
  }) as unknown as typeof fetch;
  await fetchProgramacoes({ day: "2026-12-16" }, { fetchImpl, url: "https://sgpo.exemplo/x", token: "t" });
  expect(new URL(url).searchParams.get("data")).toBe("2026-12-16");
});

test("token e endereço colados com crases, aspas ou espaços são limpos", async () => {
  let visto: { url: string; token: string | null } | null = null;
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    visto = { url, token: new Headers(init?.headers).get("X-Integracao-Token") };
    return Response.json(AMOSTRA);
  }) as unknown as typeof fetch;
  await fetchProgramacoes(
    { day: "2026-12-16" },
    { fetchImpl, url: " `https://sgpo.exemplo/api/x` ", token: " `t0ken-de-teste`\r\n" }
  );
  expect(visto!.token).toBe("t0ken-de-teste");
  expect(new URL(visto!.url).hostname).toBe("sgpo.exemplo");
});

test("erros do SGPO viram mensagens claras e sem o token", async () => {
  const com = (status: number) => ({
    fetchImpl: (async () => new Response("{}", { status })) as unknown as typeof fetch,
    url: "https://sgpo.exemplo/x",
    token: "t0ken-de-teste"
  });
  for (const [status, trecho] of [
    [401, "recusou o token"],
    [429, "muitas chamadas"],
    [503, "desativada"],
    [500, "HTTP 500"]
  ] as const) {
    const erro = await fetchProgramacoes({ day: "2026-12-16" }, com(status)).catch((e: Error) => e);
    expect((erro as Error).message).toContain(trecho);
    expect((erro as Error).message).not.toContain("t0ken-de-teste");
  }
});

test("falha de rede também não vaza o token", async () => {
  const fetchImpl = (async () => {
    throw new Error("connect ECONNREFUSED https://sgpo.exemplo/x?token=t0ken-de-teste");
  }) as unknown as typeof fetch;
  const erro = await fetchProgramacoes({ day: "2026-12-16" }, { fetchImpl, url: "https://sgpo.exemplo/x", token: "t0ken-de-teste" }).catch(
    (e: Error) => e
  );
  expect((erro as Error).message).not.toContain("t0ken-de-teste");
});

// ---------------------------------------------------------------------------
// Guarda por dia e sincronização incremental
// ---------------------------------------------------------------------------

const prog = (id: number, data: string, extra: Partial<SgpoProgramacao> = {}): SgpoProgramacao => ({
  id,
  data,
  horario: null,
  periodo: "INTEGRAL",
  status: "PROGRAMADA",
  tipo: null,
  categoria: "obra",
  equipe: "MA-BCB-O001M",
  pep: null,
  nota: null,
  municipio: "SANTA INES",
  alimentador: null,
  localizacao: null,
  pgs: [],
  reprogramadaParaId: null,
  atualizadoEm: "2026-12-15T10:00:00-03:00",
  ...extra
});

const corpo = (itens: SgpoProgramacao[]) => ({
  programacoes: itens.map((i) => ({ ...i, reprogramada_para_id: i.reprogramadaParaId, atualizado_em: i.atualizadoEm })),
  total: itens.length,
  truncado: false
});

function comPasta<T>(work: (store: ReturnType<typeof createFsStore>) => Promise<T>) {
  const pasta = mkdtempSync(join(tmpdir(), "pegasus-sgpo-"));
  return work(createFsStore(pasta)).finally(() => rmSync(pasta, { recursive: true, force: true }));
}

test("upsert: a versão mais recente do mesmo id vence", () => {
  const velho = prog(1, "2026-12-16", { status: "PROGRAMADA", atualizadoEm: "2026-12-15T10:00:00-03:00" });
  const novo = prog(1, "2026-12-16", { status: "ANDAMENTO", atualizadoEm: "2026-12-16T08:00:00-03:00" });
  expect(upsertProgramacoes([novo], [velho])[0].status).toBe("ANDAMENTO");
  expect(upsertProgramacoes([velho], [novo])[0].status).toBe("ANDAMENTO");
  expect(upsertProgramacoes([prog(2, "2026-12-16")], [prog(1, "2026-12-16")]).map((p) => p.id)).toEqual([1, 2]);
});

test("primeira sincronização usa janela de datas; a segunda usa alteradas_desde", () =>
  comPasta(async (store) => {
    const chamadas: URL[] = [];
    const fetchImpl = (async (url: string) => {
      chamadas.push(new URL(url));
      return Response.json(
        corpo(
          chamadas.length === 1
            ? [prog(1, "2026-12-16"), prog(2, "2026-12-17")]
            : [prog(1, "2026-12-16", { status: "ANDAMENTO", atualizadoEm: "2026-12-16T08:00:00-03:00" })]
        )
      );
    }) as unknown as typeof fetch;
    const deps = { store, fetchImpl, url: "https://sgpo.exemplo/x", token: "t0ken" };
    const agora = Date.parse("2026-12-16T09:00:00-03:00");

    const primeira = await syncSgpo({ now: agora }, deps);
    expect(primeira.fetched).toBe(2);
    expect(chamadas[0].searchParams.get("de")).toBe("2026-12-15");
    expect(chamadas[0].searchParams.get("ate")).toBe("2026-12-23");
    expect(chamadas[0].searchParams.has("alteradas_desde")).toBe(false);

    expect((await syncSgpo({ now: agora + 60_000 }, deps)).skipped).toBe("Atualizado há pouco.");

    await syncSgpo({ now: agora + 10 * 60_000 }, deps);
    expect(chamadas[1].searchParams.get("alteradas_desde")).toBeTruthy();
    expect((await readDayPlan("2026-12-16", { store })).items[0].status).toBe("ANDAMENTO");
    expect((await readDayPlan("2026-12-17", { store })).items).toHaveLength(1);
  }));

test("em outro dia refaz a janela inteira (obra antiga entra na janela que avança)", () =>
  comPasta(async (store) => {
    const chamadas: URL[] = [];
    const fetchImpl = (async (url: string) => {
      chamadas.push(new URL(url));
      return Response.json(corpo([]));
    }) as unknown as typeof fetch;
    const deps = { store, fetchImpl, url: "https://sgpo.exemplo/x", token: "t0ken" };
    await syncSgpo({ now: Date.parse("2026-12-16T09:00:00-03:00") }, deps);
    await syncSgpo({ now: Date.parse("2026-12-17T09:00:00-03:00") }, deps);
    expect(chamadas[1].searchParams.has("alteradas_desde")).toBe(false);
    expect(chamadas[1].searchParams.get("ate")).toBe("2026-12-24");
  }));

/** SGPO de mentira: responde o que `itens` tiver na hora, dentro da janela pedida, e anota os pedidos. */
function sgpoFalso(store: ReturnType<typeof createFsStore>, inicio: SgpoProgramacao[]) {
  const estado = { itens: inicio, truncado: false, chamadas: [] as URL[] };
  const fetchImpl = (async (texto: string) => {
    const url = new URL(texto);
    estado.chamadas.push(url);
    const desde = Date.parse(url.searchParams.get("alteradas_desde") ?? "");
    const [de, ate] = [url.searchParams.get("de")!, url.searchParams.get("ate")!];
    const vistos = estado.itens.filter((i) => i.data >= de && i.data <= ate && !(Date.parse(i.atualizadoEm) < desde));
    return Response.json({ ...corpo(vistos), truncado: estado.truncado });
  }) as unknown as typeof fetch;
  return { estado, deps: { store, fetchImpl, url: "https://sgpo.exemplo/x", token: "t0ken" } };
}
const NOVE = Date.parse("2026-12-16T09:00:00-03:00");
const HORA = 60 * 60_000;
const idsDo = async (store: ReturnType<typeof createFsStore>, dia: string) => (await readDayPlan(dia, { store })).items.map((i) => i.id);

test("obra que mudou de dia ou sumiu do SGPO sai do dia antigo na carga completa, de hora em hora", () =>
  comPasta(async (store) => {
    const { estado, deps } = sgpoFalso(store, [prog(1, "2026-12-16"), prog(2, "2026-12-16"), prog(3, "2026-12-16"), prog(4, "2026-12-17")]);
    await syncSgpo({ now: NOVE }, deps);
    // A 1 fica; a 2 vai para amanhã; a 3 vai para fora da janela; a 4, única do dia 17, é apagada.
    estado.itens = [prog(1, "2026-12-16"), prog(2, "2026-12-18"), prog(3, "2027-01-07")];
    await syncSgpo({ now: NOVE + HORA }, deps);
    expect(estado.chamadas[1].searchParams.has("alteradas_desde")).toBe(false);
    expect(await idsDo(store, "2026-12-16")).toEqual([1]);
    expect(await idsDo(store, "2026-12-17")).toEqual([]);
    expect(await idsDo(store, "2026-12-18")).toEqual([2]);
  }));

test("entre as cargas completas, a consulta do que mudou só acrescenta", () =>
  comPasta(async (store) => {
    const { estado, deps } = sgpoFalso(store, [prog(1, "2026-12-16"), prog(2, "2026-12-16")]);
    await syncSgpo({ now: NOVE }, deps);
    estado.itens = [prog(5, "2026-12-16", { atualizadoEm: "2026-12-16T09:05:00-03:00" })];
    await syncSgpo({ now: NOVE + 10 * 60_000 }, deps);
    expect(await idsDo(store, "2026-12-16")).toEqual([1, 2, 5]);
  }));

test("resposta vazia ou cortada não apaga nada", () =>
  comPasta(async (store) => {
    const { estado, deps } = sgpoFalso(store, [prog(1, "2026-12-16"), prog(2, "2026-12-16")]);
    await syncSgpo({ now: NOVE }, deps);
    estado.itens = [];
    await syncSgpo({ now: NOVE + HORA }, deps);
    expect(await idsDo(store, "2026-12-16")).toEqual([1, 2]);
    estado.itens = [prog(1, "2026-12-16")];
    estado.truncado = true;
    await syncSgpo({ now: NOVE + 2 * HORA }, deps);
    expect(await idsDo(store, "2026-12-16")).toEqual([1, 2]);
  }));

test("dia igual ao guardado não é gravado de novo", () =>
  comPasta(async (store) => {
    const { deps } = sgpoFalso(store, [prog(1, "2026-12-16"), prog(2, "2026-12-17")]);
    await syncSgpo({ now: NOVE }, deps);
    const gravados: string[] = [];
    const espiao = { ...store, putBytes: (async (key: string, ...rest: unknown[]) => { gravados.push(key); return (store.putBytes as (...a: unknown[]) => Promise<unknown>)(key, ...rest); }) as typeof store.putBytes };
    await syncSgpo({ now: NOVE + HORA }, { ...deps, store: espiao });
    expect(gravados).toEqual(["sgpo/meta.json"]);
  }));

test("na primeira carga depois da correção, os últimos 20 dias também são acertados", () =>
  comPasta(async (store) => {
    const gravar = (key: string, valor: unknown) => store.putBytes(key, new TextEncoder().encode(JSON.stringify(valor)), "application/json");
    // Como a versão anterior deixou: uma obra que já não é do dia 10, e o aviso de que hoje já teve carga completa.
    await gravar("sgpo/2026-12-10.json", { items: [prog(1, "2026-12-10"), prog(9, "2026-12-10")] });
    await gravar("sgpo/meta.json", { lastSyncAt: "2026-12-16T08:50:00-03:00", lastError: null, updatedAt: NOVE - 10 * 60_000, fullSyncDay: "2026-12-16" });
    const { estado, deps } = sgpoFalso(store, [prog(1, "2026-12-10"), prog(2, "2026-12-16")]);
    await syncSgpo({ now: NOVE }, deps);
    expect(estado.chamadas[0].searchParams.get("de")).toBe("2026-11-26");
    expect(await idsDo(store, "2026-12-10")).toEqual([1]);
    await syncSgpo({ now: NOVE + HORA }, deps);
    expect(estado.chamadas[1].searchParams.get("de")).toBe("2026-12-15");
  }));

test("falha do SGPO preserva o que já estava guardado", () =>
  comPasta(async (store) => {
    const ok = (async () => Response.json(corpo([prog(1, "2026-12-16")]))) as unknown as typeof fetch;
    const fora = (async () => new Response("{}", { status: 503 })) as unknown as typeof fetch;
    const base = { store, url: "https://sgpo.exemplo/x", token: "t0ken" };
    const agora = Date.parse("2026-12-16T09:00:00-03:00");
    await syncSgpo({ now: agora }, { ...base, fetchImpl: ok });
    await expect(syncSgpo({ now: agora + 10 * 60_000 }, { ...base, fetchImpl: fora })).rejects.toThrow("desativada");
    const dia = await readDayPlan("2026-12-16", { store });
    expect(dia.items).toHaveLength(1);
    expect(dia.meta.lastError).toContain("desativada");
    expect(dia.meta.lastError).not.toContain("t0ken");
  }));

test("sem configuração não consulta nada", () =>
  comPasta(async (store) => {
    let chamou = false;
    const fetchImpl = (async () => {
      chamou = true;
      return Response.json(corpo([]));
    }) as unknown as typeof fetch;
    const antes = { url: process.env.SGPO_URL, token: process.env.SGPO_TOKEN };
    delete process.env.SGPO_URL;
    delete process.env.SGPO_TOKEN;
    try {
      const resultado = await syncSgpo({}, { store, fetchImpl });
      expect(resultado.skipped).toBe("SGPO não configurado.");
      expect(chamou).toBe(false);
    } finally {
      if (antes.url) process.env.SGPO_URL = antes.url;
      if (antes.token) process.env.SGPO_TOKEN = antes.token;
    }
  }));

// ---------------------------------------------------------------------------
// Agrupar por equipe e casar com o veículo
// ---------------------------------------------------------------------------

const metaPadrao = (extra: Partial<SgpoMeta> = {}): SgpoMeta => ({
  lastSyncAt: "2026-12-16T09:00:00-03:00",
  lastError: null,
  updatedAt: Date.parse("2026-12-16T09:00:00-03:00"),
  ...extra
});
const frota = [
  { id: "64621", name: "UHW1C33 -MA-BCB-O001M- 64621" },
  { id: "70001", name: "SOX1A11 -MA-BCB-O002M- 70001" }
];
const agora = Date.parse("2026-12-16T09:05:00-03:00");

test("casa o prefixo com o segmento do nome do aparelho", () => {
  const m = matchVehicles(["MA-BCB-O001M", "MA-XXX-E009M"], frota);
  expect(m.get("MA-BCB-O001M")).toBe("64621");
  expect(m.has("MA-XXX-E009M")).toBe(false);
});

test("nome de histórico (placa · equipe) também casa", () => {
  const historico = [{ id: "64621", name: "UHW1C33 · MA-BCB-O001M" }];
  expect(matchVehicles(["MA-BCB-O001M"], historico).get("MA-BCB-O001M")).toBe("64621");
});

test("prefixo que casa com dois veículos fica sem veículo", () => {
  const dupla = [
    { id: "1", name: "A -MA-ALP-E001M-R1- 1" },
    { id: "2", name: "B -MA-ALP-E001M-R2- 2" }
  ];
  expect(matchVehicles(["MA-ALP-E001M"], dupla).size).toBe(0);
});

test("prefixo mais curto não toma o veículo de quem tem o prefixo exato", () => {
  const v = [{ id: "9", name: "SOX1A11 -MA-STI-E002M/T- 11111" }];
  const m = matchVehicles(["MA-STI-E002M", "MA-STI-E002M/T"], v);
  expect(m.get("MA-STI-E002M/T")).toBe("9");
  expect(m.has("MA-STI-E002M")).toBe(false);
});

test("ordena por horário (nulo por último) e depois por id, e numera a partir de 1", () => {
  const itens = [
    prog(30, "2026-12-16", { horario: null }),
    prog(20, "2026-12-16", { horario: "13:00" }),
    prog(10, "2026-12-16", { horario: "08:00" }),
    prog(5, "2026-12-16", { horario: null })
  ];
  const plano = buildDayPlan("2026-12-16", itens, frota, metaPadrao(), agora);
  const obras = plano.teams[0].works;
  expect(obras.map((o) => o.id)).toEqual([10, 20, 5, 30]);
  expect(obras.map((o) => o.order)).toEqual([1, 2, 3, 4]);
  expect(plano.teams[0].vehicleId).toBe("64621");
  expect(plano.teams[0].vehicleName).toBe("UHW1C33 -MA-BCB-O001M- 64621");
});

test("some o que foi cancelado e a antiga reprogramada; fica a nova", () => {
  const itens = [
    prog(1, "2026-12-16", { status: "REPROGRAMAR", reprogramadaParaId: 2 }),
    prog(2, "2026-12-17", { status: "PROGRAMADA" }),
    prog(3, "2026-12-16", { status: "CANCELADA" }),
    prog(4, "2026-12-16", { status: "CANCELAR" }),
    prog(5, "2026-12-16", { status: "ANDAMENTO" })
  ];
  const plano = buildDayPlan("2026-12-16", itens, frota, metaPadrao(), agora);
  expect(plano.teams[0].works.map((o) => o.id)).toEqual([5]);
});

test("programação que aponta para uma nova some mesmo sem o status REPROGRAMAR", () => {
  const itens = [prog(1, "2026-12-16", { reprogramadaParaId: 7 }), prog(2, "2026-12-16")];
  expect(buildDayPlan("2026-12-16", itens, frota, metaPadrao(), agora).teams[0].works.map((o) => o.id)).toEqual([2]);
});

test("obra sem coordenada continua na lista, sem latitude/longitude", () => {
  const plano = buildDayPlan(
    "2026-12-16",
    [prog(1, "2026-12-16", { localizacao: null }), prog(2, "2026-12-16", { localizacao: { latitude: -4.1, longitude: -44.5, origem: "obra" } })],
    frota,
    metaPadrao(),
    agora
  );
  const [a, b] = plano.teams[0].works;
  expect([a.latitude, a.longitude]).toEqual([null, null]);
  expect([b.latitude, b.longitude]).toEqual([-4.1, -44.5]);
});

test("equipe sem veículo continua na lista e entra em unmatched", () => {
  const plano = buildDayPlan("2026-12-16", [prog(1, "2026-12-16", { equipe: "MA-XXX-E009M" })], frota, metaPadrao(), agora);
  expect(plano.unmatched).toEqual(["MA-XXX-E009M"]);
  expect(plano.teams[0].vehicleId).toBeNull();
});

test("marca como desatualizado quando há erro, a leitura é antiga ou nunca houve", () => {
  expect(buildDayPlan("2026-12-16", [], frota, metaPadrao({ lastError: "SGPO desativada" }), agora).stale).toBe(true);
  expect(buildDayPlan("2026-12-16", [], frota, metaPadrao({ updatedAt: agora - 20 * 60_000 }), agora).stale).toBe(true);
  expect(buildDayPlan("2026-12-16", [], frota, metaPadrao({ updatedAt: null }), agora).stale).toBe(true);
  expect(buildDayPlan("2026-12-16", [], frota, metaPadrao(), agora).stale).toBe(false);
});

test("o plano do dia só traz as obras daquele dia", () => {
  const plano = buildDayPlan("2026-12-16", [prog(1, "2026-12-16"), prog(2, "2026-12-17")], frota, metaPadrao(), agora);
  expect(plano.teams[0].works.map((o) => o.id)).toEqual([1]);
});

test("casa pelo prefixo do cadastro quando o nome do rastreador não traz a equipe", () => {
  const v = [{ id: "1", name: "RZR6B37 · CRXNANO", prefix: "MA-BCB-O003M" }];
  expect(matchVehicles(["MA-BCB-O003M"], v).get("MA-BCB-O003M")).toBe("1");
});

test("dois veículos com o mesmo prefixo no cadastro: não adivinha", () => {
  const v = [
    { id: "1", name: "RZR6B37 · CRXNANO", prefix: "MA-BCB-O003M" },
    { id: "2", name: "UVF5G44 · GR411", prefix: "MA-BCB-O003M" }
  ];
  expect(matchVehicles(["MA-BCB-O003M"], v).size).toBe(0);
});

test("dois veículos com a mesma equipe no cadastro: o nome do rastreador desempata", () => {
  const v = [
    { id: "1", name: "UHW1C33 · MA-BCB-O001M", prefix: "MA-BCB-O001M" },
    { id: "2", name: "RZR6B37 · CRXNANO", prefix: "MA-BCB-O001M" }
  ];
  expect(matchVehicles(["MA-BCB-O001M"], v).get("MA-BCB-O001M")).toBe("1");
});

test("no desempate vale o prefixo em qualquer parte do nome do rastreador", () => {
  const v = [
    { id: "1", name: "UVE3H74 - GR411-31725", prefix: "MA-BDC-O005M" },
    { id: "2", name: "PDY2H93-MA-BDC-O005M 60504", prefix: "MA-BDC-O005M" }
  ];
  expect(matchVehicles(["MA-BDC-O005M"], v).get("MA-BDC-O005M")).toBe("2");
  // Os dois trazem o prefixo: não adivinha.
  expect(matchVehicles(["MA-BDC-O005M"], v.map((item) => ({ ...item, name: `${item.name} MA-BDC-O005M` }))).size).toBe(0);
});

test("o cadastro vale mais que o nome do rastreador, que pode estar velho", () => {
  // Caso real: SNQ1J42 é da MA-STI-O007M, mas o rastreador ainda se chama MA-BCB-O009M.
  const v = [{ id: "92101", name: "SNQ1J42-MA-BCB-O009M- 92101", prefix: "MA-STI-O007M" }];
  const m = matchVehicles(["MA-BCB-O009M", "MA-STI-O007M"], v);
  expect(m.get("MA-STI-O007M")).toBe("92101");
  expect(m.has("MA-BCB-O009M")).toBe(false);
});

test("rastreadores trocados entre si seguem o cadastro de cada um", () => {
  const v = [
    { id: "80", name: "ROU7A80 -MA-PDT-P001M-16134", prefix: "MA-PDT-P002M" },
    { id: "86", name: "ROU7A86 -MA-PDT-P002M-6042", prefix: "MA-PDT-P001M" }
  ];
  const m = matchVehicles(["MA-PDT-P001M", "MA-PDT-P002M"], v);
  expect([m.get("MA-PDT-P001M"), m.get("MA-PDT-P002M")]).toEqual(["86", "80"]);
});

test("veículo de outra equipe no cadastro não recebe a programação só pelo nome do rastreador", () => {
  const v = [{ id: "1", name: "AAA1A11 -MA-BCB-O009M- 1", prefix: "MA-STI-O007M" }];
  expect(matchVehicles(["MA-BCB-O009M"], v).size).toBe(0);
});

test("sem equipe no cadastro, ou com um cargo no lugar dela, vale o nome do rastreador", () => {
  for (const prefix of [undefined, null, "", "RESERVA", "TÉCNICO DE OBRAS"]) {
    expect(matchVehicles(["MA-BCB-O009M"], [{ id: "1", name: "AAA1A11 -MA-BCB-O009M- 1", prefix }]).get("MA-BCB-O009M")).toBe("1");
  }
});

test("dois da mesma equipe sem o nome para desempatar: outro veículo não herda pelo rastreador", () => {
  const v = [
    { id: "1", name: "AAA1A11", prefix: "MA-BCB-O003M" },
    { id: "2", name: "BBB2B22", prefix: "MA-BCB-O003M" },
    { id: "3", name: "CCC3C33 -MA-BCB-O003M- 3", prefix: null }
  ];
  expect(matchVehicles(["MA-BCB-O003M"], v).size).toBe(0);
});

test("a obra leva para a tela a SI, o período e o alimentador", () => {
  const [com, sem] = buildDayPlan("2026-12-16", [
    prog(1, "2026-12-16", { periodo: "INTEGRAL", alimentador: "BCB01C4", si: "221956", siRejeitada: false, siAMarcar: false }),
    prog(2, "2026-12-16")
  ], [], metaPadrao()).teams[0].works;
  expect(com).toMatchObject({ period: "INTEGRAL", feeder: "BCB01C4", si: "221956", siRejected: false, siPending: false });
  // Dia guardado antes de a API mandar a SI: não se afirma nada.
  expect("si" in sem).toBe(false);
});
