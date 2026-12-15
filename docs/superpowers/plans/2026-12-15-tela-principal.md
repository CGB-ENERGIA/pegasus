# Tela principal com filtros por equipe: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Substituir a tela principal por um mapa em tela cheia com filtros Gerência/Coord., Supervisor e Tipo (Processo), contadores Rodaram/Não rodaram e menu lateral recolhível com rankings e camadas.

**Architecture:** O servidor lê a planilha de equipes, cruza o Prefixo com o nome de cada aparelho e anexa `team` a cada veículo (ao vivo e histórico). O cliente filtra com funções puras (`src/map/*`), e componentes novos (`src/components/operation/*`) substituem os 4 indicadores e o painel "Exceções" da tela atual.

**Tech Stack:** React 19, Bun (servidor e `bun test`), MapLibre, biblioteca `xlsx` (já instalada), TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-15-tela-principal-design.md`

**Sem git:** o projeto não é um repositório. Cada tarefa termina com um **Ponto de verificação** no lugar do commit: `bun x tsc --noEmit` sem saída e `bun test` sem falhas.

## Global Constraints

- Tipo = coluna **Processo** da planilha (GSTC, GOMAN, GERE). Hierarquia: Gerência → Coordenador → Supervisor.
- Camada **Deslocamento almoço**: trechos em movimento acima de **2 km** entre **11h e 14h** (fuso -03:00).
- **Desvio de rota**: caixa desligada com a etiqueta "em breve".
- Aparelhos sem equipe aparecem **só quando nenhum filtro está ativo**. Equipe com Status "inativo" é ignorada.
- Visual conforme `DESIGN.md` (quase preto, branco suave, **vinho Pegasus** `#b82054` como destaque, `warning-amber` só para avisos, `field-green` para "rodaram"); na tarefa 6 usar a skill `impeccable`.
- A TrackCEO sustenta ~1 chamada/s: nenhuma tarefa pode criar chamadas novas à API por veículo.
- Não perder: card do veículo com reprodução, faixa de quilometragem, seletor de dia (hoje/histórico), chip de sincronização, botão "Atualizar dados", contador de alertas no sino.
- Textos da interface em português do Brasil.

## Review Focus

1. Planilha com coluna faltando, renomeada ou não-planilha: o envio falha com mensagem que **nomeia a coluna**; o sistema não cai (tarefas 1 e 2).
2. Dois prefixos em que um contém o outro (`MA-STI-E002M` e `MA-STI-E002M/T`): vale o trecho exato do nome, senão o mais longo (tarefa 1).
3. Filtro salvo no navegador que não existe mais depois de um novo envio: é descartado em vez de deixar o mapa vazio sem explicação (tarefa 3).
4. Veículo sem coordenadas (0,0): não entra no enquadramento do mapa; filtro sem resultado mostra "Nenhum veículo nesta seleção" (tarefas 5 e 7).
5. Modo ao vivo não tem paradas por veículo: os rankings de posto e hotel mostram texto explicando, nunca uma lista em branco (tarefa 7).

---

## Mapa de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `server/teams.ts` (novo) | Ler planilha, cruzar prefixo com aparelho, guardar `data/equipes.json`, anexar `team` ao painel |
| `server/teams.test.ts` (novo) | Testes de `parseTeamsWorkbook`, `matchTeams`, `attachTeams` |
| `src/types.ts` | `VehicleTeam`, `Vehicle.team?`, `Vehicle.lunch?` |
| `src/map/team-filter.ts` (novo) + `.test.ts` | Filtros, opções em cascata, contadores |
| `src/map/lunch.ts` (novo) + `.test.ts` | Trechos de almoço a partir de pontos de GPS |
| `server/route-report.ts` | Preencher `Vehicle.lunch` nos dias do histórico |
| `server/index.ts` | `POST /api/teams`, `GET /api/teams/status`, anexar equipes nos painéis |
| `src/components/OperationsMap.tsx` | Destaque de veículos, camada de almoço, enquadramento |
| `src/components/operation/FilterBar.tsx`, `CounterPills.tsx`, `SideMenu.tsx`, `operation.css` (novos) | Interface nova |
| `src/App.tsx` | Trocar indicadores e painel de exceções pela tela nova; tela de envio em Configurações |

---

### Task 1: Cadastro de equipes (ler planilha e cruzar com aparelhos)

**Files:**
- Create: `server/teams.ts`
- Test: `server/teams.test.ts`

