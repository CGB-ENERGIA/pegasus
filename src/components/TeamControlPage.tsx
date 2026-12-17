import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { Pencil, RotateCcw, Search, X } from "lucide-react";
import type { ControlRow, Field, FieldValues } from "../../server/team-overrides";
import "./team-control.css";

/** Campos editáveis, na ordem do formulário. */
const FORM: Array<{ field: Field; label: string; hint?: string }> = [
  { field: "prefixo", label: "Prefixo" },
  { field: "responsavel", label: "Responsável" },
  { field: "supervisor", label: "Supervisor" },
  { field: "coordenador", label: "Coordenador" },
  { field: "gerencia", label: "Gerência" },
  { field: "base", label: "Base", hint: "Código da base: BCB, STI, ITM, PDS, PDT, BDC" },
  { field: "processo", label: "Processo", hint: "Define o grupo: CONSTRUÇÃO, PODA, GERE, GSTC, PLA…" },
  { field: "setor", label: "Setor", hint: "ADM e RESERVA mandam o veículo para esses grupos" },
  { field: "tipo", label: "Tipo de veículo", hint: "MOTO fica fora do mapa até marcar “Motos” nos filtros" }
];

const COLUMNS: Array<{ field: Field; label: string }> = [
  { field: "responsavel", label: "Responsável" },
  { field: "supervisor", label: "Supervisor" },
  { field: "coordenador", label: "Coordenador" },
  { field: "gerencia", label: "Gerência" },
  { field: "base", label: "Base" },
  { field: "processo", label: "Processo" },
  { field: "setor", label: "Setor" }
];

const normalize = (value: string) => value.trim().toLocaleUpperCase("pt-BR");
const searchable = (value: string) =>
  value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("pt-BR");

async function request(init?: RequestInit): Promise<ControlRow[]> {
  const response = await fetch("/api/equipes/controle", init);
  const payload = (await response.json().catch(() => null)) as { rows?: ControlRow[]; error?: string } | null;
  if (!response.ok || !payload?.rows) throw new Error(payload?.error || "Não foi possível falar com o servidor.");
  return payload.rows;
}

