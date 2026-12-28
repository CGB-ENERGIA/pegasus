import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SgpoProgramacao } from "./sgpo";
import { createFsStore, type Store } from "./storage";
import { programacaoDaEquipe } from "./tablet";

const AGORA = Date.parse("2026-12-28T10:00:00-03:00");
let pasta: string;
let store: Store;

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), "pegasus-tablet-"));
  store = createFsStore(pasta);
});
afterEach(() => rmSync(pasta, { recursive: true, force: true }));

const obra = (id: number, extra: Partial<SgpoProgramacao> = {}): SgpoProgramacao => ({
  id,
  data: "2026-12-28",
  horario: null,
  periodo: null,
  status: "PROGRAMADA",
  tipo: null,
  categoria: null,
  equipe: "MA-BCB-O001M",
  pep: null,
  nota: "430135000",
  municipio: null,
  alimentador: null,
  localizacao: null,
  pgs: [],
  reprogramadaParaId: null,
  atualizadoEm: "2026-12-28T07:00:00-03:00",
  ...extra
});

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
async function gravar(items: SgpoProgramacao[], dia = "2026-12-28", meta: Record<string, unknown> = {}) {
  await store.putBytes(`sgpo/${dia}.json`, bytes({ items }));
  await store.putBytes("sgpo/meta.json", bytes({ lastSyncAt: null, lastError: null, updatedAt: AGORA - 60_000, ...meta }));
}
const pedir = (now = AGORA) => programacaoDaEquipe("MA-BCB-O001M", { store, now });

test("só as obras ativas da equipe pedida, em ordem", async () => {
  await gravar([
    obra(1, { horario: "13:00" }),
    obra(2, { horario: "08:00" }),
    obra(3, { status: "CANCELADA" }),
    obra(4, { equipe: "MA-STI-O007M" })
  ]);
  const r = await pedir();
  expect(r.dia).toBe("2026-12-28");
  expect(r.equipe).toBe("MA-BCB-O001M");
  expect(r.obras.map((o) => [o.id, o.ordem])).toEqual([[2, 1], [1, 2]]);
});

test("prefixo escrito de duas formas junta as obras em ordem", async () => {
  await gravar([obra(1, { horario: "13:00" }), obra(2, { horario: "08:00", equipe: "ma-bcb-o001m " })]);
  expect((await pedir()).obras.map((o) => o.id)).toEqual([2, 1]);
});

test("a resposta só tem os campos combinados", async () => {
  await gravar([obra(1, { si: "221956", alimentador: "BCB01C4" })]);
  const r = await pedir();
  expect(Object.keys(r).sort()).toEqual(["atualizadoEm", "desatualizado", "dia", "equipe", "obras"]);
  expect(Object.keys(r.obras[0]).sort()).toEqual([
    "folga", "horario", "id", "localSuspeito", "lugar", "municipio", "nota", "ordem", "pep", "situacao"
  ]);
});

test("sem local da obra vale o primeiro PG; sem os dois, nulo", async () => {
  await gravar([obra(1, { pgs: [{ codigo: "A", latitude: -4.2, longitude: -44.5 }] }), obra(2)]);
  const [a, b] = (await pedir()).obras;
  expect(a.lugar).toEqual({ latitude: -4.2, longitude: -44.5, origem: "pg" });
  expect(b.lugar).toBeNull();
});

test("folga não leva nota, pep nem lugar", async () => {
  await gravar([obra(1, { nota: "FOLGA (DSR)", pep: "X", localizacao: { latitude: -4.2, longitude: -44.5, origem: "obra" } })]);
  expect((await pedir()).obras[0]).toMatchObject({ folga: "FOLGA (DSR)", nota: null, pep: null, lugar: null });
});

test("depois das 21h em Brasília o dia continua sendo o de hoje", async () => {
  await gravar([obra(1)]);
  const r = await pedir(Date.parse("2026-12-28T23:30:00-03:00"));
  expect(r.dia).toBe("2026-12-28");
  expect(r.obras).toHaveLength(1);
});

test("local longe demais do município não vira destino, nem pelo PG", async () => {
  const perto = [-4.2, -4.21, -4.22, -4.23].map((latitude, i) =>
    obra(10 + i, { data: "2026-12-20", equipe: `MA-STI-O00${i}M`, municipio: "SANTA INES", localizacao: { latitude, longitude: -44.5, origem: "obra" } })
  );
  const errada = obra(1, {
    data: "2026-12-20",
    municipio: "SANTA INES",
    localizacao: { latitude: -23.5, longitude: -46.6, origem: "obra" },
    pgs: [{ codigo: "A", latitude: -23.5, longitude: -46.6 }]
  });
  await gravar([...perto, errada], "2026-12-20");
  const r = await pedir(Date.parse("2026-12-20T10:00:00-03:00"));
  expect(r.obras[0]).toMatchObject({ lugar: null, localSuspeito: true });
});

test("avisa quando a última leitura do SGPO falhou ou está velha", async () => {
  await gravar([obra(1)]);
  expect(await pedir()).toMatchObject({ desatualizado: false, atualizadoEm: AGORA - 60_000 });
  await gravar([obra(1)], "2026-12-28", { lastError: "caiu" });
  expect((await pedir()).desatualizado).toBe(true);
});

test("folga não ocupa número: a única obra do dia é a 1", async () => {
  await gravar([obra(1, { nota: "FOLGA (DSR)", horario: "07:00" }), obra(2, { horario: "08:00" })]);
  expect((await pedir()).obras.map((o) => [o.id, o.ordem])).toEqual([[1, null], [2, 1]]);
});

test("falha ao ler o armazenamento é erro, nunca 'sem obras'", async () => {
  await gravar([obra(1)]);
  for (const ruim of ["sgpo/2026-12-28.json", "sgpo/meta.json"]) {
    const quebrado: Store = { ...store, getBytes: async (key) => { if (key === ruim) throw new Error("503"); return store.getBytes(key); } };
    await expect(programacaoDaEquipe("MA-BCB-O001M", { store: quebrado, now: AGORA })).rejects.toThrow();
    const cortado: Store = { ...store, getBytes: async (key) => (key === ruim ? new TextEncoder().encode('{"items":[') : store.getBytes(key)) };
    await expect(programacaoDaEquipe("MA-BCB-O001M", { store: cortado, now: AGORA })).rejects.toThrow();
  }
});

test("sem nenhuma leitura do SGPO é erro; dia sem arquivo, com leitura feita, é dia sem obra", async () => {
  await expect(pedir()).rejects.toThrow();
  await store.putBytes("sgpo/meta.json", bytes({ lastSyncAt: null, lastError: null, updatedAt: AGORA }));
  expect(await pedir()).toMatchObject({ obras: [], desatualizado: false });
});
