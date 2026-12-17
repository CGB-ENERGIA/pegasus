import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, X } from "lucide-react";
import schemas from "../data/checklist-itens.json";
import {
  checklistAnswers,
  checklistBadge,
  plateKey,
  type ChecklistAnswer,
  type ChecklistDay,
  type ChecklistDetail,
  type ChecklistMark
} from "../map/checklist";
import "./checklist.css";

const FLEET_URL = "https://cgb-frota.vercel.app/gerenciar/checklists/resultados";

type Schema = { nome: string; grupos: Array<{ titulo: string; itens: Array<{ id: string; label: string; imperativo?: boolean }> }> };

/** Checklists do dia mostrado; null enquanto carrega, se falhar ou se a integração não está configurada. */
export function useChecklistDay(day: string): ChecklistDay | null {
  const [value, setValue] = useState<ChecklistDay | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetch(`/api/checklists?day=${day}`)
        .then(async (response) => (response.ok ? ((await response.json()) as ChecklistDay) : null))
        .then((payload) => {
          if (!cancelled && payload) setValue(payload);
        })
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [day]);
  return value?.configured && value.day === day ? value : null;
}

export const markOf = (checklists: ChecklistDay | null, plate: string): ChecklistMark | undefined => checklists?.plates[plateKey(plate)];

/** Selo pequeno para listas: só o símbolo, com o texto na dica. */
export function ChecklistDot({ checklists, plate, moved }: { checklists: ChecklistDay | null; plate: string; moved: boolean }) {
  if (!checklists) return null;
  const badge = checklistBadge(markOf(checklists, plate), moved);
  return (
    <span className="checklist-dot" role="img" aria-label={badge.text} title={badge.text}>
      {badge.emoji}
    </span>
  );
}

/** Selo do card do veículo; quando há checklist, abre ele por dentro. */
export function ChecklistButton({ checklists, plate, moved }: { checklists: ChecklistDay | null; plate: string; moved: boolean }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  if (!checklists) return null;
  const mark = markOf(checklists, plate);
  const badge = checklistBadge(mark, moved);
  const className = `checklist-badge is-${badge.tone}`;
  if (!mark || mark.status === "justified") {
    return (
      <span className={className}>
        <span aria-hidden="true">{badge.emoji}</span>
        {badge.text}
      </span>
    );
  }
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} title="Ver o checklist">
        <span aria-hidden="true">{badge.emoji}</span>
        {badge.text}
        <span className="checklist-badge__open">ver</span>
      </button>
      {open && <ChecklistModal id={mark.id} plate={plate} onClose={close} />}
    </>
  );
}

const ANSWERS: Record<string, string> = { c: "C", nc: "NC", na: "N/A" };
const FIELDS: Array<[string, string]> = [
  ["prefixo", "Prefixo"],
  ["marca_modelo", "Modelo"],
  ["km_atual", "Km atual"],
  ["localidade", "Localidade"],
  ["processo", "Processo"]
];

function Item({ item }: { item: ChecklistAnswer }) {
  return (
    <li className={`checklist-item is-${item.answer}`}>
      <span className="checklist-item__label">
        {item.imperative && <span role="img" aria-label="Item impeditivo">🚫 </span>}
        {item.label}
        {item.note && <small>{item.note}</small>}
      </span>
      <b>{ANSWERS[item.answer] ?? item.answer}</b>
    </li>
  );
}

function ChecklistModal({ id, plate, onClose }: { id: string; plate: string; onClose: () => void }) {
  const [detail, setDetail] = useState<ChecklistDetail | null>(null);
  const [error, setError] = useState("");
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/checklists/detalhe?id=${encodeURIComponent(id)}`)
      .then(async (response) => {
        if (!response.ok) throw new Error(response.status === 404 ? "Esse checklist não está mais no sistema de frota." : "Não foi possível abrir o checklist agora.");
        const payload = (await response.json()) as ChecklistDetail;
        if (!cancelled) setDetail(payload);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Não foi possível abrir o checklist agora.");
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const schema = detail ? (schemas as Record<string, Schema>)[detail.tipo] : undefined;
  const answers = detail ? checklistAnswers(detail.respostas, detail.observacoes, schema) : null;
  const vehicle = detail?.dados_veiculo ?? {};
  const photos = (detail?.evidencia_urls ?? []).filter((url) => /^https:\/\//.test(url));
  const sent = detail ? new Date(detail.created_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Fortaleza" }) : "";

  return createPortal(
    <div className="checklist-modal" onClick={onClose}>
      <div className="checklist-modal__panel" role="dialog" aria-modal="true" aria-label={`Checklist ${plate}`} onClick={(event) => event.stopPropagation()}>
        <header>
          <div>
            <h2>{schema?.nome ?? "Checklist"} · {plate}</h2>
            {detail && (
              <p>
                {detail.nome_operador} · Mat. {detail.matricula} · enviado em {sent}
              </p>
            )}
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Fechar checklist">
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="checklist-modal__body">
          {error && <p className="checklist-modal__state">{error}</p>}
          {!error && !detail && <p className="checklist-modal__state">Carregando o checklist…</p>}
          {detail && answers && (
            <>
              <div className="checklist-counts">
                <span className="is-c"><b>{answers.counts.c}</b> conformes</span>
                <span className="is-nc"><b>{answers.counts.nc}</b> não conformes</span>
                <span className="is-na"><b>{answers.counts.na}</b> não se aplica</span>
              </div>
              <dl className="checklist-fields">
                {FIELDS.filter(([key]) => vehicle[key]).map(([key, label]) => (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd>{vehicle[key]}</dd>
                  </div>
                ))}
                {/^\d{4}-\d{2}-\d{2}$/.test(vehicle.troca_oleo_data ?? "") && (
                  <div>
                    <dt>Última troca de óleo</dt>
                    <dd>{vehicle.troca_oleo_data.split("-").reverse().join("/")}</dd>
                  </div>
                )}
                {detail.nome_supervisor && (
                  <div>
                    <dt>Supervisor</dt>
                    <dd>{detail.nome_supervisor}</dd>
                  </div>
                )}
              </dl>
              {(detail.problemas || detail.descricao_problema) && (
                <section>
                  <h3>Problema relatado</h3>
                  <p className="checklist-modal__text">{[detail.problemas, detail.descricao_problema].filter(Boolean).join(" · ")}</p>
                </section>
              )}
              {answers.problems.length > 0 && (
                <section>
                  <h3>Não conformidades</h3>
                  <ul>{answers.problems.map((item) => <Item key={item.id} item={item} />)}</ul>
                </section>
              )}
              {photos.length > 0 && (
                <section>
                  <h3>Fotos</h3>
                  <div className="checklist-photos">
                    {photos.map((url, index) => (
                      <a key={url} href={url} target="_blank" rel="noreferrer">
                        <img src={url} alt={`Foto ${index + 1} do checklist`} loading="lazy" />
                      </a>
                    ))}
                  </div>
                </section>
              )}
              {answers.groups.map((group) => (
                <details key={group.title} open={answers.problems.length === 0}>
                  <summary>{group.title} <span>{group.items.length}</span></summary>
                  <ul>{group.items.map((item) => <Item key={item.id} item={item} />)}</ul>
                </details>
              ))}
            </>
          )}
        </div>
        <footer>
          <a href={FLEET_URL} target="_blank" rel="noreferrer">
            Abrir no CGB Frota <ExternalLink size={14} aria-hidden="true" />
          </a>
        </footer>
      </div>
    </div>,
    document.body
  );
}
