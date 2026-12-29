import { useCallback, useEffect, useState } from "react";
import { ChevronRight, FileText, Gauge } from "lucide-react";
import { plateKey } from "../map/checklist";
import { careNotices, documentsSummary, preventiveText, type VehicleCare } from "../map/fleet-care";
import { DocumentsModal } from "./DocumentsModal";
import "./vehicle-care.css";

const FRESH_MS = 10 * 60_000;
const known = new Map<string, { at: number; care: VehicleCare | null }>();
const brToday = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

/** Documentos e preventiva de um carro: carregando, sem resposta do CGB Frota (null) ou o que ele diz. */
export function useVehicleCare(plate: string): VehicleCare | "loading" | null {
  const key = plateKey(plate);
  const [state, setState] = useState<{ key: string; care: VehicleCare | null } | null>(null);
  useEffect(() => {
    const saved = known.get(key);
    if (saved && Date.now() - saved.at < FRESH_MS) {
      setState({ key, care: saved.care });
      return;
    }
    let cancelled = false;
    fetch(`/api/frota-situacao?placa=${encodeURIComponent(key)}`)
      .then(async (response) => (response.ok ? ((await response.json()) as { care: VehicleCare | null }).care : null))
      .catch(() => null)
      .then((care) => {
        // Falha não fica guardada: a próxima abertura tenta de novo.
        if (care) known.set(key, { at: Date.now(), care });
        if (!cancelled) setState({ key, care });
      });
    return () => {
      cancelled = true;
    };
  }, [key]);
  return state?.key === key ? state.care : "loading";
}

/** No cartão, só o que pede ação: nada vencido, nada na tela. */
export function CareNotices({ plate }: { plate: string }) {
  const care = useVehicleCare(plate);
  if (!care || care === "loading") return null;
  const notices = careNotices(care, brToday());
  if (!notices.length) return null;
  return (
    <ul className="care-notices" aria-label="Documentos e preventiva">
      {notices.map(({ tone, text }) => <li key={text} className={`is-${tone}`}><i aria-hidden="true" />{text}</li>)}
    </ul>
  );
}

/** A seção da janela "Resumo da operação". */
export function CareSection({ plate }: { plate: string }) {
  const care = useVehicleCare(plate);
  return (
    <section aria-label="Documentos e preventiva" className="care">
      <h3>Documentos e preventiva</h3>
      {care === "loading" ? (
        <p className="insights-aside">Buscando no CGB Frota…</p>
      ) : !care ? (
        <p className="insights-aside">O CGB Frota não respondeu agora.</p>
      ) : (
        <CareDetail plate={plateKey(plate)} care={care} today={brToday()} />
      )}
    </section>
  );
}

export function CareDetail({ plate, care, today }: { plate: string; care: VehicleCare; today: string }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const summary = documentsSummary(care, today);
  const preventive = preventiveText(care);
  const tone = { overdue: "is-bad", alert: "is-warn", near: "is-warn", scheduled: "is-info", ok: "is-ok", noKm: "is-none", unknown: "is-none" }[care.preventive.state];
  return (
    <div className="care__grid">
      <div>
        <h4><FileText size={15} aria-hidden="true" />Documentos</h4>
        {care.documents.length ? (
          <button type="button" className={`documents-button is-${summary.tone}`} aria-haspopup="dialog" onClick={() => setOpen(true)}>
            <i aria-hidden="true" />
            <span>{summary.text}</span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        ) : (
          <p>{summary.text}.</p>
        )}
        {care.missing.length ? <p>Falta enviar: {care.missing.join(", ")}.</p> : null}
        {open ? <DocumentsModal plate={plate} care={care} today={today} onClose={close} /> : null}
      </div>
      <div>
        <h4><Gauge size={15} aria-hidden="true" />Preventiva</h4>
        <ul>
          <li className={care.preventive.placeholder && care.preventive.state === "overdue" ? "is-none" : tone}>
            <i aria-hidden="true" />
            <span>{preventive.title}</span>
          </li>
        </ul>
        {preventive.detail ? <p>{preventive.detail}</p> : null}
      </div>
    </div>
  );
}
