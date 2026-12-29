import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { Pencil, RotateCcw, Search, X } from "lucide-react";
import type { PlannedWithoutVehicle } from "../../server/plan-pending";
import type { ControlRow, Field, FieldValues } from "../../server/team-overrides";
import { cityLabel } from "../map/place-name";
import { CONTROL_CHOICES_KEY, PENDING, gerenciaGroups, missingFields, pendingRows, readControlChoices, type ControlChoices } from "../map/team-pending";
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

interface Payload {
  rows: ControlRow[];
  planned: PlannedWithoutVehicle[];
}

async function request(init?: RequestInit): Promise<Payload> {
  const response = await fetch("/api/equipes/controle", init);
  const payload = (await response.json().catch(() => null)) as (Partial<Payload> & { error?: string }) | null;
  if (!response.ok || !payload?.rows) throw new Error(payload?.error || "Não foi possível falar com o servidor.");
  return { rows: payload.rows, planned: payload.planned ?? [] };
}

const post = (body: unknown) => request({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const count = (value: number, one: string, many: string) => `${value.toLocaleString("pt-BR")} ${value === 1 ? one : many}`;
const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
/** Diz qual dos dois carros do mesmo prefixo ainda está rodando. */
const seenText = (at: number | null) =>
  at === null ? "sem sinal do rastreador" : `último sinal ${new Date(at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" })}`;

export function TeamControlPage({ onSaved }: { onSaved: () => void }) {
  const [rows, setRows] = useState<ControlRow[] | null>(null);
  const [planned, setPlanned] = useState<PlannedWithoutVehicle[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [choices, setChoices] = useState(() => readControlChoices(typeof window === "undefined" ? undefined : window.localStorage));
  const { processo, base, onlyEdited, pending } = choices;
  const [editing, setEditing] = useState<{ plate: string; preset?: Partial<FieldValues> } | null>(null);

  const choose = (change: Partial<ControlChoices>) => {
    const next = { ...choices, ...change };
    setChoices(next);
    try {
      localStorage.setItem(CONTROL_CHOICES_KEY, JSON.stringify(next));
    } catch {
      // Sem armazenamento: a escolha só não fica lembrada.
    }
  };
  const receive = (payload: Payload) => {
    setRows(payload.rows);
    setPlanned(payload.planned);
  };
  const saved = (payload: Payload) => {
    receive(payload);
    onSaved();
  };

  const load = () => {
    setError(null);
    request()
      .then(receive)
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

  const groups = useMemo(() => pendingRows(rows ?? []), [rows]);
  const pendingCount = { gerencia: groups.gerencia.length, repetido: new Set(groups.repetido.map((row) => normalize(row.values.prefixo))).size, incompleto: groups.incompleto.length, programada: planned.length };
  const filtered = useMemo(() => {
    const term = searchable(search.trim());
    return (pending && pending !== "programada" ? groups[pending] : (rows ?? [])).filter(
      (row) =>
        (!processo || row.values.processo === processo) &&
        (!base || row.values.base === base) &&
        (!onlyEdited || row.edited.length > 0) &&
        (!term || searchable([row.plate, ...Object.values(row.values)].join(" ")).includes(term))
    );
  }, [rows, groups, pending, search, processo, base, onlyEdited]);

  const editedCount = rows?.filter((row) => row.edited.length).length ?? 0;
  const current = rows?.find((row) => row.plate === editing?.plate) ?? null;
  const clear = () => { setSearch(""); choose({ processo: "", base: "", onlyEdited: false }); };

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
          <select aria-label="Filtrar por processo" value={processo} onChange={(event) => choose({ processo: event.target.value })}>
            <option value="">Todos os processos</option>
            {options.processo.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
          <select aria-label="Filtrar por base" value={base} onChange={(event) => choose({ base: event.target.value })}>
            <option value="">Todas as bases</option>
            {options.base.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
          <label className="team-control__toggle">
            <input type="checkbox" checked={onlyEdited} onChange={(event) => choose({ onlyEdited: event.target.checked })} />
            Só com edições
          </label>
        </div>
      </header>

      {rows && !error ? (
        <div className="team-pending" role="group" aria-label="Pendências do cadastro">
          <span>Pendências</span>
          {PENDING.filter(({ id }) => pendingCount[id] || id === pending).map(({ id, label, hint }) => (
            <button key={id} type="button" aria-pressed={id === pending} title={hint} onClick={() => choose({ pending: id === pending ? null : id })}>
              {label} <b>{pendingCount[id].toLocaleString("pt-BR")}</b>
            </button>
          ))}
          {PENDING.every(({ id }) => !pendingCount[id]) ? <em>nenhuma, cadastro em dia</em> : null}
        </div>
      ) : null}
      {rows && !error && pending === "gerencia" && groups.gerencia.length ? <GerenciaFix rows={rows} options={options.gerencia} onSaved={saved} /> : null}

      {error ? (
        <div className="team-control__message" role="alert">
          <p>{error}</p>
          <button type="button" onClick={load}>
            Tentar de novo
          </button>
        </div>
      ) : !rows ? (
        <div className="team-control__message">Carregando veículos…</div>
      ) : pending === "programada" ? (
        <PlannedList planned={planned} rows={rows} onChoose={(plate, prefixo) => setEditing({ plate, preset: { prefixo } })} />
      ) : !filtered.length ? (
        <div className="team-control__message">
          <p>{pending && !pendingCount[pending] ? "Nada pendente aqui." : "Nenhum veículo com esses filtros."}</p>
          {search || processo || base || onlyEdited ? <button type="button" onClick={clear}>Limpar filtros</button> : null}
        </div>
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
                <tr key={row.plate} onClick={() => setEditing({ plate: row.plate })} data-active={row.plate === editing?.plate}>
                  <th scope="row" data-edited={row.edited.includes("prefixo")}>
                    <b>{row.values.prefixo || "Sem prefixo"}</b>
                    <small>{row.plate}</small>
                    {pending === "incompleto" ? <small className="team-control__lack">Falta {missingFields(row.values).join(", ")}</small> : null}
                    {pending === "repetido" ? <small>{seenText(row.lastSeen)}</small> : null}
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
          preset={editing?.preset}
          options={options}
          onClose={() => setEditing(null)}
          onSaved={(payload) => {
            setEditing(null);
            saved(payload);
          }}
        />
      )}
    </section>
  );
}

/** Uma linha por coordenador: escolher a gerência resolve todos os carros dele de uma vez. */
function GerenciaFix({ rows, options, onSaved }: { rows: ControlRow[]; options: string[]; onSaved: (payload: Payload) => void }) {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  const apply = async (coordenador: string, plates: string[]) => {
    const gerencia = normalize(chosen[coordenador] ?? "");
    if (!gerencia || saving !== null) return;
    setSaving(coordenador);
    setError(null);
    try {
      onSaved(await post({ plates, changes: { gerencia } }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar.");
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="team-fix">
      <p>Escolha a gerência de cada coordenador para corrigir todos os carros dele de uma vez.</p>
      <ul>
        {gerenciaGroups(rows).filter((group) => group.coordenador).map(({ coordenador, plates }) => (
          <li key={coordenador}>
            <form onSubmit={(event) => { event.preventDefault(); void apply(coordenador, plates); }}>
              <label htmlFor={`${id}-${coordenador}`}>
                <b>{coordenador}</b>
                <small>{count(plates.length, "carro", "carros")}</small>
              </label>
              <input id={`${id}-${coordenador}`} list={`${id}-options`} placeholder="Gerência" maxLength={120} autoComplete="off" value={chosen[coordenador] ?? ""} onChange={(event) => setChosen((current) => ({ ...current, [coordenador]: event.target.value }))} />
              <button type="submit" disabled={!normalize(chosen[coordenador] ?? "") || saving !== null}>{saving === coordenador ? "Salvando…" : `Aplicar ${plates.length === 1 ? "ao carro" : `aos ${plates.length}`}`}</button>
            </form>
          </li>
        ))}
      </ul>
      <datalist id={`${id}-options`}>{options.map((value) => <option key={value} value={value} />)}</datalist>
      {error ? <p className="team-control__error" role="alert">{error}</p> : null}
    </div>
  );
}

/** As equipes que o SGPO programa e nenhum carro tem: escolher o carro abre a edição dele com o prefixo já trocado. */
function PlannedList({ planned, rows, onChoose }: { planned: PlannedWithoutVehicle[]; rows: ControlRow[]; onChoose: (plate: string, prefixo: string) => void }) {
  const id = useId();
  if (!planned.length) return <div className="team-control__message">Nada pendente aqui.</div>;
  return (
    <div className="team-control__scroll">
      <ul className="team-planned">
        {planned.map(({ prefix, days, last, cities, similar }) => (
          <li key={prefix}>
            <div>
              <b>{prefix}</b>
              <small>
                {count(days, "dia programado", "dias programados")} nos últimos 14, o último em {shortDay(last)}
                {cities.length ? ` · ${cities.slice(0, 3).map(cityLabel).join(", ")}${cities.length > 3 ? ` e mais ${cities.length - 3}` : ""}` : ""}
              </small>
            </div>
            {similar ? (
              <p>No cadastro existe <b>{similar.prefix}</b> ({similar.plate}). O nome está diferente no SGPO: corrigir lá.</p>
            ) : (
              <label>
                <span className="sr-only">Carro da equipe {prefix}</span>
                <input
                  list={`${id}-plates`}
                  placeholder="Escolher o carro pela placa"
                  autoComplete="off"
                  onChange={(event) => {
                    const plate = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
                    if (!rows.some((row) => row.plate === plate)) return;
                    event.target.value = "";
                    onChoose(plate, prefix);
                  }}
                />
              </label>
            )}
          </li>
        ))}
      </ul>
      <datalist id={`${id}-plates`}>{rows.map((row) => <option key={row.plate} value={row.plate}>{[row.values.prefixo || "Sem prefixo", row.values.supervisor].filter(Boolean).join(" · ")}</option>)}</datalist>
    </div>
  );
}

function TeamEditor({
  row,
  preset,
  options,
  onClose,
  onSaved
}: {
  row: ControlRow;
  /** Campos que já chegam trocados, para a pessoa conferir e salvar. */
  preset?: Partial<FieldValues>;
  options: Record<Field, string[]>;
  onClose: () => void;
  onSaved: (payload: Payload) => void;
}) {
  const [draft, setDraft] = useState<FieldValues>({ ...row.values, ...preset });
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
        await post({ plate: row.plate, changes })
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