**Interfaces:**
- Produces:
  - `interface TeamRecord { prefix: string; name: string; responsavel: string; supervisor: string; coordenador: string; gerencia: string; base: string; processo: string; active: boolean }`
  - `normalizeKey(value: string): string` (maiúsculas, só A-Z e 0-9)
  - `parseTeamsWorkbook(buffer: ArrayBuffer | Buffer): TeamRecord[]`
  - `interface TeamMatch { byDevice: Map<string, TeamRecord>; unmatchedTeams: TeamRecord[]; ambiguousTeams: TeamRecord[]; unmatchedDeviceIds: string[] }`
  - `matchTeams(devices: Array<{ id: string; name: string }>, teams: TeamRecord[]): TeamMatch`

**Regras de `parseTeamsWorkbook`:** lê a primeira aba; cabeçalhos exatos `Prefixo, Nome, Responsável, Supervisor, Coordenador, Gerência, Base, Processo, Status`; célula vazia vira `""`; `active = Status.trim().toLowerCase() === "ativo"`; linha sem Prefixo é ignorada; coluna ausente lança `Error` cuja mensagem contém o nome da coluna.

**Regras de `matchTeams`** (só equipes ativas):
1. Candidatas de um aparelho = equipes cujo prefixo normalizado está contido no nome normalizado.
2. "Trecho exato": o nome dividido por `/\s+-\s*|\s*-\s+|\s+·\s+/` tem um segmento cuja forma normalizada é igual à do prefixo. Se há candidata com trecho exato, ela vence (duas exatas = nenhuma); senão vence a de prefixo mais longo (empate = nenhuma).
3. Se uma equipe foi escolhida por mais de um aparelho, fica só o aparelho em que ela tem trecho exato, se for exatamente um; senão nenhum, e a equipe entra em `ambiguousTeams`.
4. `unmatchedTeams` = equipes ativas sem aparelho; `unmatchedDeviceIds` = aparelhos sem equipe.

- [ ] **Step 1: Escrever os testes em `server/teams.test.ts`**

