import { isPlate, plateKey } from "../src/map/checklist";
import { documentName, type CareSource, type DocumentFile } from "../src/map/fleet-care";
import { createFleetReader, type FleetSettings, type Fetcher } from "./fleet-reader";

/**
 * Arquivos dos documentos de um carro, do CGB Frota, por uma função só de leitura (`pegasus_frota_documentos`).
 * O endereço do arquivo é permanente e abre sem senha: fica só no servidor, que busca e entrega a quem está logado.
 */
export type CarDocument = CareSource["documents"][number] & { file: DocumentFile; url: string };
export interface DocumentSource {
  /** null = o CGB Frota não respondeu ou ainda não tem a função. */
  of(plate: string): Promise<CarDocument[] | null>;
  open(url: string): Promise<Response>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Os formatos que o navegador mostra. O resto (Word, Excel, HEIC) só dá para baixar. */
const VIEWABLE: Record<string, { view: "pdf" | "image"; mime: string }> = {
  pdf: { view: "pdf", mime: "application/pdf" },
  jpg: { view: "image", mime: "image/jpeg" },
  jpeg: { view: "image", mime: "image/jpeg" },
  png: { view: "image", mime: "image/png" },
  webp: { view: "image", mime: "image/webp" }
};
const CACHE_MS = 60_000;
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const extensionIn = (name: string) => /\.([a-z0-9]{2,5})$/i.exec(name)?.[1].toLowerCase() ?? "";

function documentUrl(value: unknown): URL | null {
  try {
    const url = new URL(text(value));
    return url.protocol === "https:" && !url.username && !url.password && url.pathname.includes("/documentos/") ? url : null;
  } catch {
    return null;
  }
}
const extensionOf = (name: string, url: string) => extensionIn(name) || extensionIn(new URL(url).pathname);

export function parseDocuments(payload: unknown): CarDocument[] {
  return (Array.isArray(payload) ? payload : []).flatMap((item: unknown) => {
    const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const url = documentUrl(row.arquivo)?.href;
    const id = text(row.id);
    if (!url || !UUID.test(id)) return [];
    const [name, due] = [text(row.nome), text(row.vencimento)];
    return [{
      type: text(row.tipo),
      title: text(row.titulo),
      due: /^\d{4}-\d{2}-\d{2}/.test(due) ? due.slice(0, 10) : null,
      created: text(row.criado),
      file: { id, name, size: Number(row.tamanho) || 0, view: VIEWABLE[extensionOf(name, url)]?.view ?? null },
      url
    }];
  });
}

export function createDocumentSource(settings?: () => FleetSettings, fetcher: Fetcher = (url, init) => fetch(url, init), now?: () => number): DocumentSource {
  const readers = new Map<string, () => Promise<CarDocument[] | null>>();
  return {
    async of(plate) {
      const key = plateKey(plate);
      if (!isPlate(key)) return null;
      let read = readers.get(key);
      if (!read) {
        if (readers.size >= 300) readers.clear();
        read = createFleetReader({ fn: "pegasus_frota_documentos", args: () => ({ p_placa: key }), parse: parseDocuments, cacheMs: CACHE_MS, timeoutMs: 15_000 }, settings, fetcher, now);
        readers.set(key, read);
      }
      return read();
    },
    open: (url) => fetcher(url, { redirect: "error", signal: AbortSignal.timeout(60_000) })
  };
}

const problem = (error: string, status: number) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/** O arquivo em si, para ver na janela ou baixar. */
export async function documentFile(source: DocumentSource, plate: string, id: string, download: boolean): Promise<Response> {
  const documents = await source.of(plate);
  if (!documents) return problem("O CGB Frota não respondeu agora. Tente de novo.", 502);
  const found = documents.find((item) => item.file.id === id);
  if (!found) return problem("Esse documento não está mais no CGB Frota.", 404);
  let upstream: Response;
  try {
    upstream = await source.open(found.url);
  } catch {
    return problem("Não foi possível buscar o arquivo agora. Tente de novo.", 502);
  }
  if (!upstream.ok) return upstream.status === 404 ? problem("O arquivo não está mais no CGB Frota.", 404) : problem("Não foi possível buscar o arquivo agora. Tente de novo.", 502);

  const extension = extensionOf(found.file.name, found.url);
  const known = VIEWABLE[extension];
  const label = documentName(found.type, found.title).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
  const name = `${plateKey(plate)} - ${label || "documento"}${extension ? `.${extension}` : ""}`;
  const plain = name.normalize("NFD").replace(/[^\x20-\x7e]/g, "");
  return new Response(upstream.body, {
    headers: {
      "Content-Type": known?.mime ?? "application/octet-stream",
      "Content-Disposition": `${known && !download ? "inline" : "attachment"}; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store"
    }
  });
}

export const documentSource = createDocumentSource();
