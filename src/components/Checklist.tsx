import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ClipboardCheck, ClipboardList, ClipboardMinus, ClipboardX, ExternalLink, X, type LucideIcon } from "lucide-react";
import schemas from "../data/checklist-itens.json";
import {
  checklistAnswers,
  checklistBadge,
  checklistOfDay,
  localDay,
  plateKey,
  type ChecklistAnswer,
  type ChecklistDay,
  type ChecklistDetail,
  type ChecklistMark,
  type DayChecklist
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

/** Checklists de um dia: carregando, com falha, ou o que o sistema de frota devolveu. */
export type ChecklistLoad = ChecklistDay | "loading" | "failed";

/** Checklists de vários dias. O dia de hoje se atualiza sozinho; os que passaram, não. */
export function useChecklistDays(days: string[]) {
  const [loaded, setLoaded] = useState<Record<string, ChecklistLoad>>({});
  const key = [...days].sort().join(",");
  const load = useCallback(async (day: string) => {
    let value: ChecklistLoad = "failed";
    try {
      const response = await fetch(`/api/checklists?day=${day}`);
      if (response.ok) value = (await response.json()) as ChecklistDay;
    } catch {
      // Fica como falha; o botão deixa tentar de novo.
    }
    // Uma falha ao atualizar não apaga o que já estava na tela.
    setLoaded((current) => (value === "failed" && typeof current[day] === "object" ? current : { ...current, [day]: value }));
  }, []);
  const retry = useCallback(
    (day: string) => {
      setLoaded((current) => ({ ...current, [day]: "loading" }));
      void load(day);
    },
    [load]
  );
  useEffect(() => {
    const wanted = key ? key.split(",") : [];
    for (const day of wanted) void load(day);
    const today = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
    if (!wanted.includes(today)) return;
    const timer = window.setInterval(() => void load(today), 60_000);
    return () => window.clearInterval(timer);
  }, [key, load]);
  return { of: (day: string): ChecklistLoad => loaded[day] ?? "loading", retry };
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

const DAY_ICONS: Record<DayChecklist["look"], LucideIcon> = {
  done: ClipboardCheck,
  late: ClipboardList,
  problem: ClipboardList,
  blocking: ClipboardList,
  missing: ClipboardX,
  justified: ClipboardMinus,
  none: ClipboardMinus
};

interface DayButtonProps {
  load: ChecklistLoad;
  day: string;
  /** Como o dia aparece escrito, para quem usa leitor de tela. */
  label: string;
  plate: string;
  moved: boolean;
  onRetry: () => void;
}

/** Botão ao lado da data: a cor e o desenho dizem se o checklist foi feito; clicar abre o checklist ou explica a falta. */
export function DayChecklistButton({ load, day, label, plate, moved, onRetry }: DayButtonProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    button.current?.focus();
  }, []);
  if (typeof load === "object" && !load.configured) return null;
  const info =
    load === "loading"
      ? { look: "none" as const, text: "Carregando o checklist…", id: null }
      : load === "failed"
        ? { look: "none" as const, text: "Não foi possível ler o checklist. Clique para tentar de novo.", id: null }
        : checklistOfDay(day, markOf(load, plate), moved);
  const Icon = DAY_ICONS[info.look];
  const explains = load !== "failed" && !info.id;
  return (
    <>
      <button
        ref={button}
        type="button"
        className={`day-checklist is-${info.look}`}
        disabled={load === "loading"}
        aria-label={`${label}: ${info.text}`}
        aria-expanded={explains ? open : undefined}
        aria-haspopup={info.id ? "dialog" : undefined}
        title={info.text}
        onClick={() => (load === "failed" ? onRetry() : setOpen((current) => !current))}
      >
        <Icon size={15} aria-hidden="true" />
      </button>
      {open && explains ? <span className="day-checklist__note" role="status">{info.text}</span> : null}
      {open && info.id ? <ChecklistModal id={info.id} plate={plate} onClose={close} /> : null}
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

export function ChecklistModal({ id, plate, onClose }: { id: string; plate: string; onClose: () => void }) {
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
  // Enviado em outro dia: diz a que dia o checklist se refere.
  const inspected = detail?.data_inspecao?.slice(0, 10) ?? "";
  const about = detail && inspected && inspected !== localDay.format(Date.parse(detail.created_at)) ? `do dia ${inspected.slice(8, 10)}/${inspected.slice(5, 7)}, ` : "";
  const sent = detail ? new Date(detail.created_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Fortaleza" }) : "";

  return createPortal(
    <div className="checklist-modal" onClick={onClose}>
      <div className="checklist-modal__panel" role="dialog" aria-modal="true" aria-label={`Checklist ${plate}`} onClick={(event) => event.stopPropagation()}>
        <header>
          <div>
            <h2>{schema?.nome ?? "Checklist"} · {plate}</h2>
            {detail && (
              <p>
                {detail.nome_operador} · Mat. {detail.matricula} · {about}enviado em {sent}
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