```ts
import { expect, test } from "bun:test";
import * as XLSX from "xlsx";
import { matchTeams, normalizeKey, parseTeamsWorkbook, type TeamRecord } from "./teams";

const HEADER = ["Prefixo", "Nome", "Responsável", "Supervisor", "Coordenador", "Gerência", "Base", "Processo", "Status"];
function workbook(rows: unknown[][]) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Equipes");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
const team = (prefix: string, extra: Partial<TeamRecord> = {}): TeamRecord => ({
  prefix, name: "N", responsavel: "R", supervisor: "S", coordenador: "C", gerencia: "G", base: "STI", processo: "GSTC", active: true, ...extra
});

test("normalizeKey mantém só letras e números em maiúsculas", () => {
  expect(normalizeKey("ma-sjc-E001M/T")).toBe("MASJCE001MT");
});

test("parseTeamsWorkbook lê equipes e marca inativas", () => {
  const teams = parseTeamsWorkbook(workbook([
    HEADER,
    ["MA-SJC-E001M", "JORDEN", "JORDEN", "JORDEN", "AFONSO", "JAMERSON", "STI", "GSTC", "ativo"],
    ["PDT553", "CLIMACO", "CLIMACO", "CLIMACO", "THIAGO FARIAS", "CESAR AUGUSTO", "PDS", "GOMAN", "inativo"]
  ]));
  expect(teams[0]).toEqual({ prefix: "MA-SJC-E001M", name: "JORDEN", responsavel: "JORDEN", supervisor: "JORDEN", coordenador: "AFONSO", gerencia: "JAMERSON", base: "STI", processo: "GSTC", active: true });
  expect(teams[1].active).toBe(false);
});

test("parseTeamsWorkbook mantém célula vazia como texto vazio e ignora linha sem prefixo", () => {
  const teams = parseTeamsWorkbook(workbook([HEADER, ["A-1", "N", "R", null, "C", "G", "STI", "GSTC", "ativo"], [null, "x", "x", "x", "x", "x", "x", "x", "ativo"]]));
  expect(teams).toHaveLength(1);
  expect(teams[0].supervisor).toBe("");
});

test("parseTeamsWorkbook lança erro que nomeia a coluna faltando", () => {
  const sem = HEADER.filter((h) => h !== "Processo");
  expect(() => parseTeamsWorkbook(workbook([sem, ["A-1", "N", "R", "S", "C", "G", "STI", "ativo"]]))).toThrow("Processo");
});

test("parseTeamsWorkbook rejeita arquivo que não é planilha", () => {
  expect(() => parseTeamsWorkbook(Buffer.from("isto não é uma planilha"))).toThrow();
});

test("matchTeams cruza o prefixo com o nome do aparelho", () => {
  const m = matchTeams([{ id: "1", name: "UHW1C33 -MA-SJC-E001M- 64621" }, { id: "2", name: "SOX8G96-RESERVA-05749" }], [team("MA-SJC-E001M"), team("MA-XXX-E009M")]);
  expect(m.byDevice.get("1")?.prefix).toBe("MA-SJC-E001M");
  expect(m.byDevice.has("2")).toBe(false);
  expect(m.unmatchedDeviceIds).toEqual(["2"]);
  expect(m.unmatchedTeams.map((t) => t.prefix)).toEqual(["MA-XXX-E009M"]);
});

test("matchTeams prefere o trecho exato, depois o prefixo mais longo", () => {
  const teams = [team("MA-STI-E002M"), team("MA-STI-E002M/T")];
  const m = matchTeams([{ id: "a", name: "SOX1A11 -MA-STI-E002M/T- 11111" }, { id: "b", name: "SOX2B22 -MA-STI-E002M- 22222" }], teams);
  expect(m.byDevice.get("a")?.prefix).toBe("MA-STI-E002M/T");
  expect(m.byDevice.get("b")?.prefix).toBe("MA-STI-E002M");
});

test("matchTeams: equipe em dois aparelhos fica só com o de trecho exato", () => {
  const m = matchTeams([{ id: "a", name: "A1 -MA-ALP-E001M- 1" }, { id: "b", name: "B2 -MA-ALP-E001M-RESERVA- 2" }], [team("MA-ALP-E001M")]);
  expect(m.byDevice.get("a")?.prefix).toBe("MA-ALP-E001M");
  expect(m.byDevice.has("b")).toBe(false);
});

test("matchTeams: equipe em dois aparelhos sem trecho exato não fica com nenhum", () => {
  const m = matchTeams([{ id: "a", name: "A1 -MA-ALP-E001M-R1- 1" }, { id: "b", name: "B2 -MA-ALP-E001M-R2- 2" }], [team("MA-ALP-E001M")]);
  expect(m.byDevice.size).toBe(0);
  expect(m.ambiguousTeams.map((t) => t.prefix)).toEqual(["MA-ALP-E001M"]);
});

test("matchTeams ignora equipe inativa", () => {
  const m = matchTeams([{ id: "1", name: "X -PDT553- 1" }], [team("PDT553", { active: false })]);
  expect(m.byDevice.size).toBe(0);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `bun test server/teams.test.ts`
Expected: FAIL, `Cannot find module './teams'`.

- [ ] **Step 3: Implementar `normalizeKey`, `parseTeamsWorkbook` e `matchTeams` em `server/teams.ts`** seguindo as regras acima (usar `XLSX.read(buffer, { type: "buffer" })` e `sheet_to_json` com `defval: ""`).

- [ ] **Step 4: Rodar e ver passar**

Run: `bun test server/teams.test.ts`
Expected: 10 testes passam.

- [ ] **Step 5: Ponto de verificação:** `bun x tsc --noEmit` sem saída.

---

### Task 2: Anexar a equipe a cada veículo e endpoints de envio

**Files:**
- Modify: `server/teams.ts`, `server/index.ts`, `src/types.ts`
- Test: `server/teams.test.ts`

**Interfaces:**
- Consumes: `TeamRecord`, `matchTeams` (tarefa 1).
- Produces:
  - `src/types.ts`: `export interface VehicleTeam { prefix: string; name: string; responsavel: string; supervisor: string; coordenador: string; gerencia: string; base: string; processo: string }` e `team?: VehicleTeam` em `Vehicle`.
  - `loadTeams(): { teams: TeamRecord[]; updatedAt: number | null }` e `saveTeams(teams: TeamRecord[]): number` (grava `data/equipes.json` com `{ updatedAt, teams }`, devolve `updatedAt`).
  - `attachTeams(dashboard: DashboardData, teams?: TeamRecord[]): DashboardData`: devolve cópia com `team` em cada veículo que casou (usa `vehicle.id` e `vehicle.name`); sem o parâmetro, usa `loadTeams().teams` com cache por `updatedAt`.
  - `GET /api/teams/status` → `{ configured: boolean; updatedAt: number | null; teams: number; matched: number; unmatchedTeams: string[]; ambiguousTeams: string[]; devicesWithoutTeam: number }`.
  - `POST /api/teams` (corpo = bytes do `.xlsx`) → mesmo formato do status; erro de planilha → HTTP 400 com `{ error: <mensagem> }`.

- [ ] **Step 1: Teste de `attachTeams`** em `server/teams.test.ts`:

```ts
test("attachTeams anexa team ao veículo que casou e deixa os outros sem", () => {
  const base = { id: "1", imei: "1", name: "UHW1C33 · MA-SJC-E001M", plate: "UHW1C33", driver: "", status: "stopped" as const, speed: 0, latitude: 0, longitude: 0, heading: 0, lastUpdate: 0, stoppedMinutes: 0, distanceTodayKm: 0, route: [], stops: [], repeatedSegments: 0 };
  const dash = { source: "import" as const, generatedAt: 0, alerts: [], vehicles: [base, { ...base, id: "2", name: "RESERVA-05749" }] };
  const out = attachTeams(dash, [team("MA-SJC-E001M", { gerencia: "JAMERSON", processo: "GSTC" })]);
  expect(out.vehicles[0].team).toEqual({ prefix: "MA-SJC-E001M", name: "N", responsavel: "R", supervisor: "S", coordenador: "C", gerencia: "JAMERSON", base: "STI", processo: "GSTC" });
  expect(out.vehicles[1].team).toBeUndefined();
});
```

- [ ] **Step 2: Rodar e ver falhar:** `bun test server/teams.test.ts` → `attachTeams` não definido.
- [ ] **Step 3: Implementar** `loadTeams`, `saveTeams`, `attachTeams` e os tipos em `src/types.ts`.
- [ ] **Step 4: Em `server/index.ts`**, envolver o retorno de `getPreferredDashboard` (os três caminhos: ao vivo, histórico, demo) com `attachTeams`, e criar os dois endpoints (o `POST` lê `await request.arrayBuffer()`, chama `parseTeamsWorkbook` e `saveTeams`; o status cruza com os veículos de `getPreferredDashboard()`). Incluir `/api/teams` na lista de rotas permitidas do servidor que já existe perto de `url.pathname !== "/api/sync/trackceo"`.
- [ ] **Step 5: Rodar:** `bun test server/teams.test.ts` → passam. Verificar com a planilha real, enviada pelo servidor em execução:

Run: `curl -s -X POST --data-binary @"C:/Users/Italo/Downloads/equipes-2026-12-15.xlsx" http://127.0.0.1:3001/api/teams`
Expected: JSON com `"teams":198` e `"matched"` perto de 175.

