import { expect, test } from "bun:test";
import { fetchSiEquipe, resetSiCache } from "./sgpo-si";

const raw = (more: Record<string, unknown>) => ({
  id: 1, data: "2026-12-08", status: "CONCLUIDA", equipe: "MA-BCB-O006M", nota: "440252080", si: null, si_rejeitada: false, si_a_marcar: false, reprogramada_para_id: null, atualizado_em: "2026-12-08T21:07:04Z", ...more
});
const env = { url: "https://sgpo.example.com/api", token: "segredo-sgpo" };
const answer = (list: unknown[]) => {
  const urls: string[] = [];
  const fetchImpl = (async (url: string) => (urls.push(url), Response.json({ programacoes: list, total: list.length, truncado: false }))) as unknown as typeof fetch;
  return { urls, fetchImpl };
};

test("devolve a situação da SI por dia, só da equipe pedida, sem valores em R$", async () => {
  resetSiCache();
  const { urls, fetchImpl } = answer([
    raw({ si: "221956", valor_executado: 10177.66, meta_dia: 10683.32 }),
    raw({ id: 2, data: "2026-12-09" }),
    raw({ id: 3, data: "2026-12-10", equipe: "MA-BCB-O001M", si: "999999" })
  ]);
  const out = await fetchSiEquipe("MA-BCB-O006M", "2026-12-07", "2026-12-13", { ...env, fetchImpl });
  expect(out).toEqual({ ok: true, dias: { "2026-12-08": { kind: "si", numbers: ["221956"] }, "2026-12-09": { kind: "normal" } } });
  const url = new URL(urls[0]);
  expect([url.searchParams.get("equipe"), url.searchParams.get("de"), url.searchParams.get("ate")]).toEqual(["MA-BCB-O006M", "2026-12-07", "2026-12-13"]);
});

test("repete em 5 minutos sem consultar de novo", async () => {
  resetSiCache();
  const { urls, fetchImpl } = answer([raw({})]);
  let now = 0;
  const deps = { ...env, fetchImpl, now: () => now };
  await fetchSiEquipe("A", "2026-12-07", "2026-12-13", deps);
  now += 4 * 60_000;
  await fetchSiEquipe("A", "2026-12-07", "2026-12-13", deps);
  expect(urls).toHaveLength(1);
  now += 2 * 60_000;
  await fetchSiEquipe("A", "2026-12-07", "2026-12-13", deps);
  expect(urls).toHaveLength(2);
});

test("SGPO fora do ar, desligado ou sem o campo da SI: não se sabe, e não vaza o token", async () => {
  resetSiCache();
  const down = (async () => { throw new Error("segredo-sgpo"); }) as unknown as typeof fetch;
  expect(await fetchSiEquipe("A", "2026-12-07", "2026-12-13", { ...env, fetchImpl: down })).toEqual({ ok: false, motivo: "indisponivel" });
  expect(await fetchSiEquipe("B", "2026-12-07", "2026-12-13", { url: "", token: "" })).toEqual({ ok: false, motivo: "nao-configurado" });
  const { si: _, ...antiga } = raw({ equipe: "C" });
  expect(await fetchSiEquipe("C", "2026-12-07", "2026-12-13", { ...env, fetchImpl: answer([antiga]).fetchImpl })).toEqual({ ok: false, motivo: "indisponivel" });
});
