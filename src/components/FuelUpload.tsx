import { useRef, useState } from "react";
import { Upload } from "lucide-react";

const PART_BYTES = 3 * 1024 * 1024;

interface FuelUploadProps {
  /** Chamado depois que o servidor aceitou a planilha. */
  onUploaded?: () => void;
}

/**
 * Envio da planilha de abastecimentos (Sou Log) quando o robô automático não existe.
 * O arquivo vai em partes de 3 MB: o servidor limita cada requisição a 4,5 MB.
 */
export function FuelUpload({ onUploaded }: FuelUploadProps) {
  const input = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  async function send(file: File) {
    if (!/\.xlsx$/i.test(file.name)) {
      setFailed(true);
      setMessage("Envie o arquivo .xlsx exportado do Sou Log.");
      return;
    }
    const total = Math.ceil(file.size / PART_BYTES);
    if (total > 12) {
      setFailed(true);
      setMessage("Arquivo grande demais (limite de 36 MB).");
      return;
    }
    setBusy(true);
    setFailed(false);
    const id = crypto.randomUUID();
    try {
      for (let part = 1; part <= total; part += 1) {
        setMessage(`Enviando parte ${part} de ${total}…`);
        const response = await fetch(`/api/fuel/upload?id=${id}&part=${part}&total=${total}`, {
          method: "POST",
          body: file.slice((part - 1) * PART_BYTES, part * PART_BYTES)
        });
        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
          transactions?: number;
          days?: number;
        };
        if (!response.ok) throw new Error(payload.error ?? "O servidor recusou o arquivo.");
        if (part === total) {
          setMessage(`Abastecimentos atualizados: ${payload.transactions ?? 0} transações em ${payload.days ?? 0} dias.`);
          onUploaded?.();
        }
      }
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "Não foi possível enviar o arquivo.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="settings-form">
      <strong>Abastecimentos (Sou Log)</strong>
      <small>Exporte a planilha no Sou Log e envie aqui. Substitui a anterior.</small>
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
        <Upload size={15} /> {busy ? "Enviando…" : "Enviar planilha .xlsx"}
      </button>
      <div role="status" aria-live="polite" style={{ color: failed ? "var(--works-red)" : "var(--chalk-muted)", fontSize: 11 }}>
        {message}
      </div>
    </div>
  );
}
