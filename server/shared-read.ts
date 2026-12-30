/** Leitura do armazenamento compartilhada: quem chega junto espera a mesma, e ela vale por um prazo curto. */
export function createSharedRead<T>(read: (key: string) => Promise<T>, ttlMs: number | (() => number), now: () => number = Date.now) {
  const kept = new Map<string, { at: number; value: Promise<T> }>();
  const ttl = typeof ttlMs === "function" ? ttlMs : () => ttlMs;
  return {
    get(key: string): Promise<T> {
      const known = kept.get(key);
      if (known && now() - known.at < ttl()) return known.value;
      if (kept.size > 200) for (const [each, { at }] of kept) if (now() - at >= ttl()) kept.delete(each);
      const entry = { at: now(), value: read(key) };
      kept.set(key, entry);
      // Falha não fica guardada: a próxima tentativa lê de novo.
      entry.value.catch(() => {
        if (kept.get(key) === entry) kept.delete(key);
      });
      return entry.value;
    },
    clear: () => kept.clear()
  };
}
