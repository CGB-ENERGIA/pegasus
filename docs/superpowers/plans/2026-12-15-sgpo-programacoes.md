# Programações do SGPO no Pegasus: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ler as programações das equipes no SGPO (somente leitura), mostrar no mapa as obras do dia de cada equipe em ordem (pinos e linha da rota planejada) e listá-las no card do veículo.

**Architecture:** Um módulo de servidor (`server/sgpo.ts`) consulta a API do SGPO, normaliza e guarda um arquivo por dia na camada de armazenamento (`server/storage.ts`). A rotina agendada (cron no Vercel, `setInterval` localmente) atualiza a cada 5 minutos usando `alteradas_desde`; as requisições dos usuários só leem o guardado. Uma rota `GET /api/programacao` agrupa por equipe e casa a equipe com o veículo pelo prefixo no nome do aparelho. A interface ganha uma camada do mapa e uma seção no card do veículo.

**Tech Stack:** Bun, TypeScript, React 19, MapLibre, `bun test`.

**Spec:** `docs/integracao-sgpo-localizacoes.md` (proposta; a seção 2 é atualizada na tarefa 6 com o formato real) e o documento de acesso entregue pelo responsável do SGPO (fora do repositório, contém o formato da API; o token **nunca** entra em arquivo, git, log ou resposta).

## Global Constraints

- API: `GET {SGPO_URL}` com o cabeçalho `X-Integracao-Token: {SGPO_TOKEN}`; parâmetros `data` ou `de`+`ate` (máximo 31 dias), `equipe`, `status`, `alteradas_desde` (ISO 8601; sem fuso vale Brasília).
- Limite do SGPO: 120 chamadas por minuto; consultar a cada **5 minutos**.
- Respostas do SGPO: `200` ok, `400` parâmetro inválido, `401` token errado, `429` muitas chamadas, `503` integração desativada. `truncado: true` quando passa de 5.000 resultados.
- Status possíveis: `PROGRAMADA`, `ANDAMENTO`, `CONCLUIDA`, `OBRA_CONCLUIDA`, `REPROGRAMAR`, `CANCELADA`, `CANCELAR`, `INCIDENTE`. Para rotas ficam de fora `CANCELADA`, `CANCELAR` e `REPROGRAMAR`.
- A programação reprogramada ganha **id novo**; a antiga fica `REPROGRAMAR` e aponta para a nova em `reprogramada_para_id`.
- O token e o endereço só existem no servidor (`SGPO_URL`, `SGPO_TOKEN`); nunca vão ao navegador. Nenhum dado de cliente é pedido ou guardado (a API já não os envia).
- A chave de ligação é o **prefixo da equipe** (`MA-BCB-O001M`), o mesmo que aparece no nome do aparelho (`UHW1C33 -MA-BCB-O001M- 64621`).
- Visual conforme `DESIGN.md` (vinho como destaque; âmbar só para avisos).
- Textos da interface em português do Brasil.
- Janela de consulta: de **ontem até 7 dias à frente** (padrão, em `SGPO_WINDOW_BEFORE`/`SGPO_WINDOW_AFTER` só no código).

## Review Focus

1. SGPO fora do ar, `401`, `429` ou `503`: o painel mostra a última leitura guardada com aviso de "desatualizado" e nunca quebra (tarefas 2 e 3).
2. Obra sem coordenada (`localizacao: null`): entra na lista do card, mantém a ordem, não desenha pino nem puxa a linha (tarefa 3).
3. Programação reprogramada: só a nova aparece, a antiga (`REPROGRAMAR`) some (tarefas 1 e 3).
4. O token nunca aparece em mensagem de erro, resposta da API nem log (tarefa 1).
5. Equipe do SGPO sem veículo, ou duas equipes casando com o mesmo veículo: vai para a lista de pendências em vez de ser ligada errado (tarefa 3).

---