Run: `curl -s -X POST --data-binary "lixo" http://127.0.0.1:3001/api/teams`
Expected: HTTP 400 com `error`.

- [ ] **Step 6: Ponto de verificação** (`tsc` e `bun test`).

---

### Task 3: Filtros, opções em cascata e contadores (lógica pura)

**Files:**
- Create: `src/map/team-filter.ts`
- Test: `src/map/team-filter.test.ts`

**Interfaces:**
- Consumes: `Vehicle`, `VehicleTeam` (`src/types.ts`), `vehicleMoved` (`src/map/movement.ts`).
- Produces:
  - `interface TeamFilters { gerencia: string | null; coordenador: string | null; supervisor: string | null; processo: string | null }` e `const NO_FILTERS: TeamFilters`
  - `hasActiveFilters(filters: TeamFilters): boolean`
  - `applyTeamFilters<T extends { team?: VehicleTeam }>(vehicles: T[], filters: TeamFilters): T[]`: sem filtro devolve todos (inclusive sem equipe); com filtro, só quem tem `team` igual em todos os campos preenchidos.
  - `interface FilterOptions { gerencias: string[]; coordenadores: string[]; supervisores: string[]; processos: string[] }` e `filterOptions(vehicles: Array<{ team?: VehicleTeam }>, filters: TeamFilters): FilterOptions`: gerências = todas; coordenadores = os da gerência escolhida; supervisores = os da gerência+coordenador; processos = os da gerência+coordenador+supervisor. Ordenados em pt-BR, sem vazios.
  - `normalizeFilters(filters: TeamFilters, options: FilterOptions): TeamFilters`: zera o que não existe mais nas opções (em cascata, de cima para baixo).
  - `countRodaram(vehicles: Vehicle[]): { rodaram: number; naoRodaram: number }`

- [ ] **Step 1: Escrever os testes** (veículos mínimos com `team`):

