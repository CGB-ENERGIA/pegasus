/** Arquivos dos dias do histórico na memória: baixa vários ao mesmo tempo e só relê o que mudou. */
export interface DayInfo {
  key: string;
  etag: string;
}

/** Bastante para não esperar a rede à toa; pouco para não abrir dezenas de conexões de uma vez. */
const AT_ONCE = 10;

/** `read` lança erro quando não conseguiu baixar; null é arquivo lido que não serve (versão antiga). */
export function createDayFiles<T>(read: (key: string) => Promise<T | null>, atOnce = AT_ONCE) {
  let kept = new Map<string, { etag: string; value: T | null }>();

  return async (infos: readonly DayInfo[]): Promise<{ files: Array<T | null>; missing: string[] }> => {
    const next = new Map<string, { etag: string; value: T | null }>();
    const todo: DayInfo[] = [];
    for (const info of infos) {
      const known = kept.get(info.key);
      if (known?.etag === info.etag) next.set(info.key, known);
      else todo.push(info);
    }
    let index = 0;
    const worker = async () => {
      while (index < todo.length) {
        const { key, etag } = todo[index++];
        try {
          next.set(key, { etag, value: await read(key).catch(() => read(key)) });
        } catch {
          // Fica de fora e é relido na próxima vez.
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(atOnce, todo.length) }, worker));
    kept = next;
    return { files: infos.map(({ key }) => next.get(key)?.value ?? null), missing: infos.filter(({ key }) => !next.has(key)).map(({ key }) => key) };
  };
}
