import { useRef, useState } from "react";
import { Upload } from "lucide-react";

const MAX_BYTES = 4_000_000;

export interface FleetStatus {
  configured: boolean;
  updatedAt: number | null;
  records: number;
  matchedVehicles: number;
}

interface FleetUploadProps {
  /** Chamado depois do envio aceito (recarrega o painel para os grupos usarem a frota nova). */
  onUploaded?: (status: FleetStatus) => void;
}

/** Planilha de frota (placa → processo). Preenche as equipes que não estão no cadastro de equipes. */
export function FleetUpload({ onUploaded }: FleetUploadProps) {
  const input = useRef<HTMLInputElement | null>(null);
  const [status, setStatus] = useState<FleetStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  async function send(file: File) {
    setBusy(true);
    setFailed(false);
    setMessage("Enviando…");
    try {
      if (!/\.xlsx$/i.test(file.name)) throw new Error("Envie a planilha de frota em formato .xlsx.");
      if (file.size > MAX_BYTES) throw new Error("Planilha grande demais (limite de 4 MB).");
      const response = await fetch("/api/frota", { method: "POST", body: file });
      const payload = (await response.json().catch(() => ({}))) as Partial<FleetStatus> & { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "O servidor recusou a planilha de frota.");
      setStatus(payload as FleetStatus);
      setMessage(`Frota atualizada: ${payload.records} veículos.`);
      onUploaded?.(payload as FleetStatus);
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "Não foi possível enviar a planilha de frota.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="settings-form">
      <strong>Frota</strong>
      <small>
        Planilha de frota (PLACA, PREFIXO, PROCESSO, SUPERVISOR, GERÊNCIA, RESPONSÁVEL, STATUS). Preenche o processo de
        veículos que não estão no cadastro de equipes. Substitui a anterior.
      </small>
      {status?.configured ? (
        <ul className="analytics-list" aria-label="Cadastro de frota">
          <li>
            <span>Veículos na planilha</span>
            <strong>{status.records}</strong>
          </li>
          <li>
            <span>Encontrados no painel</span>
            <strong>{status.matchedVehicles}</strong>
          </li>
        </ul>
      ) : (
        <small>Nenhuma planilha de frota enviada ainda.</small>
      )}
      <input
        ref={input}
        type="file"
        accept=".xlsx"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void send(file);
        }}
      />
      <button type="button" disabled={busy} onClick={() => input.current?.click()}>
        <Upload size={15} /> {busy ? "Enviando…" : "Enviar planilha de frota"}
      </button>
      <div role="status" aria-live="polite" style={{ color: failed ? "var(--works-red)" : "var(--chalk-muted)", fontSize: 11 }}>
        {message}
      </div>
    </div>
  );
}
