import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";

/**
 * Armazenamento de dados do Pegasus (histórico, caches, planilhas, status).
 * Localmente grava em `data/` (ou `PEGASUS_DATA_DIR`); no Vercel grava num Blob **privado**,
 * escolhido quando há credencial do Blob no ambiente. As chaves são caminhos como
 * `history/2026-12-14.json`.
 */

export interface StoredInfo {
  key: string;
  size: number;
  /** Instante da última gravação, em ms. */
  updatedAt: number;
  /** Muda a cada gravação; serve para saber se algo mudou sem ler o conteúdo. */
  etag: string;
}

export interface Store {
  kind: "fs" | "blob";
  getBytes(key: string): Promise<Uint8Array | null>;
  putBytes(key: string, data: Uint8Array, contentType?: string): Promise<void>;
  list(prefix: string): Promise<StoredInfo[]>;
  stat(key: string): Promise<StoredInfo | null>;
  del(key: string): Promise<void>;
}

function assertKey(key: string) {
  if (!key || key.startsWith("/") || key.includes("..") || key.includes("\\")) {
    throw new Error(`Chave de armazenamento inválida: ${key}`);
  }
}

export function createFsStore(root: string): Store {
  const pathOf = (key: string) => {
    assertKey(key);
    return join(root, ...key.split("/"));
  };
  const infoOf = (key: string, path: string): StoredInfo => {
    const info = statSync(path);
    return { key, size: info.size, updatedAt: Math.round(info.mtimeMs), etag: `${info.size}:${Math.round(info.mtimeMs)}` };
  };

  function walk(directory: string, base: string, out: StoredInfo[]) {
    if (!existsSync(directory)) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const full = join(directory, entry.name);
      if (entry.isDirectory()) walk(full, `${base}${entry.name}/`, out);
      else if (!entry.name.endsWith(".tmp")) out.push(infoOf(`${base}${entry.name}`, full));
    }
  }

  return {
    kind: "fs",
    async getBytes(key) {
      const path = pathOf(key);
      try {
        return new Uint8Array(readFileSync(path));
      } catch {
        return null;
      }
    },
    async putBytes(key, data) {
      const path = pathOf(key);
      mkdirSync(dirname(path), { recursive: true });
      const temp = `${path}.tmp`;
      writeFileSync(temp, data);
      renameSync(temp, path);
    },
    async list(prefix) {
      const out: StoredInfo[] = [];
      const slash = prefix.lastIndexOf("/");
      const folder = slash >= 0 ? prefix.slice(0, slash + 1) : "";
      walk(folder ? pathOf(folder.slice(0, -1)) : root, folder, out);
      return out.filter((item) => item.key.startsWith(prefix)).sort((a, b) => a.key.localeCompare(b.key));
    },
    async stat(key) {
      const path = pathOf(key);
      try {
        return infoOf(key, path);
      } catch {
        return null;
      }
    },
    async del(key) {
      rmSync(pathOf(key), { force: true });
    }
  };
}

export function createBlobStore(): Store {
  // Importado sob demanda: só o modo Vercel precisa do SDK.
  const sdk = () => import("@vercel/blob");

  return {
    kind: "blob",
    async getBytes(key) {
      assertKey(key);
      const { get } = await sdk();
      const result = await get(key, { access: "private", useCache: false });
      if (!result || result.statusCode !== 200 || !result.stream) return null;
      return new Uint8Array(await new Response(result.stream).arrayBuffer());
    },
    async putBytes(key, data, contentType) {
      assertKey(key);
      const { put } = await sdk();
      await put(key, Buffer.from(data), {
        access: "private",
        allowOverwrite: true,
        addRandomSuffix: false,
        contentType: contentType ?? (key.endsWith(".json") ? "application/json" : "application/octet-stream"),
        cacheControlMaxAge: 60
      });
    },
    async list(prefix) {
      const { list } = await sdk();
      const out: StoredInfo[] = [];
      let cursor: string | undefined;
      do {
        const page = await list({ prefix, cursor, limit: 1000 });
        for (const blob of page.blobs) {
          out.push({
            key: blob.pathname,
            size: blob.size,
            updatedAt: blob.uploadedAt.getTime(),
            etag: blob.etag
          });
        }
        cursor = page.hasMore ? page.cursor : undefined;
      } while (cursor);
      return out.sort((a, b) => a.key.localeCompare(b.key));
    },
    async stat(key) {
      assertKey(key);
      const { head } = await sdk();
      try {
        const info = await head(key);
        return { key, size: info.size, updatedAt: info.uploadedAt.getTime(), etag: info.etag };
      } catch {
        return null;
      }
    },
    async del(key) {
      assertKey(key);
      const { del } = await sdk();
      await del(key);
    }
  };
}

/** Está rodando no Vercel? */
export const onVercel = Boolean(process.env.VERCEL);

function hasBlobCredentials() {
  return Boolean(
    process.env.BLOB_READ_WRITE_TOKEN || (process.env.BLOB_STORE_ID && process.env.VERCEL_OIDC_TOKEN)
  );
}

function chooseStore(): Store {
  if (process.env.PEGASUS_STORAGE === "fs") {
    return createFsStore(process.env.PEGASUS_DATA_DIR ?? resolve(import.meta.dir, "../data"));
  }
  if (hasBlobCredentials()) return createBlobStore();
  if (onVercel) {
    // No Vercel o disco é descartável: sem o Blob configurado nada seria guardado.
    const fail = async () => {
      throw new Error("Armazenamento não configurado: crie o Blob privado e conecte ao projeto.");
    };
    return { kind: "blob", getBytes: fail, putBytes: fail, list: fail, stat: fail, del: fail };
  }
  return createFsStore(process.env.PEGASUS_DATA_DIR ?? resolve(import.meta.dir, "../data"));
}

export const store: Store = chooseStore();

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export async function getText(key: string) {
  const bytes = await store.getBytes(key);
  return bytes ? decoder.decode(bytes) : null;
}

export async function putText(key: string, text: string, contentType = "text/plain") {
  await store.putBytes(key, encoder.encode(text), contentType);
}

export async function getJson<T>(key: string): Promise<T | null> {
  try {
    const text = await getText(key);
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
}

export async function putJson(key: string, value: unknown) {
  await putText(key, JSON.stringify(value), "application/json");
}

export { sep as pathSeparator };
