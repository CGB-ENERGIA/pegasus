import { useEffect, useState, type FormEvent } from "react";
import { formatEventTime } from "../../format";
import { ORIENTATION_KEY, loadOrientations, type OrientationNote } from "../../map/insights";

type Payload = { notes?: OrientationNote[]; saved?: number; error?: string } | null;

async function request(url: string, body?: unknown): Promise<NonNullable<Payload>> {
  const response = await fetch(url, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const payload = (await response.json().catch(() => null)) as Payload;
  if (!response.ok || !payload) throw new Error(payload?.error || "Não foi possível falar com o servidor.");
  return payload;
}
const post = (body: unknown) => request("/api/orientacoes", body);

let moving: Promise<void> | null = null;
/** Leva para o servidor, uma vez, as notas que só este navegador tinha. Elas só saem daqui depois de gravadas lá. */
function moveOldNotes(): Promise<void> {
  moving ??= (async () => {
    const old = loadOrientations();
    if (!old.length) return;
    await post({ importar: old });
    localStorage.removeItem(ORIENTATION_KEY);
  })().catch(() => {
    // Sem servidor agora: as notas continuam guardadas aqui, e a próxima abertura tenta de novo.
    moving = null;
  });
  return moving;
}

/** O que foi combinado com a equipe. Todos que entram no Pegasus veem. */
export function Orientation({ plate, slice }: { plate: string; slice: string }) {
  const [notes, setNotes] = useState<OrientationNote[] | "loading" | "failed">("loading");
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setNotes("loading");
    void moveOldNotes()
      .then(() => request(`/api/orientacoes?placa=${encodeURIComponent(plate)}`))
      .then(({ notes: found }) => {
        if (!cancelled) setNotes(found ?? []);
      })
      .catch(() => {
        if (!cancelled) setNotes("failed");
      });
    return () => {
      cancelled = true;
    };
  }, [plate, attempt]);

  const send = async (body: object, done: () => void) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const { notes: next } = await post({ placa: plate, ...body });
      setNotes(next ?? []);
      done();
    } catch (reason) {
      // O texto continua no campo: nada do que foi escrito se perde.
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar.");
    } finally {
      setSaving(false);
    }
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    const note = draft.trim();
    if (note) void send({ nota: note, origem: slice }, () => setDraft(""));
  };
  const remove = (id: string) => {
    if (sure === id) void send({ apagar: id }, () => setSure(null));
    else setSure(id);
  };

  return (
    <form className="alerts-note" onSubmit={save}>
      <label>
        <span>Orientação para a equipe, visível para todos</span>
        <textarea rows={2} maxLength={1000} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="O que foi combinado ou justificado" />
      </label>
      {draft.trim() ? <button type="submit" className="compact-button" disabled={saving}>{saving ? "Salvando…" : "Salvar orientação"}</button> : null}
      {error ? <p className="alerts-note__state" role="alert">{error}</p> : null}
      {notes === "loading" ? (
        <p className="alerts-note__state">Buscando as orientações…</p>
      ) : notes === "failed" ? (
        <p className="alerts-note__state" role="alert">Não foi possível buscar as orientações. <button type="button" className="compact-button" onClick={() => setAttempt((count) => count + 1)}>Tentar de novo</button></p>
      ) : notes.length ? (
        <ul>
          {notes.map((note) => (
            <li key={note.id}>
              <span>
                <time dateTime={new Date(note.createdAt).toISOString()}>{formatEventTime(note.createdAt)}</time>
                <button type="button" className={sure === note.id ? "is-sure" : undefined} disabled={saving} onClick={() => remove(note.id)} onBlur={() => setSure(null)}>
                  {sure === note.id ? "Apagar para todos?" : "Apagar"}
                </button>
              </span>
              <p>{note.note}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </form>
  );
}