## Mapa de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `server/sgpo.ts` (novo) | Cliente da API, normalização, guarda por dia, sincronização, agrupamento por equipe |
| `server/sgpo.test.ts` (novo) | Testes com o formato real da API |
| `server/app.ts` | `GET /api/programacao`, `GET /api/sgpo/status`; chamar a sincronização na rotina agendada |
| `server/index.ts` | Sincronização periódica no servidor local |
| `src/types.ts` | `PlannedWork`, `TeamPlan`, `DayPlan` |
| `src/components/OperationsMap.tsx` | Camada de programação (pinos numerados e linha tracejada) |
| `src/App.tsx` | Botão "Programação" na barra do mapa; seção no card do veículo |
| `docs/integracao-sgpo-localizacoes.md`, `README.md`, `.env.example` | Documentação |

---

### Task 1: Cliente e normalização da API do SGPO

**Files:**
- Create: `server/sgpo.ts`
- Test: `server/sgpo.test.ts`

**Interfaces:**
- Produces:
  - `interface SgpoPonto { latitude: number; longitude: number }`
  - `interface SgpoProgramacao { id: number; data: string; horario: string | null; periodo: string | null; status: string; tipo: string | null; categoria: string | null; equipe: string; pep: string | null; nota: string | null; municipio: string | null; alimentador: string | null; localizacao: (SgpoPonto & { origem: string }) | null; pgs: Array<SgpoPonto & { codigo: string }>; reprogramadaParaId: number | null; atualizadoEm: string }`
  - `isSgpoConfigured(): boolean` (`SGPO_URL` e `SGPO_TOKEN` preenchidos)
  - `isActiveStatus(status: string): boolean` (falso para `CANCELADA`, `CANCELAR`, `REPROGRAMAR`)
  - `parseProgramacoes(body: unknown): { items: SgpoProgramacao[]; truncated: boolean }`: converte `snake_case` para `camelCase`, descarta item sem `id`, `data` ou `equipe`, zera coordenada inválida (não numérica, fora de -90..90 / -180..180, ou 0,0) e filtra pontos inválidos de `pgs`.
  - `interface SgpoQuery { day?: string; from?: string; to?: string; team?: string; status?: string; changedSince?: string }`
  - `fetchProgramacoes(query: SgpoQuery, deps?: { fetchImpl?: typeof fetch; url?: string; token?: string }): Promise<{ items: SgpoProgramacao[]; truncated: boolean }>`: monta os parâmetros (`day`→`data`, `from`→`de`, `to`→`ate`, `team`→`equipe`, `changedSince`→`alteradas_desde`), envia o cabeçalho `X-Integracao-Token`, aborta depois de 20 s; `401` → `Error` com "recusou o token"; `429` → "muitas chamadas"; `503` → "desativada"; outro erro → "respondeu HTTP N". **Nenhuma mensagem de erro contém o token.**

- [ ] **Step 1: Escrever os testes em `server/sgpo.test.ts`**