```ts
import { expect, test } from "bun:test";
import { applyTeamFilters, countRodaram, filterOptions, hasActiveFilters, NO_FILTERS, normalizeFilters } from "./team-filter";

const t = (gerencia: string, coordenador: string, supervisor: string, processo: string) => ({ prefix: "P", name: "N", responsavel: "R", supervisor, coordenador, gerencia, base: "STI", processo });
const v = (id: string, team?: ReturnType<typeof t>, km = 0) => ({ id, imei: id, name: id, plate: id, driver: "", status: "stopped" as const, speed: 0, latitude: 1, longitude: 1, heading: 0, lastUpdate: 0, stoppedMinutes: 0, distanceTodayKm: km, route: [], stops: [], repeatedSegments: 0, team });
const frota = [v("a", t("JAMERSON", "AFONSO", "JORDEN", "GSTC"), 10), v("b", t("JAMERSON", "PAULO", "ANA", "GOMAN")), v("c", t("CESAR AUGUSTO", "LUIS", "RUI", "GERE"), 5), v("d")];

test("sem filtro devolve todos, inclusive sem equipe", () => {
  expect(applyTeamFilters(frota, NO_FILTERS)).toHaveLength(4);
  expect(hasActiveFilters(NO_FILTERS)).toBe(false);
});
test("com filtro, quem não tem equipe sai", () => {
  expect(applyTeamFilters(frota, { ...NO_FILTERS, gerencia: "JAMERSON" }).map((x) => x.id)).toEqual(["a", "b"]);
  expect(applyTeamFilters(frota, { ...NO_FILTERS, gerencia: "JAMERSON", processo: "GOMAN" }).map((x) => x.id)).toEqual(["b"]);
});
test("opções em cascata", () => {
  expect(filterOptions(frota, NO_FILTERS).gerencias).toEqual(["CESAR AUGUSTO", "JAMERSON"]);
  const o = filterOptions(frota, { ...NO_FILTERS, gerencia: "JAMERSON" });
  expect(o.coordenadores).toEqual(["AFONSO", "PAULO"]);
  expect(o.supervisores).toEqual(["ANA", "JORDEN"]);
  expect(o.processos).toEqual(["GOMAN", "GSTC"]);
  expect(filterOptions(frota, { ...NO_FILTERS, gerencia: "JAMERSON", coordenador: "AFONSO" }).supervisores).toEqual(["JORDEN"]);
});
test("normalizeFilters descarta seleção que deixou de existir", () => {
  const o = filterOptions(frota, { ...NO_FILTERS, gerencia: "JAMERSON" });
  expect(normalizeFilters({ gerencia: "JAMERSON", coordenador: "LUIS", supervisor: null, processo: null }, o).coordenador).toBeNull();
  expect(normalizeFilters({ gerencia: "SUMIU", coordenador: null, supervisor: null, processo: null }, filterOptions(frota, NO_FILTERS)).gerencia).toBeNull();
});
test("countRodaram usa a regra de movimento do sistema", () => {
  expect(countRodaram(frota)).toEqual({ rodaram: 2, naoRodaram: 2 });
});
```

- [ ] **Step 2: Rodar e ver falhar:** `bun test src/map/team-filter.test.ts` → módulo não existe.
- [ ] **Step 3: Implementar** o módulo conforme as assinaturas.
- [ ] **Step 4: Rodar:** `bun test src/map/team-filter.test.ts` → 5 testes passam.
- [ ] **Step 5: Ponto de verificação.**

---

### Task 4: Trechos do deslocamento de almoço

**Files:**
- Create: `src/map/lunch.ts`
- Test: `src/map/lunch.test.ts`
- Modify: `src/types.ts` (campo `lunch?: { km: number; trips: Coordinate[][] }` em `Vehicle`), `server/route-report.ts`

**Interfaces:**
- Consumes: `Coordinate` (`src/types.ts`: `latitude, longitude, timestamp (ms), speed, gapBefore?`).
- Produces:
  - `const LUNCH_START_HOUR = 11`, `LUNCH_END_HOUR = 14`, `LUNCH_MIN_KM = 2`
  - `lunchTrips(points: Coordinate[], day: string): Coordinate[][]`: usa só pontos de `day` (AAAA-MM-DD, fuso -03:00) entre 11:00 e 14:00; abre um trecho novo quando o intervalo entre pontos passa de 10 min ou o ponto tem `gapBefore`; descarta ponto com `speed < 5` nas pontas; mantém só trechos cujo comprimento (haversine) é **≥ 2 km**.
  - `lunchKm(trips: Coordinate[][]): number` (soma dos comprimentos, 1 casa decimal)

