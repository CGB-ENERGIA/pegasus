import { useEffect, useState } from "react";
import type { PontoResultado } from "../../server/gerenciador";

const FAILED: PontoResultado = { ok: false, motivo: "indisponivel" };

/** Ponto da equipe no período, do Gerenciador de Equipes (só totais por dia). Falhar só tira a linha do ponto. */
export function usePonto(prefix: string, from: string | undefined, to: string | undefined) {
  const key = prefix && from && to ? `prefixo=${encodeURIComponent(prefix)}&de=${from}&ate=${to}` : null;
  const [loaded, setLoaded] = useState<{ key: string; result: PontoResultado } | null>(null);
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    fetch(`/api/ponto-equipe?${key}`)
      .then((response): Promise<PontoResultado> | PontoResultado => {
        if (response.ok) return response.json() as Promise<PontoResultado>;
        // 400: o prefixo não tem forma de equipe. Não há ponto a buscar, e não é uma falha.
        return response.status === 400 ? { ok: false, motivo: "nao-configurado" } : FAILED;
      })
      .catch(() => FAILED)
      .then((result) => {
        if (!cancelled) setLoaded({ key, result });
      });
    return () => {
      cancelled = true;
    };
  }, [key]);
  const ponto = loaded && loaded.key === key ? loaded.result : null;
  return { ponto, loading: key !== null && ponto === null };
}

/** Hoje (AAAA-MM-DD) no horário local da operação. */
export const today = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
