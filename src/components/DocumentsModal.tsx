import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, ExternalLink, FileText, X } from "lucide-react";
import { dueText, labelOf, type VehicleCare } from "../map/fleet-care";
import "./documents-modal.css";

type Documents = VehicleCare["documents"];
type Item = Documents[number];

export const DOCUMENT_TONE = { expired: "is-bad", soon: "is-warn", valid: "is-ok", noDue: "is-ok" } as const;
const fullDay = (day: string) => day.split("-").reverse().join("/");
const dueLine = (item: Item, today: string) => (!item.due ? "sem validade" : item.state === "valid" ? `válido até ${fullDay(item.due)}` : `${dueText(item.due, today)}, ${fullDay(item.due)}`);
const sizeText = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`);
const fileUrl = (plate: string, id: string, download = false) => `/api/frota-documentos/arquivo?placa=${encodeURIComponent(plate)}&id=${encodeURIComponent(id)}${download ? "&baixar=1" : ""}`;

/** Os documentos do carro: a lista de um lado, o arquivo aberto do outro. */
export function DocumentsModal({ plate, care, today, onClose }: { plate: string; care: VehicleCare; today: string; onClose: () => void }) {
  // Enquanto os arquivos não chegam (ou se não chegarem), vale a lista que já estava na tela.
  const [files, setFiles] = useState<Documents | "loading" | null>("loading");
  const [chosen, setChosen] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/frota-documentos?placa=${encodeURIComponent(plate)}`)
      .then(async (response) => (response.ok ? ((await response.json()) as { documents: Documents | null }).documents : null))
      .catch(() => null)
      .then((documents) => {
        if (!cancelled) setFiles(documents);
      });
    return () => {
      cancelled = true;
    };
  }, [plate]);

  useEffect(() => {
    const opener = document.activeElement;
    closeRef.current?.focus();
    // Esta janela abre por cima do resumo: o Esc fecha só ela.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [onClose]);

  const documents = files && files !== "loading" ? files : care.documents;
  const selected = documents[Math.min(chosen, documents.length - 1)];

  return createPortal(
    <div className="documents-modal" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="documents-modal__panel" role="dialog" aria-modal="true" aria-label={`Documentos ${plate}`}>
        <header>
          <div>
            <h2>Documentos · {plate}</h2>
            {care.missing.length ? <p>Falta enviar: {care.missing.join(", ")}.</p> : null}
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Fechar documentos">
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="documents-modal__body">
          <ul className="documents-list">
            {documents.map((item, index) => (
              <li key={item.file?.id ?? `${item.label}-${item.due}-${index}`} className={DOCUMENT_TONE[item.state]}>
                <button type="button" aria-pressed={item === selected} onClick={() => setChosen(index)}>
                  <i aria-hidden="true" />
                  <span>
                    <strong>{labelOf(item)}</strong>
                    <small>{dueLine(item, today)}</small>
                  </span>
                </button>
                {item.file ? (
                  <a href={fileUrl(plate, item.file.id, true)} download aria-label={`Baixar ${labelOf(item)}`} title="Baixar">
                    <Download size={16} aria-hidden="true" />
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
          <section className="documents-view" aria-label="Documento aberto" aria-live="polite">
            {files === "loading" ? (
              <p>Buscando os arquivos no CGB Frota…</p>
            ) : !files ? (
              <p>Não foi possível buscar os arquivos no CGB Frota agora. Feche e abra de novo para tentar outra vez.</p>
            ) : !selected?.file ? (
              <p>Esse carro não tem mais documentos no CGB Frota.</p>
            ) : (
              <Preview key={selected.file.id} plate={plate} item={selected} file={selected.file} />
            )}
          </section>
        </div>
      </div>
    </div>,
    document.body
  );
}

function Preview({ plate, item, file }: { plate: string; item: Item; file: NonNullable<Item["file"]> }) {
  const [state, setState] = useState<{ url: string } | { error: string } | null>(null);
  const name = labelOf(item);

  useEffect(() => {
    if (!file.view) return;
    const request = new AbortController();
    let url = "";
    fetch(fileUrl(plate, file.id), { signal: request.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(((await response.json().catch(() => null)) as { error?: string } | null)?.error);
        url = URL.createObjectURL(await response.blob());
        if (request.signal.aborted) URL.revokeObjectURL(url);
        else setState({ url });
      })
      .catch((reason: unknown) => {
        if (!request.signal.aborted) setState({ error: (reason instanceof Error && !(reason instanceof TypeError) && reason.message) || "Não foi possível abrir o arquivo agora. Tente de novo." });
      });
    return () => {
      request.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [plate, file.id, file.view]);

  return (
    <>
      <div className="documents-view__bar">
        <p>
          <strong>{name}</strong>
          <small title={file.name}>{[file.name, file.size ? sizeText(file.size) : ""].filter(Boolean).join(" · ")}</small>
        </p>
        {file.view ? (
          <a href={fileUrl(plate, file.id)} target="_blank" rel="noreferrer">
            <ExternalLink size={15} aria-hidden="true" />Abrir em outra aba
          </a>
        ) : null}
        <a href={fileUrl(plate, file.id, true)} download>
          <Download size={15} aria-hidden="true" />Baixar
        </a>
      </div>
      <div className="documents-view__file">
        {!file.view ? (
          <p><FileText size={28} aria-hidden="true" />Este formato não abre no navegador. Baixe para ver.</p>
        ) : !state ? (
          <p>Abrindo o arquivo…</p>
        ) : "error" in state ? (
          <p>{state.error}</p>
        ) : file.view === "pdf" ? (
          <iframe src={`${state.url}#navpanes=0`} title={`${name}, ${plate}`} />
        ) : (
          <img src={state.url} alt={`${name}, ${plate}`} />
        )}
      </div>
    </>
  );
}