export function TeamControlPage({ onSaved }: { onSaved: () => void }) {
  const [rows, setRows] = useState<ControlRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [processo, setProcesso] = useState("");
  const [base, setBase] = useState("");
  const [onlyEdited, setOnlyEdited] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  const load = () => {
    setError(null);
    request()
      .then(setRows)
      .catch((reason: Error) => setError(reason.message));
  };
  useEffect(load, []);

  const options = useMemo(() => {
    const out = {} as Record<Field, string[]>;
    for (const { field } of FORM) {
      out[field] = [...new Set((rows ?? []).map((row) => row.values[field]).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "pt-BR")
      );
    }
    return out;
  }, [rows]);

  const filtered = useMemo(() => {
    const term = searchable(search.trim());
    return (rows ?? []).filter(
      (row) =>
        (!processo || row.values.processo === processo) &&
        (!base || row.values.base === base) &&
        (!onlyEdited || row.edited.length > 0) &&
        (!term || searchable([row.plate, ...Object.values(row.values)].join(" ")).includes(term))
    );
  }, [rows, search, processo, base, onlyEdited]);

  const editedCount = rows?.filter((row) => row.edited.length).length ?? 0;
  const current = rows?.find((row) => row.plate === editing) ?? null;

  return (
    <section className="team-control" aria-label="Controle de equipes">
      <header className="team-control__header">
        <div>
          <h2>Controle de equipes</h2>
          <p>
            {rows
              ? `${filtered.length} de ${rows.length} veículos${editedCount ? ` · ${editedCount} com edições` : ""}`
              : "Carregando veículos…"}
          </p>
        </div>
        <div className="team-control__filters">
          <label className="team-control__search">
            <Search size={17} aria-hidden="true" />
            <span className="sr-only">Buscar</span>
            <input
              type="search"
              placeholder="Buscar placa, prefixo ou nome"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <select aria-label="Filtrar por processo" value={processo} onChange={(event) => setProcesso(event.target.value)}>
            <option value="">Todos os processos</option>
            {options.processo.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
          <select aria-label="Filtrar por base" value={base} onChange={(event) => setBase(event.target.value)}>
            <option value="">Todas as bases</option>
            {options.base.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
          <label className="team-control__toggle">
            <input type="checkbox" checked={onlyEdited} onChange={(event) => setOnlyEdited(event.target.checked)} />
            Só com edições
          </label>
        </div>
      </header>

      {error ? (
        <div className="team-control__message" role="alert">
          <p>{error}</p>
          <button type="button" onClick={load}>
            Tentar de novo
          </button>
        </div>
      ) : !rows ? (
        <div className="team-control__message">Carregando veículos…</div>
      ) : !filtered.length ? (
        <div className="team-control__message">Nenhum veículo com esses filtros.</div>
      ) : (
        <div className="team-control__scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Prefixo · Placa</th>
                {COLUMNS.map((column) => (
                  <th scope="col" key={column.field}>
                    {column.label}
                  </th>
                ))}
                <th scope="col">
                  <span className="sr-only">Editar</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr key={row.plate} onClick={() => setEditing(row.plate)} data-active={row.plate === editing}>
                  <th scope="row" data-edited={row.edited.includes("prefixo")}>
                    <b>{row.values.prefixo || "Sem prefixo"}</b>
                    <small>{row.plate}</small>
                  </th>
                  {COLUMNS.map((column) => (
                    <td key={column.field} data-label={column.label} data-edited={row.edited.includes(column.field)}>
                      {row.values[column.field] || <span className="team-control__empty">—</span>}
                    </td>
                  ))}
                  <td className="team-control__action">
                    <button type="button" aria-label={`Editar ${row.values.prefixo || row.plate}`}>
                      <Pencil size={16} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {current && (
        <TeamEditor
          key={current.plate}
          row={current}
          options={options}
          onClose={() => setEditing(null)}
          onSaved={(next) => {
            setRows(next);
            setEditing(null);
            onSaved();
          }}
        />
      )}
    </section>
  );
}

function TeamEditor({
  row,
  options,
  onClose,
  onSaved
}: {
  row: ControlRow;
  options: Record<Field, string[]>;
  onClose: () => void;
  onSaved: (rows: ControlRow[]) => void;
}) {
  const [draft, setDraft] = useState<FieldValues>(row.values);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const changes: Partial<Record<Field, string | null>> = {};
  for (const { field } of FORM) {
    const value = normalize(draft[field]);
    const isOriginal = value === normalize(row.original[field]);
    if (row.edited.includes(field) && isOriginal) changes[field] = null;
    else if (value !== normalize(row.values[field])) changes[field] = value;
  }
  const dirty = Object.keys(changes).length > 0;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!dirty || saving) return;
    setSaving(true);
    setError(null);
    try {
      onSaved(
        await request({
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ plate: row.plate, changes })
        })
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar.");
      setSaving(false);
    }
  };

  return (
    <div className="team-control__overlay" onClick={onClose}>
      <form
        className="team-control__editor"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        onClick={(event) => event.stopPropagation()}
        onSubmit={save}
      >
        <div className="team-control__editor-head">
          <div>
            <h3 id={`${id}-title`}>{row.values.prefixo || "Sem prefixo"}</h3>
            <p>Placa {row.plate}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="team-control__fields">
          {FORM.map(({ field, label, hint }) => {
            const differs = normalize(draft[field]) !== normalize(row.original[field]);
            return (
              <div className="team-control__field" key={field} data-edited={differs}>
                <label htmlFor={`${id}-${field}`}>{label}</label>
                <input
                  id={`${id}-${field}`}
                  value={draft[field]}
                  maxLength={120}
                  list={`${id}-${field}-options`}
                  autoComplete="off"
                  onChange={(event) => setDraft((value) => ({ ...value, [field]: event.target.value }))}
                />
                <datalist id={`${id}-${field}-options`}>
                  {options[field].map((value) => (
                    <option key={value} value={value} />
                  ))}
                </datalist>
                {differs ? (
                  <button
                    type="button"
                    className="team-control__undo"
                    onClick={() => setDraft((value) => ({ ...value, [field]: row.original[field] }))}
                  >
                    <RotateCcw size={12} aria-hidden="true" />
                    Na planilha: {row.original[field] || "vazio"}
                  </button>
                ) : hint ? (
                  <small>{hint}</small>
                ) : null}
              </div>
            );
          })}
        </div>
        {error && (
          <p className="team-control__error" role="alert">
            {error}
          </p>
        )}
        <div className="team-control__editor-foot">
          <button type="button" className="team-control__cancel" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="team-control__save" disabled={!dirty || saving}>
            {saving ? "Salvando…" : "Salvar alterações"}
          </button>
        </div>
      </form>
    </div>
  );
}
