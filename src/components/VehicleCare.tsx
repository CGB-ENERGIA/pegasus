import { useEffect, useState } from "react";
import { FileWarning, Gauge } from "lucide-react";
import { plateKey } from "../map/checklist";
import { careNotices, dueText, preventiveText, type VehicleCare } from "../map/fleet-care";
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

const STATE_TEXT = { expired: "is-bad", soon: "is-warn", valid: "is-ok", noDue: "is-ok" } as const;
const fullDay = (day: string) => day.split("-").reverse().join("/");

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
        <CareDetail care={care} today={brToday()} />
      )}
    </section>
  );
}

export function CareDetail({ care, today }: { care: VehicleCare; today: string }) {
  const preventive = preventiveText(care);
  const tone = { overdue: "is-bad", alert: "is-warn", near: "is-warn", scheduled: "is-info", ok: "is-ok", noKm: "is-none", unknown: "is-none" }[care.preventive.state];
  return (
    <div className="care__grid">
      <div>
        <h4><FileWarning size={15} aria-hidden="true" />Documentos</h4>
        {care.documents.length ? (
          <ul>
            {care.documents.map((item, index) => (
              <li key={`${item.label}-${item.due}-${index}`} className={STATE_TEXT[item.state]}>
                <i aria-hidden="true" />
                <span>{item.label === "Outros" && item.title ? item.title : item.label}</span>
                <small>{item.due ? (item.state === "valid" ? `válido até ${fullDay(item.due)}` : `${dueText(item.due, today)}, ${fullDay(item.due)}`) : "sem validade"}</small>
              </li>
            ))}
          </ul>
        ) : (
          <p>Nenhum documento enviado.</p>
        )}
        {care.missing.length ? <p>Falta enviar: {care.missing.join(", ")}.</p> : null}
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