- [ ] **Step 1: Escrever os testes** com pontos sintéticos (um ponto a cada minuto, ~0,0003° de latitude ≈ 33 m por passo):

```ts
import { expect, test } from "bun:test";
import { lunchKm, lunchTrips } from "./lunch";

const DAY = "2026-12-14";
const at = (hhmm: string) => Date.parse(`${DAY}T${hhmm}:00-03:00`);
// n pontos, um por minuto, andando para o norte a `stepDeg` por passo
const trip = (start: string, n: number, stepDeg: number, speed = 30) =>
  Array.from({ length: n }, (_, i) => ({ latitude: -4 + i * stepDeg, longitude: -45, timestamp: at(start) + i * 60_000, speed }));

test("trecho de ~3 km dentro da janela entra", () => {
  const trips = lunchTrips(trip("12:00", 30, 0.0009), DAY); // 30 pontos x ~100 m = ~2,9 km
  expect(trips).toHaveLength(1);
  expect(lunchKm(trips)).toBeGreaterThanOrEqual(2);
});
test("trecho de ~1 km não entra", () => {
  expect(lunchTrips(trip("12:00", 10, 0.0009), DAY)).toHaveLength(0);
});
test("fora de 11h–14h não entra", () => {
  expect(lunchTrips(trip("15:00", 30, 0.0009), DAY)).toHaveLength(0);
});
test("lacuna de 20 min separa dois trechos", () => {
  const a = trip("11:10", 25, 0.0009);
  const b = trip("11:55", 25, 0.0009).map((p) => ({ ...p, latitude: p.latitude + 1 }));
  expect(lunchTrips([...a, ...b], DAY)).toHaveLength(2);
});
test("recorta o que passa de 14h", () => {
  const trips = lunchTrips(trip("13:30", 60, 0.0009), DAY); // 30 pontos (~2,9 km) cabem antes das 14h
  expect(trips).toHaveLength(1);
  expect(trips.every((t) => t.every((p) => p.timestamp < at("14:00")))).toBe(true);
});
test("dia diferente não entra", () => {
  expect(lunchTrips(trip("12:00", 30, 0.0009), "2026-12-13")).toHaveLength(0);
});
```

- [ ] **Step 2: Rodar e ver falhar:** `bun test src/map/lunch.test.ts`.
- [ ] **Step 3: Implementar** `lunch.ts`.
- [ ] **Step 4: Rodar:** passam 6 testes.
- [ ] **Step 5: Servidor:** em `routeReportToDashboard` (`server/route-report.ts`), para cada veículo calcular `lunchTrips(buildRoute(daySegments, day, true), day)` e guardar `lunch: { km: lunchKm(trips), trips }` só quando houver trechos. Conferir:

Run: `curl -s "http://127.0.0.1:3001/api/dashboard?day=2026-12-14"` e contar veículos com `lunch` (Node/bun one-liner).
Expected: vários veículos com `lunch.km >= 2`.

- [ ] **Step 6: Ponto de verificação.**

---

### Task 5: Mapa: destaque, camada de almoço e enquadramento

**Files:**
- Modify: `src/components/OperationsMap.tsx`

**Interfaces:**
- Consumes: `Coordinate`.
- Produces: novas props opcionais de `OperationsMapProps`:
  - `highlightIds?: ReadonlySet<string> | null`: quando definido, veículos fora do conjunto são desenhados esmaecidos (menor opacidade, sem rótulo).
  - `lunchTrips?: Coordinate[][]`: desenhadas como linhas tracejadas âmbar numa camada própria, sob os marcadores.
  - `fitKey?: string`: quando muda, o mapa se ajusta aos limites dos `vehicles` recebidos com coordenadas válidas (ignorar 0,0); sem veículos válidos, não muda a vista.

- [ ] **Step 1:** Ler `OperationsMap.tsx` e achar onde os marcadores são criados e onde a camada do percurso (`playbackRoute`) é adicionada, para espelhar o padrão.
- [ ] **Step 2:** Implementar as três props reutilizando `validCoordinate` (já no arquivo).
- [ ] **Step 3: Verificação no navegador** (Vite em 5173, API em 3001): numa página de teste temporária ou pelo console, passar `highlightIds` com 3 IDs e conferir que os demais ficam esmaecidos; passar `lunchTrips` de um veículo do dia 14/12 e ver a linha tracejada; mudar `fitKey` e ver o enquadramento. Remover a página de teste ao terminar.
- [ ] **Step 4: Ponto de verificação:** `bun x tsc --noEmit` sem saída.

