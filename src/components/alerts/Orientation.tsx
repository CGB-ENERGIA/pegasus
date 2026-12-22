import { useState } from "react";
import { formatEventTime } from "../../format";
import { ORIENTATION_KEY, loadOrientations, type OrientationNote } from "../../map/insights";
import { plateKey } from "../../map/checklist";

/** O que foi combinado com a equipe. Fica guardado neste navegador. */
export function Orientation({ vehicleId, plate, slice }: { vehicleId: string; plate: string; slice: string }) {
  const [notes, setNotes] = useState<OrientationNote[]>(loadOrientations);
  const [draft, setDraft] = useState("");
  // Pela placa: o mesmo carro tem um id ao vivo e outro no histórico.
  const own = notes.filter((note) => plateKey(note.plate) === plateKey(plate)).sort((a, b) => b.createdAt - a.createdAt);

  const save = () => {
    const note = draft.trim();
    if (!note) return;
    const next = [{ id: `${vehicleId}-${Date.now()}`, vehicleId, plate, slice, note, createdAt: Date.now() }, ...loadOrientations()].slice(0, 200);
    setNotes(next);
    setDraft("");
    try {
      localStorage.setItem(ORIENTATION_KEY, JSON.stringify(next));
    } catch {
      // Sem armazenamento: a nota vale só enquanto a página está aberta.
    }
  };

  return (
    <form className="alerts-note" onSubmit={(event) => { event.preventDefault(); save(); }}>
      <label>
        <span>Orientação para a equipe</span>
        <textarea rows={2} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="O que foi combinado ou justificado" />
      </label>
      {draft.trim() ? <button type="submit" className="compact-button">Salvar orientação</button> : null}
      {own.length ? (
        <ul>
          {own.map((note) => <li key={note.id}><time dateTime={new Date(note.createdAt).toISOString()}>{formatEventTime(note.createdAt)}</time>{note.note}</li>)}
        </ul>
      ) : null}
    </form>
  );
}
