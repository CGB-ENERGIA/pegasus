import { useEffect, useMemo, useRef, useState } from "react";
import { GitCompareArrows, Search } from "lucide-react";
import type { Vehicle } from "../types";
import { plateKey } from "../map/checklist";
import { rankRepetitions, type RepetitionApiRow, type RepetitionSort } from "../map/repetition-rank";
import { COMPARE_MAX_DAYS, type CompareSelection } from "./DayCompare";
import "./repetition-ranking.css";

const PERIODS = [3, 5, 7, 14];
const MIN_KM_OPTIONS = [30, 50, 80, 100];
const COST_KEY = "pegasus.costPerKm";
/** O servidor guarda o ranking por 10 minutos; buscar com mais frequência só devolveria o mesmo. */
export const REFRESH_MS = 10 * 60_000;
const SORTS: Array<[RepetitionSort, string]> = [
  ["nights", "Mais noites"],
  ["run", "Maior sequência"],
  ["km", "Mais km"]
];
const km = (value: number) => `${Math.round(value).toLocaleString("pt-BR")} km`;
const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

interface Props {
  vehicles: Vehicle[];
  onCompare: (selection: CompareSelection) => void;
}

/** Equipes que dormiram fora de hotel e voltaram à mesma região em dias seguidos, com o que isso custou em km. */
export function RepetitionRanking({ vehicles, onCompare }: Props) {
  const [period, setPeriod] = useState(7);
  const [minKm, setMinKm] = useState(50);
  const [sort, setSort] = useState<RepetitionSort>("nights");
  const [onlyBase, setOnlyBase] = useState(false);
  const [cost, setCost] = useState(() => {
    try {
      return localStorage.getItem(COST_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [query, setQuery] = useState("");
  const [state, setState] = useState<{ period: number; days: string[]; rows: RepetitionApiRow[] } | "error" | null>(null);

  const lastLoad = useRef(0);

  useEffect(() => {
    let cancelled = false;
    // `silent`: atualização em segundo plano, que mantém a lista na tela e ignora uma falha passageira.
    const load = (silent: boolean) =>
      fetch(`/api/repeticao?days=${period}`)
        .then(async (response) => {
          if (!response.ok) throw new Error();
          return (await response.json()) as { days: string[]; rows: RepetitionApiRow[] };
        })
        .then((payload) => {
          lastLoad.current = Date.now();
          if (!cancelled) setState({ period, ...payload });
        })
        .catch(() => {
          if (!cancelled && !silent) setState("error");
        });

    setState(null);
    void load(false);
    const timer = window.setInterval(() => void load(true), REFRESH_MS);
    // Aba que ficou escondida (ou computador dormindo) não roda o relógio: ao voltar, atualiza se já passou o prazo.
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - lastLoad.current >= REFRESH_MS) void load(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [period]);

  const updateCost = (value: string) => {
    setCost(value);
    try {
      localStorage.setItem(COST_KEY, value);
    } catch {
      // Sem armazenamento local, o valor vale só enquanto a tela está aberta.
    }
  };

  const byPlate = useMemo(() => new Map(vehicles.map((vehicle) => [plateKey(vehicle.plate), vehicle])), [vehicles]);
  const entries = useMemo(() => (state && state !== "error" ? rankRepetitions(state.rows, minKm, { sort, onlyBase }) : []), [state, minKm, sort, onlyBase]);
  const term = query.trim().toLocaleLowerCase("pt-BR");
  const shown = entries.filter((entry) => {
    if (!term) return true;
    const vehicle = byPlate.get(plateKey(entry.row.plate));
    return `${entry.row.plate} ${entry.row.name} ${vehicle?.team?.prefix ?? ""} ${vehicle?.team?.supervisor ?? ""} ${vehicle?.team?.base ?? ""}`.toLocaleLowerCase("pt-BR").includes(term);
  });
  const perKm = Number(cost.replace(",", "."));
  const hasCost = Number.isFinite(perKm) && perKm > 0;
  const totalKm = shown.reduce((sum, entry) => sum + entry.totalKm, 0);
  const loaded = state && state !== "error" ? state : null;

  return (
    <section className="repetition" aria-label="Equipes que repetiram a região">
      <div className="repetition__controls">
        <div className="repetition__group" role="group" aria-label="Período">
          <span>Período</span>
          {PERIODS.map((value) => (
            <button key={value} type="button" className={value === period ? "is-on" : ""} aria-pressed={value === period} onClick={() => setPeriod(value)}>
              {value} dias
            </button>
          ))}
        </div>
        <div className="repetition__group" role="group" aria-label="Ordenar por">
          <span>Ordenar por</span>
          {SORTS.map(([value, label]) => (
            <button key={value} type="button" className={value === sort ? "is-on" : ""} aria-pressed={value === sort} onClick={() => setSort(value)}>
              {label}
            </button>
          ))}
        </div>
        <div className="repetition__group" role="group" aria-label="Onde dormiu">
          <span>Onde dormiu</span>
          <button type="button" className={!onlyBase ? "is-on" : ""} aria-pressed={!onlyBase} onClick={() => setOnlyBase(false)}>
            Fora de hotel
          </button>
          <button type="button" className={onlyBase ? "is-on" : ""} aria-pressed={onlyBase} onClick={() => setOnlyBase(true)}>
            Só na base
          </button>
        </div>
        <div className="repetition__group" role="group" aria-label="Deslocamento mínimo">
          <span>Entre dormir e a área, a partir de</span>
          {MIN_KM_OPTIONS.map((value) => (
            <button key={value} type="button" className={value === minKm ? "is-on" : ""} aria-pressed={value === minKm} onClick={() => setMinKm(value)}>
              {value} km
            </button>
          ))}
        </div>
        <label className="repetition__cost">
          <span>Custo por km (R$)</span>
          <input inputMode="decimal" value={cost} onChange={(event) => updateCost(event.target.value)} placeholder="ex.: 1,20" />
        </label>
        <label className="search-field repetition__search">
          <Search size={16} aria-hidden="true" />
          <input type="search" placeholder="Buscar placa, equipe ou supervisor" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
      </div>

      {state === "error" ? <p className="repetition__state">Não foi possível montar o ranking agora. Tente de novo em instantes.</p> : null}
      {state === null ? <p className="repetition__state">Calculando as equipes de {period} dias…</p> : null}
      {loaded && loaded.days.length < 2 ? <p className="repetition__state">O histórico ainda não tem dias seguidos para comparar.</p> : null}

      {loaded && loaded.days.length >= 2 ? (
        <>
          <p className="repetition__summary">
            <strong>{shown.length}</strong> {shown.length === 1 ? "equipe repetiu" : "equipes repetiram"} a região em dias seguidos, de {shortDay(loaded.days[0])} a {shortDay(loaded.days[loaded.days.length - 1])}:{" "}
            <strong>{km(totalKm)}</strong> andados entre onde dormiram e a área de serviço
            {hasCost ? (
              <>
                , cerca de <strong>{brl(totalKm * perKm)}</strong>
              </>
            ) : null}
            .
          </p>
          {shown.length ? (
            <ol className="repetition__list">
              {shown.map((entry, index) => {
                const vehicle = byPlate.get(plateKey(entry.row.plate));
                const team = vehicle?.team;
                const runDays = entry.run.slice(-COMPARE_MAX_DAYS);
                return (
                  <li key={entry.row.id} className="repetition__row">
                    <span className="repetition__rank">{index + 1}</span>
                    <div className="repetition__who">
                      <strong>{entry.row.plate}</strong>
                      <span>{team?.prefix || entry.row.name.split(" · ")[1] || entry.row.name}</span>
                      <small>{[team?.supervisor, team?.base].filter(Boolean).join(" · ") || "Sem equipe no cadastro"}</small>
                    </div>
                    <div className="repetition__what">
                      <span>
                        <b>{entry.nights}</b> {entry.nights === 1 ? "noite" : "noites"} {onlyBase ? "na base" : "fora de hotel"}
                      </span>
                      <small>
                        {entry.run.length >= 3 ? `${entry.run.length} dias seguidos na mesma região` : "2 dias seguidos na mesma região"} · {shortDay(entry.run[0])} a {shortDay(entry.run[entry.run.length - 1])}
                      </small>
                    </div>
                    <div className="repetition__km">
                      <strong>{km(entry.totalKm)}</strong>
                      <small>
                        ~{km(entry.averageKm)} por noite
                        {hasCost ? ` · ${brl(entry.totalKm * perKm)}` : ""}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="repetition__open"
                      onClick={() =>
                        onCompare({
                          plate: entry.row.plate,
                          prefix: team?.prefix ?? "",
                          name: vehicle?.name ?? entry.row.name,
                          base: team?.base,
                          days: runDays
                        })
                      }
                    >
                      <GitCompareArrows size={15} aria-hidden="true" />
                      Comparar
                    </button>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="repetition__state">Nenhuma equipe repetiu a região com esse deslocamento neste período.</p>
          )}
        </>
      ) : null}
    </section>
  );
}