---

### Task 6: Componentes da tela nova (visual)

**Files:**
- Create: `src/components/operation/FilterBar.tsx`, `src/components/operation/CounterPills.tsx`, `src/components/operation/SideMenu.tsx`, `src/components/operation/operation.css`

**Interfaces:**
- Consumes: `TeamFilters`, `FilterOptions` (tarefa 3).
- Produces:

```ts
// FilterBar.tsx
export interface FilterBarProps {
  filters: TeamFilters; options: FilterOptions;
  onChange: (filters: TeamFilters) => void; onClear: () => void;
  registryReady: boolean;            // false: filtros desativados com aviso "Envie a planilha de equipes em Configurações"
  shown: number; total: number;      // "Mostrando 42 de 355"
}
// CounterPills.tsx
export interface CounterPillsProps {
  rodaram: number; naoRodaram: number;
  active: "rodaram" | "nao" | null; onToggle: (kind: "rodaram" | "nao") => void;
}
// SideMenu.tsx
export interface RankingItem { vehicleId: string; title: string; subtitle: string; value: string }
export interface RankingSection { id: "deslocamento" | "posto" | "hotel"; title: string; items: RankingItem[]; emptyText: string }
export interface SideMenuProps {
  open: boolean; onToggle: () => void;
  sections: RankingSection[]; onSelect: (vehicleId: string) => void;
  lunch: { enabled: boolean; onToggle: () => void; available: boolean; totalKm: number; byTeam: Array<{ label: string; km: number }> };
}
```

**Comportamento:** `FilterBar`: "Gerência/Coord." é um seletor em dois níveis (escolhe a Gerência, depois o Coordenador dela); mudar um nível chama `normalizeFilters` antes de `onChange`; filtros ativos aparecem como etiquetas removíveis; "Limpar filtros" chama `onClear`. `CounterPills`: ponto verde (`field-green`) em Rodaram e ponto neutro em Não rodaram; números grandes; botões com `aria-pressed`. `SideMenu`: alça de recolher com `aria-expanded`; cada ranking recolhível; checkbox **Deslocamento almoço** (desativado com a dica "disponível no histórico ou com um veículo selecionado" quando `available` for falso) e checkbox **Desvio de rota** desativado com a etiqueta "em breve".

- [ ] **Step 1: Invocar a skill `impeccable`** e usar `DESIGN.md` e `PRODUCT.md` como contexto; fixar a direção visual antes de escrever CSS.
- [ ] **Step 2: Implementar** os três componentes e o CSS (`operation.css`, importado nos próprios componentes), com foco visível, rótulos de acessibilidade em português e layout que, abaixo de 1000 px, transforma os filtros num botão "Filtros".
- [ ] **Step 3: Verificação no navegador** com dados de exemplo fixos numa página de teste temporária: cascata Gerência→Coordenador→Supervisor, contadores clicáveis, menu recolhendo por teclado (Tab + Enter), "em breve" desativado, estado sem planilha. Remover a página de teste.
- [ ] **Step 4: Ponto de verificação.**

---

### Task 7: Montar a tela principal em `App.tsx`

**Files:**
- Modify: `src/App.tsx`, `src/styles.css` (remover estilos órfãos dos indicadores e do painel de exceções)

**Interfaces:**
- Consumes: tudo das tarefas 3 a 6; `data.vehicles[].team`, `lunch`; `vehicleMoved`.

