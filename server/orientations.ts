import { plateKey } from "../src/map/checklist";
import type { OrientationNote } from "../src/map/insights";
import { store as defaultStore, type Store } from "./storage";

/**
 * O que foi combinado com cada equipe, escrito nos alertas. Um arquivo por nota: assim duas pessoas escrevendo ao mesmo
 * tempo, em instâncias diferentes do servidor, não gravam uma por cima da outra.
 */
const FOLDER = "orientacoes/";
const MAX_LENGTH = 1000;
/** As que a tela mostra por carro; as mais antigas continuam guardadas. */
const MAX_SHOWN = 30;
const MAX_IMPORT = 200;
const ID = /^\d{13}-[0-9a-f]{12}$/;

/** O pedido está errado, e a mensagem diz o quê; qualquer outro erro é do armazenamento. */
export class InvalidOrientation extends Error {}

interface Deps {
  store?: Store;
  now?: number;
}

function folderOf(rawPlate: unknown): { plate: string; folder: string } {
  const plate = typeof rawPlate === "string" ? plateKey(rawPlate) : "";
  if (!/^[A-Z0-9]{3,10}$/.test(plate) || (typeof rawPlate === "string" && /[./\\]/.test(rawPlate))) throw new InvalidOrientation("Informe a placa do veículo.");
  return { plate, folder: `${FOLDER}${plate}/` };
}

/** Do texto e da hora: gravar de novo a mesma nota cai no mesmo arquivo. */
async function idOf(createdAt: number, note: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(note));
  return `${createdAt}-${Array.from(new Uint8Array(digest).slice(0, 6), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

async function write(input: { plate: unknown; note: unknown; slice: unknown; createdAt: number }, store: Store): Promise<OrientationNote> {
  const { plate, folder } = folderOf(input.plate);
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (!note) throw new InvalidOrientation("Escreva a orientação.");
  if (note.length > MAX_LENGTH) throw new InvalidOrientation(`A orientação passa de ${MAX_LENGTH} caracteres.`);
  const saved: OrientationNote = {
    id: await idOf(input.createdAt, note),
    plate,
    slice: typeof input.slice === "string" ? input.slice.slice(0, 40) : "todos",
    note,
    createdAt: input.createdAt
  };
  await store.putBytes(`${folder}${saved.id}.json`, new TextEncoder().encode(JSON.stringify(saved)), "application/json");
  return saved;
}

export const addOrientation = ({ plate, note, slice }: { plate: unknown; note: unknown; slice: unknown }, { store = defaultStore, now = Date.now() }: Deps = {}) =>
  write({ plate, note, slice, createdAt: now }, store);

/** As notas que estavam no navegador de alguém, com a data em que foram escritas. Devolve quantas valeram. */
export async function importOrientations(items: unknown, { store = defaultStore, now = Date.now() }: Deps = {}): Promise<number> {
  let saved = 0;
  for (const item of Array.isArray(items) ? (items as unknown[]).slice(0, MAX_IMPORT) : []) {
    if (!item || typeof item !== "object") continue;
    const { plate, note, slice, createdAt } = item as Record<string, unknown>;
    const at = typeof createdAt === "number" && createdAt > 1_600_000_000_000 ? Math.min(Math.round(createdAt), now) : now;
    // Nota sem placa ou vazia não tem onde aparecer: fica para trás, sem impedir as outras. Falha ao gravar é erro.
    if (typeof note !== "string" || !note.trim() || typeof plate !== "string" || !plateKey(plate)) continue;
    await write({ plate, note: note.trim().slice(0, MAX_LENGTH), slice, createdAt: at }, store);
    saved += 1;
  }
  return saved;
}

/** As orientações de um carro, da mais nova à mais antiga. Falha de leitura é erro: ninguém pode ler como "não há nenhuma". */
export async function listOrientations(rawPlate: unknown, { store = defaultStore }: Deps = {}): Promise<OrientationNote[]> {
  const { folder } = folderOf(rawPlate);
  const files = (await store.list(folder)).slice(-MAX_SHOWN);
  const notes = await Promise.all(
    files.map(async ({ key }) => {
      const bytes = await store.getBytes(key);
      return bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as OrientationNote) : null;
    })
  );
  return notes.filter((note): note is OrientationNote => note !== null).sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
}

export async function removeOrientation(rawPlate: unknown, id: unknown, { store = defaultStore }: Deps = {}): Promise<void> {
  const { folder } = folderOf(rawPlate);
  if (typeof id !== "string" || !ID.test(id)) throw new InvalidOrientation("Orientação inválida.");
  await store.del(`${folder}${id}.json`);
}