```ts
import { expect, test } from "bun:test";
import { fetchProgramacoes, isActiveStatus, parseProgramacoes } from "./sgpo";

const AMOSTRA = {
  programacoes: [
    {
      id: 1079010, data: "2026-12-16", horario: null, periodo: "INTEGRAL", status: "PROGRAMADA", tipo: null,
      categoria: "obra", equipe: "MA-BCB-O001M", pep: "MA-2600412MEL1.3.0001", nota: "430135000",
      municipio: "SANTA INES", alimentador: null,
      localizacao: { latitude: -4.19297, longitude: -44.56583, origem: "obra" },
      pgs: [{ codigo: "3009181 [FU]", latitude: -4.2, longitude: -44.5 }],
      reprogramada_para_id: null, atualizado_em: "2026-12-15T10:20:00-03:00"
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
    id: 1079010, data: "2026-12-16", equipe: "MA-BCB-O001M", status: "PROGRAMADA", municipio: "SANTA INES",
    reprogramadaParaId: null, atualizadoEm: "2026-12-15T10:20:00-03:00"
  });
  expect(items[0].localizacao).toEqual({ latitude: -4.19297, longitude: -44.56583, origem: "obra" });
  expect(items[0].pgs).toEqual([{ codigo: "3009181 [FU]", latitude: -4.2, longitude: -44.5 }]);
});

test("zera coordenada inválida e descarta ponto inválido", () => {
  const sujo = { programacoes: [{ ...AMOSTRA.programacoes[0], localizacao: { latitude: 0, longitude: 0, origem: "obra" }, pgs: [{ codigo: "A", latitude: "x", longitude: 1 }, { codigo: "B", latitude: -4, longitude: -44 }] }] };
  const { items } = parseProgramacoes(sujo);
  expect(items[0].localizacao).toBeNull();
  expect(items[0].pgs.map((p) => p.codigo)).toEqual(["B"]);
});

test("descarta item sem id, data ou equipe e aceita localizacao null", () => {
  const base = AMOSTRA.programacoes[0];
  const { items } = parseProgramacoes({ programacoes: [{ ...base, id: null }, { ...base, equipe: "" }, { ...base, data: null }, { ...base, id: 2, localizacao: null }] });
  expect(items.map((i) => i.id)).toEqual([2]);
  expect(items[0].localizacao).toBeNull();
});

test("indica resposta truncada", () => {
  expect(parseProgramacoes({ programacoes: [], total: 6000, truncado: true }).truncated).toBe(true);
});

test("status que ficam fora das rotas", () => {
  for (const s of ["CANCELADA", "CANCELAR", "REPROGRAMAR"]) expect(isActiveStatus(s)).toBe(false);
  for (const s of ["PROGRAMADA", "ANDAMENTO", "CONCLUIDA", "OBRA_CONCLUIDA", "INCIDENTE"]) expect(isActiveStatus(s)).toBe(true);
});

test("monta a consulta com o cabeçalho do token", async () => {
  let visto: { url: string; token: string | null } | null = null;
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    visto = { url, token: new Headers(init?.headers).get("X-Integracao-Token") };
    return Response.json(AMOSTRA);
  }) as unknown as typeof fetch;
  await fetchProgramacoes({ from: "2026-12-14", to: "2026-12-18", team: "MA-BCB-O001M", changedSince: "2026-12-15T10:00:00-03:00" }, { fetchImpl, url: "https://sgpo.exemplo/api/programacoes", token: "t0ken-de-teste" });
  const u = new URL(visto!.url);
  expect(u.searchParams.get("de")).toBe("2026-12-14");
  expect(u.searchParams.get("ate")).toBe("2026-12-18");
  expect(u.searchParams.get("equipe")).toBe("MA-BCB-O001M");
  expect(u.searchParams.get("alteradas_desde")).toBe("2026-12-15T10:00:00-03:00");
  expect(visto!.token).toBe("t0ken-de-teste");
});

test("erros do SGPO viram mensagens claras e sem o token", async () => {
  const com = (status: number) => ({ fetchImpl: (async () => new Response("{}", { status })) as unknown as typeof fetch, url: "https://sgpo.exemplo/x", token: "t0ken-de-teste" });
  for (const [status, trecho] of [[401, "recusou o token"], [429, "muitas chamadas"], [503, "desativada"], [500, "HTTP 500"]] as const) {
    const erro = await fetchProgramacoes({ day: "2026-12-16" }, com(status)).catch((e: Error) => e);
    expect((erro as Error).message).toContain(trecho);
    expect((erro as Error).message).not.toContain("t0ken-de-teste");
  }
});
```

- [ ] **Step 2: Rodar e ver falhar:** `bun test server/sgpo.test.ts` → módulo `./sgpo` não existe.
- [ ] **Step 3: Implementar** as funções acima em `server/sgpo.ts`, validando o corpo como `unknown` (sem `as any`), com `AbortSignal.timeout(20_000)`.
- [ ] **Step 4: Rodar e ver passar:** `bun test server/sgpo.test.ts` → 7 testes passam.
- [ ] **Step 5: Ponto de verificação:** `bun x tsc --noEmit` sem saída e `bun test` sem falhas.

---

### Task 2: Guarda por dia e sincronização incremental

**Files:**
- Modify: `server/sgpo.ts`
- Test: `server/sgpo.test.ts`

