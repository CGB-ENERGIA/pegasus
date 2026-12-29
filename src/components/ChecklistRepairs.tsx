import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, ClipboardList, X } from "lucide-react";
import { oneLine, repairsLine, type ChecklistRepair } from "../map/checklist-repairs";
import { ChecklistModal } from "./Checklist";
import { shortDay } from "./DayCell";

const clock = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" });
const dayOf = (at: number) => new Date(at - 3 * 3600_000).toISOString().slice(0, 10);

/** Primeiro o que dá para resolver já: alguém avisou e ninguém viu. */
const GROUPS = [
  { id: "written", title: "Escreveu um problema, mas marcou tudo conforme" },
  { id: "silent", title: "Nenhum aviso" },
  { id: "flagged", title: "Marcou item não conforme" }
] as const;

export function RepairList({ repairs, onOpen }: { repairs: readonly ChecklistRepair[]; onOpen: (repair: ChecklistRepair) => void }) {
  return GROUPS.map(({ id, title }) => {
    const items = repairs.filter((item) => item.warning === id);
    if (!items.length) return null;
    return (
      <section key={id} className="checklist-repairs__group">
        <h3>{title} <span>{items.length}</span></h3>
        <ul>
          {items.map((item) => (
            <li key={`${item.plate}-${item.from}-${item.os}`}>
              <div>
                <strong>{item.prefix}</strong>
                <small>{[item.prefix === item.plate ? "" : item.plate, item.supervisor || "sem supervisor no cadastro"].filter(Boolean).join(" · ")}</small>
              </div>
              <div>
                <span>{item.reason ? oneLine(item.reason) : "Motivo não informado"}</span>
                <small>Entrou na oficina em {shortDay(dayOf(item.from))} às {clock.format(item.from)}</small>
                {item.text ? <q>{item.text}</q> : null}
              </div>
              <button type="button" onClick={() => onOpen(item)} title="Abrir o checklist" aria-label={`Abrir o checklist de ${item.prefix}, ${shortDay(item.checklist.day)}`}>
                <ClipboardList size={15} aria-hidden="true" />
                {shortDay(item.checklist.day)}
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  });
}

function RepairsModal({ repairs, days, failed, onClose }: { repairs: readonly ChecklistRepair[]; days: number; failed: number; onClose: () => void }) {
  const [opened, setOpened] = useState<ChecklistRepair | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const from = useRef<Element | null>(null);

  useEffect(() => {
    const opener = document.activeElement;
    closeRef.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);
  useEffect(() => {
    // Com um checklist aberto por cima, o Esc é dele.
    if (opened) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [opened, onClose]);

  const closeChecklist = useCallback(() => {
    setOpened(null);
    if (from.current instanceof HTMLElement) from.current.focus();
  }, []);

  return (
    <>
      {createPortal(
        <div className="checklist-modal" onClick={(event) => event.target === event.currentTarget && onClose()}>
          <div className="checklist-modal__panel checklist-repairs" role="dialog" aria-modal="true" aria-label="Oficina e checklist">
            <header>
              <div>
                <h2>Oficina e checklist · {days} dias</h2>
                <p>
                  O que diziam os checklists dos 3 dias antes da entrada. O defeito pode ter aparecido depois da inspeção. Ficam de fora as revisões e quem não tinha checklist nesses dias.
                  {failed ? ` ${failed} ${failed === 1 ? "ida não pôde ser conferida" : "idas não puderam ser conferidas"} agora.` : ""}
                </p>
              </div>
              <button ref={closeRef} type="button" onClick={onClose} aria-label="Fechar">
                <X size={18} aria-hidden="true" />
              </button>
            </header>
            <div className="checklist-modal__body">
              <RepairList
                repairs={repairs}
                onOpen={(repair) => {
                  from.current = document.activeElement;
                  setOpened(repair);
                }}
              />
            </div>
          </div>
        </div>,
        document.body
      )}
      {opened ? <ChecklistModal id={opened.checklist.id} plate={opened.plate} onClose={closeChecklist} /> : null}
    </>
  );
}

/** Uma linha na página; a lista fica na janela. */
export function ChecklistRepairsLine({ repairs, days, failed }: { repairs: readonly ChecklistRepair[]; days: number; failed: number }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const line = repairsLine(repairs);
  if (!line) return null;
  return (
    <>
      <button type="button" className="checklists__repairs" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span>
          Em {days} dias, <strong>{line.main.charAt(0).toLowerCase() + line.main.slice(1)}</strong>.{line.rest ? ` ${line.rest}` : ""}
        </span>
        <ChevronRight size={16} aria-hidden="true" />
      </button>
      {open ? <RepairsModal repairs={repairs} days={days} failed={failed} onClose={close} /> : null}
    </>
  );
}