- [ ] **Step 1:** Estado novo em `App`: `filters: TeamFilters` (lido e gravado em `localStorage["pegasus.teamFilters"]`, normalizado com `normalizeFilters` sempre que `data.vehicles` mudar), `counterFocus: "rodaram" | "nao" | null`, `sideMenuOpen: boolean`, `lunchLayer: boolean`.
- [ ] **Step 2:** Derivar `visibleVehicles = applyTeamFilters(data.vehicles, filters)`, `counts = countRodaram(visibleVehicles)`, `highlightIds` a partir do contador clicado, e passar `visibleVehicles` ao mapa. `fitKey` = JSON dos filtros + dia.
- [ ] **Step 3:** Rankings a partir de `visibleVehicles`: **Maior deslocamento** = 10 maiores `distanceTodayKm` (valor "12,3 km"); **Maior parada posto/hotel** = linhas de `stopInsights.postos` / `stopInsights.hoteis` cujo `vehicleId` está entre os visíveis, 10 maiores `durationMinutes`. No modo ao vivo (sem paradas por veículo), `emptyText` = "Disponível no histórico: o ao vivo não calcula paradas por veículo."
- [ ] **Step 4:** Almoço: `lunchTrips` do mapa = `visibleVehicles.flatMap(v => v.lunch?.trips ?? [])` no histórico; no ao vivo, `lunchTrips(playbackRoute, hoje)` só do veículo selecionado (importar de `src/map/lunch.ts`). `byTeam` = soma de `lunch.km` agrupada por `team.name` (rótulo da equipe), as 10 maiores.
- [ ] **Step 5:** Trocar no JSX da operação o bloco `metrics-strip` e o `exceptions-panel` pela barra (`FilterBar` + `CounterPills` + seletor de dia que já existe, movido para a barra) e pelo `SideMenu`; mapa ocupa toda a área. Selecionar item de ranking chama `selectVehicle(id)`. Manter card do veículo, chip de sincronização, botão de atualizar e o contador de alertas no sino.
- [ ] **Step 6:** Estados: filtro sem resultado → "Nenhum veículo nesta seleção" com botão "Limpar filtros"; sem planilha → `registryReady=false` (obter de `GET /api/teams/status` ao carregar); aparelho sem equipe mostra "Sem equipe" no card.
- [ ] **Step 7: Verificação no navegador** (1440×900 e 560×609): (a) mapa cheio e barra no topo; (b) escolher uma Gerência muda mapa, contadores e rankings juntos e a seleção sobrevive a recarregar a página; (c) clicar numa pílula esmaece os outros veículos; (d) clicar num ranking abre o card e o percurso; (e) histórico dia 14/12 mostra a camada de almoço; (f) ao vivo mostra o aviso nos rankings de posto/hotel; (g) o card ainda mostra a faixa de quilometragem e a reprodução.
- [ ] **Step 8: Ponto de verificação:** `tsc`, `bun test`, e nenhuma classe CSS órfã dos blocos removidos (`grep` por `metrics-strip` e `exceptions-panel` em `src/`).

---

### Task 8: Envio da planilha em Configurações

**Files:**
- Modify: `src/App.tsx` (seção `configuracoes`)

**Interfaces:**
- Consumes: `GET /api/teams/status`, `POST /api/teams` (tarefa 2).
- Produces: `async function uploadTeams(file: File): Promise<TeamsStatus>` com `TeamsStatus` = formato do status da tarefa 2.

- [ ] **Step 1:** Cartão "Equipes" em Configurações: botão "Enviar planilha de equipes" (`<input type="file" accept=".xlsx">`), data do último envio, "N equipes · M com aparelho · K aparelhos sem equipe", e a lista de `unmatchedTeams` e `ambiguousTeams` (recolhida por padrão).
- [ ] **Step 2:** Erro do servidor (HTTP 400) aparece no cartão com a mensagem recebida; depois de um envio com sucesso, recarregar o painel (`loadDashboard`) para que os filtros usem o cadastro novo.
- [ ] **Step 3: Verificação no navegador:** enviar `C:\Users\Italo\Downloads\equipes-2026-12-15.xlsx` e ver "198 equipes" e os filtros funcionando na tela principal; enviar um arquivo de texto renomeado para `.xlsx` e ver a mensagem de erro, sem derrubar nada.
- [ ] **Step 4: Ponto de verificação.**

---

### Task 9: Fechamento

**Files:**
- Modify: `docs/superpowers/specs/2026-12-15-tela-principal-design.md` (status), `TRACKCEO-API.md` (uma linha apontando para o cadastro de equipes)

- [ ] **Step 1:** Passar a lista de "fracasso" do spec por cima da tela: card com reprodução, quilometragem, seletor de dia, chip de sincronização, atualizar dados, contador de alertas, mapa sem lentidão (rolar e filtrar sem engasgar com ~355 veículos).
- [ ] **Step 2:** `bun test` (todos os arquivos) e `bun x tsc --noEmit` sem falhas.
- [ ] **Step 3:** Atualizar o status do spec para "implementado" e acrescentar em `TRACKCEO-API.md` o aviso de que os filtros vêm de `data/equipes.json` (planilha enviada em Configurações).
- [ ] **Step 4:** Relatar ao usuário o que foi entregue, os limites conhecidos (ao vivo sem rankings de posto/hotel; almoço ao vivo só do veículo selecionado; Desvio de rota "em breve") e as 23 equipes sem aparelho.
