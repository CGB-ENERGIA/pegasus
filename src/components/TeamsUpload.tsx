import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, Upload } from "lucide-react";

const MAX_BYTES = 4_000_000;

export interface TeamsStatus {
  configured: boolean;
  updatedAt: number | null;
  teams: number;
  matched: number;
  unmatchedTeams: string[];
  ambiguousTeams: string[];
  devicesWithoutTeam: number;
}

/** Envia o arquivo ao servidor e devolve o status novo; o erro 400 traz a mensagem (coluna que falta). */
export async function uploadTeams(file: File): Promise<TeamsStatus> {
  if (!/\.xlsx$/i.test(file.name)) throw new Error("Envie a planilha de equipes em formato .xlsx.");
  if (file.size > MAX_BYTES) throw new Error("Planilha grande demais (limite de 4 MB).");
  const response = await fetch("/api/teams", { method: "POST", body: file });
  const payload = (await response.json().catch(() => ({}))) as Partial<TeamsStatus> & { error?: string };
  if (!response.ok) throw new Error(payload.error ?? "O servidor recusou a planilha.");
  return payload as TeamsStatus;
}

interface TeamsUploadProps {
  /** Chamado depois que o servidor aceitou a planilha (recarrega o painel para os filtros usarem o cadastro novo). */
  onUploaded?: (status: TeamsStatus) => void;
}

export function TeamsUpload({ onUploaded }: TeamsUploadProps) {
  const input = useRef<HTMLInputElement | null>(null);
  const [status, setStatus] = useState<TeamsStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [listOpen, setListOpen] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/teams/status");
      if (response.ok) setStatus((await response.json()) as TeamsStatus);
    } catch {
      // Sem status: o cartão mostra só o botão de envio.
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function send(file: File) {
    setBusy(true);
    setFailed(false);
    setMessage("Enviando…");
    try {
      const next = await uploadTeams(file);
      setStatus(next);
      setMessage(`Cadastro atualizado: ${next.teams} equipes.`);
      onUploaded?.(next);
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "Não foi possível enviar a planilha.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  const problems = [
    ...(status?.unmatchedTeams ?? []).map((prefix) => ({ prefix, note: "sem aparelho" })),
    ...(status?.ambiguousTeams ?? []).map((prefix) => ({ prefix, note: "ambígua (mais de um aparelho)" }))
  ];

  return (
    <div className="settings-form">
      <strong>Equipes</strong>
      <small>
        Planilha com Prefixo, Nome, Responsável, Supervisor, Coordenador, Gerência, Base, Processo e Status. Substitui a anterior.
      </small>
      {status?.configured ? (
        <ul className="analytics-list" aria-label="Cadastro de equipes">
          <li>
            <span>Último envio</span>
            <strong>{status.updatedAt ? new Date(status.updatedAt).toLocaleString("pt-BR") : "—"}</strong>
          </li>
          <li>
            <span>Cadastro</span>
            <strong>
              {status.teams} equipes · {status.matched} com aparelho · {status.devicesWithoutTeam} aparelhos sem equipe
            </strong>
          </li>
        </ul>
      ) : (
        <small>Nenhuma planilha enviada ainda. Sem ela, os filtros por equipe ficam desativados.</small>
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
        <Upload size={15} /> {busy ? "Enviando…" : "Enviar planilha de equipes"}
      </button>
      <div role="status" aria-live="polite" style={{ color: failed ? "var(--works-red)" : "var(--chalk-muted)", fontSize: 11 }}>
        {message}
      </div>
      {problems.length > 0 && (
        <div>
          <button
            type="button"
            aria-expanded={listOpen}
            onClick={() => setListOpen((open) => !open)}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <ChevronDown size={14} aria-hidden="true" style={{ transform: listOpen ? undefined : "rotate(-90deg)" }} />
            {problems.length} equipes sem vínculo com aparelho
          </button>
          {listOpen && (
            <ul style={{ margin: "6px 0 0", padding: 0, listStyle: "none", maxHeight: 180, overflowY: "auto", fontSize: 11 }}>
              {problems.map((item) => (
                <li key={`${item.prefix}-${item.note}`} style={{ color: "var(--chalk-muted)" }}>
                  {item.prefix} · {item.note}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
