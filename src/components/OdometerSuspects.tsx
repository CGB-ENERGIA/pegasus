import { Check, Copy } from "lucide-react";
import { useState } from "react";
import "./odometer-suspects.css";

export interface OdometerSuspect {
  plate: string;
  days: number;
  odometerKm: number;
  gpsKm: number;
}

const km = (value: number) => `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;
const dayCount = (days: number) => `${days} ${days === 1 ? "dia" : "dias"}`;

export const suspectsText = (suspects: OdometerSuspect[], days: number) =>
  [
    `Hodômetro com falha nos últimos ${days} dias (hodômetro x GPS, só nos dias com falha):`,
    ...suspects.map((item) => `${item.plate}: ${km(item.odometerKm)} x ${km(item.gpsKm)}, ${dayCount(item.days)}`)
  ].join("\n");

/** Veículos em que o hodômetro da TrackCEO falhou, prontos para cobrar o conserto. */
export function OdometerSuspects({ suspects, days }: { suspects: OdometerSuspect[]; days: number }) {
  const [copied, setCopied] = useState<"sim" | "falhou" | null>(null);
  if (!suspects.length) return null;
  const copy = () =>
    navigator.clipboard
      .writeText(suspectsText(suspects, days))
      .then(() => setCopied("sim"))
      .catch(() => setCopied("falhou"));
  return (
    <div className="analytics-block odometer-suspects">
      <h3>Hodômetros para conferir</h3>
      <p>
        {suspects.length} {suspects.length === 1 ? "veículo" : "veículos"} com o hodômetro da TrackCEO zerado ou bem abaixo
        do GPS nos últimos {days} dias. Nesses dias o painel usa o GPS.
      </p>
      <ul>
        {suspects.map((item) => (
          <li key={item.plate}>
            <strong>{item.plate}</strong>
            <span>
              {km(item.odometerKm)} no hodômetro, <b>{km(item.gpsKm)}</b> no GPS
            </span>
            <small>{dayCount(item.days)}</small>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => void copy()}>
        {copied === "sim" ? <Check size={16} /> : <Copy size={16} />}
        {copied === "sim" ? "Lista copiada" : copied === "falhou" ? "Não foi possível copiar" : "Copiar lista"}
      </button>
    </div>
  );
}