**Interfaces:**
- Consumes: `SgpoProgramacao`, `fetchProgramacoes` (tarefa 1); `Store`, `createFsStore`, `store` (`server/storage.ts`).
- Produces:
  - `upsertProgramacoes(existing: SgpoProgramacao[], incoming: SgpoProgramacao[]): SgpoProgramacao[]`: junta por `id`; em empate vence o de `atualizadoEm` mais recente; devolve ordenado por `id`.
  - `interface SgpoMeta { lastSyncAt: string | null; lastError: string | null; updatedAt: number | null }`
  - `readDayPlan(day: string, deps?: { store?: Store }): Promise<{ items: SgpoProgramacao[]; meta: SgpoMeta }>` (chaves `sgpo/AAAA-MM-DD.json` e `sgpo/meta.json`)
  - `syncSgpo(options?: { now?: number; windowBefore?: number; windowAfter?: number; force?: boolean }, deps?: { store?: Store; fetchImpl?: typeof fetch; url?: string; token?: string }): Promise<{ skipped?: string; fetched: number; days: number }>`: sem configuração → `{ skipped: "SGPO não configurado." }`; se `lastSyncAt` tem menos de 5 min e não é `force` → `{ skipped: "Atualizado há pouco." }`; **primeira carga** consulta `de` = ontem, `ate` = hoje + 7 (fuso -03:00) sem `alteradas_desde`; as seguintes usam `alteradas_desde = lastSyncAt`; agrupa os itens por `data`, aplica `upsertProgramacoes` em cada arquivo do dia e grava `meta` com `lastSyncAt` = instante da consulta. Se a consulta falhar, **não apaga nada**, grava `lastError` (sem o token) e relança o erro.

- [ ] **Step 1: Testes** (acrescentar a `server/sgpo.test.ts`, com `createFsStore` num diretório temporário e `fetchImpl` falso):

```ts
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFsStore } from "./storage";
import { readDayPlan, syncSgpo, upsertProgramacoes, type SgpoProgramacao } from "./sgpo";

const prog = (id: number, data: string, extra: Partial<SgpoProgramacao> = {}): SgpoProgramacao => ({
  id, data, horario: null, periodo: "INTEGRAL", status: "PROGRAMADA", tipo: null, categoria: "obra", equipe: "MA-BCB-O001M",
  pep: null, nota: null, municipio: "SANTA INES", alimentador: null, localizacao: null, pgs: [], reprogramadaParaId: null,
  atualizadoEm: "2026-12-15T10:00:00-03:00", ...extra
});
const corpo = (itens: SgpoProgramacao[]) => ({ programacoes: itens.map((i) => ({ ...i, reprogramada_para_id: i.reprogramadaParaId, atualizado_em: i.atualizadoEm })), total: itens.length, truncado: false });

test("upsert: a versão mais recente do mesmo id vence", () => {
  const velho = prog(1, "2026-12-16", { status: "PROGRAMADA", atualizadoEm: "2026-12-15T10:00:00-03:00" });
  const novo = prog(1, "2026-12-16", { status: "ANDAMENTO", atualizadoEm: "2026-12-16T08:00:00-03:00" });
  expect(upsertProgramacoes([novo], [velho])[0].status).toBe("ANDAMENTO");
  expect(upsertProgramacoes([velho], [novo])[0].status).toBe("ANDAMENTO");
  expect(upsertProgramacoes([prog(2, "2026-12-16")], [prog(1, "2026-12-16")]).map((p) => p.id)).toEqual([1, 2]);
});

test("primeira sincronização usa janela de datas; a segunda usa alteradas_desde", async () => {
  const pasta = mkdtempSync(join(tmpdir(), "pegasus-sgpo-"));
  try {
    const store = createFsStore(pasta);
    const chamadas: URL[] = [];
    const fetchImpl = (async (url: string) => { chamadas.push(new URL(url)); return Response.json(corpo(chamadas.length === 1 ? [prog(1, "2026-12-16"), prog(2, "2026-12-17")] : [prog(1, "2026-12-16", { status: "ANDAMENTO", atualizadoEm: "2026-12-16T08:00:00-03:00" })])); }) as unknown as typeof fetch;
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
  } finally { rmSync(pasta, { recursive: true, force: true }); }
});

test("falha do SGPO preserva o que já estava guardado", async () => {
  const pasta = mkdtempSync(join(tmpdir(), "pegasus-sgpo-"));
  try {
    const store = createFsStore(pasta);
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
  } finally { rmSync(pasta, { recursive: true, force: true }); }
});
```

