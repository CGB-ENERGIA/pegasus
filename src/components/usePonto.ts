import { useEffect, useState } from "react";
import type { PessoasResultado, PontoResultado } from "../../server/gerenciador";

const FAILED = { ok: false, motivo: "indisponivel" } as const;

/** Ponto da equipe no período, do Gerenciador de Equipes (só totais por dia). Falhar só tira a linha do ponto. */
export const usePonto = (prefix: string, from: string | undefined, to: string | undefined) => useGerenciador<PontoResultado>("ponto-equipe", prefix, from, to);

/** Hora extra de cada pessoa; só busca com `enabled`, para os nomes não circularem sem necessidade. */
export const usePontoPessoas = (enabled: boolean, prefix: string, from: string | undefined, to: string | undefined) =>
  useGerenciador<PessoasResultado>("ponto-pessoas", enabled ? prefix : "", from, to);

function useGerenciador<T extends PontoResultado | PessoasResultado>(route: "ponto-equipe" | "ponto-pessoas", prefix: string, from: string | undefined, to: string | undefined) {
  const key = prefix && from && to ? `${route}?prefixo=${encodeURIComponent(prefix)}&de=${from}&ate=${to}` : null;
  const [loaded, setLoaded] = useState<{ key: string; result: T } | null>(null);
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    fetch(`/api/${key}`)
      .then((response): Promise<T> | T => {
        if (response.ok) return response.json() as Promise<T>;
        // 400: o prefixo não tem forma de equipe. Não há ponto a buscar, e não é uma falha.
        return (response.status === 400 ? { ok: false, motivo: "nao-configurado" } : FAILED) as T;
      })
      .catch(() => FAILED as T)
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
