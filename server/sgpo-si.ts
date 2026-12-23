import { siOfDay, type SiResultado, type SiWork } from "../src/map/si-rule";
import { fetchProgramacoes, type SgpoDeps } from "./sgpo";

/**
 * SI de cada dia de uma equipe, lida direto do SGPO: o que o Pegasus guarda cobre só de ontem em
 * diante, e a regra do almoço vale também para semanas passadas. Os valores em R$ que a API manda
 * são descartados na leitura.
 */
const OK_TTL_MS = 5 * 60_000;
const FAIL_TTL_MS = 60_000;
const cache = new Map<string, { until: number; result: SiResultado }>();
export const resetSiCache = () => cache.clear();

export async function fetchSiEquipe(prefixo: string, from: string, to: string, deps: SgpoDeps & { now?: () => number } = {}): Promise<SiResultado> {
  if (!(deps.url ?? process.env.SGPO_URL) || !(deps.token ?? process.env.SGPO_TOKEN)) return { ok: false, motivo: "nao-configurado" };
  const now = (deps.now ?? Date.now)();
  const key = `${prefixo}|${from}|${to}`;
  const cached = cache.get(key);
  if (cached && cached.until > now) return cached.result;
  if (cache.size > 300) cache.clear();
  const remember = (result: SiResultado) => {
    cache.set(key, { until: now + (result.ok ? OK_TTL_MS : FAIL_TTL_MS), result });
    return result;
  };

  try {
    const { items } = await fetchProgramacoes({ from, to, team: prefixo }, deps);
    const byDay = new Map<string, SiWork[]>();
    for (const item of items) {
      if (item.equipe !== prefixo) continue;
      // Sem o campo, não se sabe se o dia tinha SI: melhor não dizer nada.
      if (item.si === undefined) return remember({ ok: false, motivo: "indisponivel" });
      byDay.set(item.data, [...(byDay.get(item.data) ?? []), { ...item, si: item.si, siRejeitada: item.siRejeitada === true, siAMarcar: item.siAMarcar === true }]);
    }
    return remember({ ok: true, dias: Object.fromEntries([...byDay].map(([day, works]) => [day, siOfDay(works)])) });
  } catch (error) {
    console.warn(`SI do SGPO: ${error instanceof Error ? error.message : "falha na consulta"}`);
    return remember({ ok: false, motivo: "indisponivel" });
  }
}