- [ ] **Step 2: Rodar e ver falhar:** `bun test server/sgpo.test.ts`.
- [ ] **Step 3: Implementar** `upsertProgramacoes`, `readDayPlan` e `syncSgpo` (janela: `windowBefore = 1`, `windowAfter = 7` dias, datas em -03:00).
- [ ] **Step 4: Rodar e ver passar:** `bun test server/sgpo.test.ts`.
- [ ] **Step 5: Ligar a rotina:** em `server/app.ts`, dentro de `/api/cron/sync`, chamar `syncSgpo()` antes do trabalho da TrackCEO, num `try/catch` que não derruba o cron; em `server/index.ts`, chamar `syncSgpo()` na partida e a cada 5 minutos com `setInterval`.
- [ ] **Step 6: Ponto de verificação:** `tsc` e `bun test`.

---

### Task 3: Agrupar por equipe e casar com o veículo

**Files:**
- Modify: `server/sgpo.ts`, `server/app.ts`, `src/types.ts`
- Test: `server/sgpo.test.ts`

**Interfaces:**
- Consumes: `SgpoProgramacao`, `readDayPlan`, `isActiveStatus` (tarefas 1 e 2); `Vehicle` (`src/types.ts`).
- Produces (em `src/types.ts`):
  - `interface PlannedWork { id: number; order: number; time: string | null; status: string; kind: string | null; category: string | null; pep: string | null; note: string | null; city: string | null; latitude: number | null; longitude: number | null; points: Array<{ code: string; latitude: number; longitude: number }> }`
  - `interface TeamPlan { prefix: string; vehicleId: string | null; vehicleName: string | null; works: PlannedWork[] }`
  - `interface DayPlan { day: string; configured: boolean; updatedAt: number | null; stale: boolean; error: string | null; teams: TeamPlan[]; unmatched: string[] }`
- Produces (em `server/sgpo.ts`):
  - `normalizeKey(value: string): string` (maiúsculas, só letras e números)
  - `matchVehicles(prefixes: string[], vehicles: Array<{ id: string; name: string }>): Map<string, string>`: prefixo → id do veículo. O nome do veículo é dividido por `/\s+-\s*|\s*-\s+|\s+·\s+/`; casa se algum segmento normalizado for igual ao prefixo normalizado; se não houver segmento igual, casa quando o nome normalizado contém o prefixo e só **um** veículo o contém. Prefixo com mais de um candidato empatado fica sem veículo.
  - `buildDayPlan(day: string, items: SgpoProgramacao[], vehicles: Array<{ id: string; name: string }>, meta: SgpoMeta, now?: number): DayPlan`: remove status inativos e itens cujo id é alvo de `reprogramadaParaId` de outro item ativo; agrupa por equipe; ordena por `horario` (nulo por último) e depois por `id`; numera `order` a partir de 1; `stale` = `true` se `meta.updatedAt` tem mais de 15 min ou há `meta.lastError`; equipe sem veículo entra em `unmatched` (mas **continua** em `teams` com `vehicleId: null`).
- Rota `GET /api/programacao?day=AAAA-MM-DD` (exige login como as demais): devolve um `DayPlan`; sem `day` usa hoje (-03:00); sem `SGPO_URL`/`SGPO_TOKEN` devolve `{ configured: false, teams: [], ... }`. Os veículos vêm de `getPreferredDashboard()`.

- [ ] **Step 1: Testes** (acrescentar):

```ts
import { buildDayPlan, matchVehicles } from "./sgpo";

const meta = (extra: Partial<SgpoMeta> = {}): SgpoMeta => ({ lastSyncAt: "2026-12-16T09:00:00-03:00", lastError: null, updatedAt: Date.parse("2026-12-16T09:00:00-03:00"), ...extra });
const frota = [{ id: "64621", name: "UHW1C33 -MA-BCB-O001M- 64621" }, { id: "70001", name: "SOX1A11 -MA-BCB-O002M- 70001" }];
const agora = Date.parse("2026-12-16T09:05:00-03:00");

test("casa o prefixo com o segmento do nome do aparelho", () => {
  const m = matchVehicles(["MA-BCB-O001M", "MA-XXX-E009M"], frota);
  expect(m.get("MA-BCB-O001M")).toBe("64621");
  expect(m.has("MA-XXX-E009M")).toBe(false);
});

test("prefixo que casa com dois veículos fica sem veículo", () => {
  const dupla = [{ id: "1", name: "A -MA-ALP-E001M-R1- 1" }, { id: "2", name: "B -MA-ALP-E001M-R2- 2" }];
  expect(matchVehicles(["MA-ALP-E001M"], dupla).size).toBe(0);
});

test("ordena por horário (nulo por último) e depois por id, e numera a partir de 1", () => {
  const itens = [prog(30, "2026-12-16", { horario: null }), prog(20, "2026-12-16", { horario: "13:00" }), prog(10, "2026-12-16", { horario: "08:00" }), prog(5, "2026-12-16", { horario: null })];
  const plano = buildDayPlan("2026-12-16", itens, frota, meta(), agora);
  const obras = plano.teams[0].works;
  expect(obras.map((o) => o.id)).toEqual([10, 20, 5, 30]);
  expect(obras.map((o) => o.order)).toEqual([1, 2, 3, 4]);
  expect(plano.teams[0].vehicleId).toBe("64621");
});

test("some o que foi cancelado e a antiga reprogramada; fica a nova", () => {
  const itens = [
    prog(1, "2026-12-16", { status: "REPROGRAMAR", reprogramadaParaId: 2 }),
    prog(2, "2026-12-17", { status: "PROGRAMADA" }),
    prog(3, "2026-12-16", { status: "CANCELADA" }),
    prog(4, "2026-12-16", { status: "CANCELAR" }),
    prog(5, "2026-12-16", { status: "ANDAMENTO" })
  ];
  const plano = buildDayPlan("2026-12-16", itens, frota, meta(), agora);
  expect(plano.teams[0].works.map((o) => o.id)).toEqual([5]);
});

test("obra sem coordenada continua na lista, sem latitude/longitude", () => {
  const plano = buildDayPlan("2026-12-16", [prog(1, "2026-12-16", { localizacao: null }), prog(2, "2026-12-16", { localizacao: { latitude: -4.1, longitude: -44.5, origem: "obra" } })], frota, meta(), agora);
  const [a, b] = plano.teams[0].works;
  expect([a.latitude, a.longitude]).toEqual([null, null]);
  expect([b.latitude, b.longitude]).toEqual([-4.1, -44.5]);
});

test("equipe sem veículo continua na lista e entra em unmatched", () => {
  const plano = buildDayPlan("2026-12-16", [prog(1, "2026-12-16", { equipe: "MA-XXX-E009M" })], frota, meta(), agora);
  expect(plano.unmatched).toEqual(["MA-XXX-E009M"]);
  expect(plano.teams[0].vehicleId).toBeNull();
});

test("marca como desatualizado quando há erro ou a leitura é antiga", () => {
  expect(buildDayPlan("2026-12-16", [], frota, meta({ lastError: "SGPO desativada" }), agora).stale).toBe(true);
  expect(buildDayPlan("2026-12-16", [], frota, meta({ updatedAt: agora - 20 * 60_000 }), agora).stale).toBe(true);
  expect(buildDayPlan("2026-12-16", [], frota, meta(), agora).stale).toBe(false);
});
```

- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar** `normalizeKey`, `matchVehicles`, `buildDayPlan` e os tipos; criar a rota e `GET /api/sgpo/status` (`{ configured, lastSyncAt, lastError, days }`, sem o token).
- [ ] **Step 4: Rodar e ver passar** (`bun test server/sgpo.test.ts`).
- [ ] **Step 5: Ponto de verificação.**

---

### Task 4: Camada de programação no mapa

**Files:**
- Modify: `src/components/OperationsMap.tsx`, `src/App.tsx`

**Interfaces:**
- Consumes: `DayPlan`, `TeamPlan`, `PlannedWork` (tarefa 3); `GET /api/programacao`.
- Produces: nova prop opcional `plan?: TeamPlan[]` em `OperationsMapProps`. Para cada equipe, desenha os pontos de obra com coordenada como pinos numerados (`order`) na cor vinho (`#b82054`, número em branco) e uma linha tracejada ligando-os na ordem. Os pinos da equipe do veículo selecionado ficam destacados e os demais esmaecidos. Clicar num pino abre um popup com ordem, horário, status, município, PEP e nota (**sem** dados de cliente).

- [ ] **Step 1:** Ler como `OperationsMap.tsx` cria as camadas de postos e hotéis (`add(...)`, fontes GeoJSON) e seguir o mesmo padrão para uma fonte `plan` com camadas de linha e de círculo+texto; atualizar a fonte quando `plan` ou o veículo selecionado mudar.
- [ ] **Step 2:** Em `App.tsx`: estado `planDay: DayPlan | null` carregado de `/api/programacao?day=` (dia escolhido no mapa ou hoje), atualizado a cada 60 s; botão "Programação" na barra do mapa (ao lado de Postos e Hotéis, mesmo estilo e `aria-pressed`), desligado por padrão, que mostra/oculta a camada; aviso discreto "Programação desatualizada" quando `stale` e "SGPO não configurado" quando `configured` for falso (botão desativado com essa dica).
- [ ] **Step 3: Verificação no navegador** (Vite em 5173 com a API local e `SGPO_*` no `.env`): ligar "Programação" e ver os pinos numerados e a linha por equipe; selecionar um veículo e ver a equipe dele destacada; clicar num pino e ver o popup; desligar e ver tudo sumir; sem `SGPO_URL` o botão fica desativado. Conferir em 1440 e 560 px.
- [ ] **Step 4: Ponto de verificação:** `tsc` e `bun test`.

---

### Task 5: Programação no card do veículo

**Files:**
- Modify: `src/App.tsx`, `src/styles.css`

**Interfaces:**
- Consumes: `DayPlan` (tarefa 3), veículo selecionado (`selectedVehicle`).

- [ ] **Step 1:** No card do veículo, abaixo da faixa de quilometragem, uma seção "Programação do dia" quando `planDay` tem equipe com `vehicleId === selectedVehicle.id`: lista `order. horário (ou "sem horário") · município · status` e o total ("3 obras, 1 concluída"). Obra sem coordenada recebe o rótulo "sem localização". Sem programação: "Sem programação neste dia."
- [ ] **Step 2:** Status em texto sempre (não só cor): `ANDAMENTO` em vinho (texto `#e0627f`), `CONCLUIDA`/`OBRA_CONCLUIDA` em verde, `INCIDENTE` em âmbar, `PROGRAMADA` neutro.
- [ ] **Step 3: Verificação no navegador:** selecionar um veículo com equipe no SGPO e conferir a lista; um sem equipe mostra o texto vazio; contraste ≥ 4,5:1 nos textos pequenos.
- [ ] **Step 4: Ponto de verificação.**

---

### Task 6: Documentação e publicação

**Files:**
- Modify: `docs/integracao-sgpo-localizacoes.md`, `README.md`, `TRACKCEO-API.md` (uma linha apontando para a integração)

- [ ] **Step 1:** Reescrever a seção 2 de `docs/integracao-sgpo-localizacoes.md` com o formato real da API (campos, parâmetros, status, limites, o que não vem) e marcar o estado como "implementado". Não copiar o token.
- [ ] **Step 2:** `README.md`: variáveis `SGPO_URL` e `SGPO_TOKEN`, a atualização a cada 5 minutos e o script `scripts/vercel-env-sgpo.ps1`.
- [ ] **Step 3:** `bun test`, `bun x tsc --noEmit`, `bun run build` sem falhas.
- [ ] **Step 4:** Cadastrar as variáveis no Vercel com `.\scripts\vercel-env-sgpo.ps1` (o usuário digita o token), `git push` e conferir em `vercel logs` que `/api/cron/sync` roda sem erro e que `/api/programacao` responde com login.
- [ ] **Step 5:** Relatar o que foi entregue e o que fica para a etapa seguinte: a regra de **Desvio de rota** (distância do percurso executado até a rota planejada), que depende de decisão da operação.
