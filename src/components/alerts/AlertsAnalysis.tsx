import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, MapPin, Route, Search } from "lucide-react";
import { downloadCsv, formatCurrency, formatDayLabel, formatDurationMinutes, formatEventTime, formatNumber } from "../../format";
import { ANALYSIS_VIEWS, eventFields, isIdle, matchesRow, shownGroups, timeShares, viewOf, type AnalysisView, type AnalysisViewId } from "../../map/analysis-views";
import { plateKey } from "../../map/checklist";
import { historyDuration } from "../../map/day-history";
import { firstServiceBases } from "../../map/first-service";
import type { StopInsightRow, StopInsights } from "../../map/insights";
import { baseLabel, groupOf } from "../../map/team-scope";
import type { Vehicle } from "../../types";
import { GateLoader } from "../GateLoader";
import { Orientation } from "./Orientation";

interface Props {
  /** Já recortados pelas equipes escolhidas. */
  insights: StopInsights;
  scopeText: string;
  onClearScope: () => void;
  /** "resumo" ou uma das análises. */
  view: "resumo" | AnalysisViewId;
  onView: (view: "resumo" | AnalysisViewId) => void;
  /** Dia de hoje, ao vivo: ainda não há paradas calculadas. */
  live: boolean;
  /** Último dia fechado, para sair do ao vivo. */
  lastDay: string | null;
  onDay: (day: string) => void;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  placesReady: boolean;
  vehicles: Vehicle[];
  onMap: (vehicleId: string) => void;
  onTrace: (vehicleId: string, plate: string, day: string) => void;
}

const plural = (count: number, one: string, many: string) => `${formatNumber(count)} ${count === 1 ? one : many}`;

/** Tempo e combustível, no dia ou no período: um índice à esquerda e uma análise por vez. */
export function AlertsAnalysis(props: Props) {
  const { insights, scopeText, onClearScope, view, onView, live, lastDay, onDay, loading, failed, onRetry, placesReady } = props;
  const groups = shownGroups(insights);
  // Uma análise de combustível lembrada de outro período não tem o que mostrar aqui: fica a visão geral.
  const chosen = viewOf(view);
  const active = chosen && (loading || groups.some((group) => group.id === chosen.group)) ? chosen : undefined;
  const blocked = live && (!active || active.needsStops);
  return (
    <div className="analysis">
      <nav className="analysis__index" aria-label="Análises">
        <button type="button" aria-current={!active ? "page" : undefined} onClick={() => onView("resumo")}><span>Visão geral</span></button>
        {groups.map((group) => (
          <section key={group.id}>
            <h3>{group.label}</h3>
            {ANALYSIS_VIEWS.filter((item) => item.group === group.id).map((item) => (
              <button key={item.id} type="button" aria-current={item.id === active?.id ? "page" : undefined} onClick={() => onView(item.id)}>
                <span>{item.label}</span>
                <b>{loading || (live && item.needsStops) ? "—" : item.headline(insights)}</b>
              </button>
            ))}
          </section>
        ))}
      </nav>
      <label className="alerts-select analysis__picker">
        <span className="sr-only">Análise</span>
        <select value={active?.id ?? "resumo"} onChange={(event) => onView(event.target.value as AnalysisViewId)}>
          <option value="resumo">Visão geral</option>
          {groups.map((group) => (
            <optgroup key={group.id} label={group.label}>
              {ANALYSIS_VIEWS.filter((item) => item.group === group.id).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </optgroup>
          ))}
        </select>
      </label>

      <div className="analysis__main">
        {scopeText ? (
          <p className="analysis__scope">Só <b>{scopeText}</b>: {plural(insights.meta.teamCount, "veículo", "veículos")}. <button type="button" onClick={onClearScope}>Ver toda a frota</button></p>
        ) : null}
        {!loading && !placesReady ? <p className="analysis__notice" role="status">Atualizando os postos. Os números ainda podem mudar.</p> : null}
        {failed ? (
          <p className="alerts-error" role="alert">Não foi possível somar este período. <button type="button" onClick={onRetry}>Tentar de novo</button></p>
        ) : loading ? (
          <GateLoader label="Somando os dias do período" />
        ) : blocked ? (
          <div className="analysis__live">
            <strong>As paradas de hoje ainda não foram calculadas</strong>
            <p>O tempo em campo, em postos e onde o carro dorme sai quando o dia fecha. Ao vivo só há o deslocamento: {formatDurationMinutes(insights.totals.movingMinutes)} e {formatNumber(insights.totals.distanceKm)} km até agora.</p>
            {lastDay ? <button type="button" className="alerts-primary" onClick={() => onDay(lastDay)}>Ver {formatDayLabel(lastDay)}</button> : null}
          </div>
        ) : active ? (
          <Ranking key={active.id} {...props} active={active} />
        ) : (
          <Overview insights={insights} onView={onView} />
        )}
      </div>
    </div>
  );
}

function Overview({ insights, onView }: { insights: StopInsights; onView: Props["onView"] }) {
  const { totals, audit } = insights;
  const parts = timeShares(insights);
  const kmPerLiter = totals.liters > 0 ? totals.cardKm / totals.liters : 0;
  const { dayCount } = insights.meta;
  const idle = insights.menosProdutivas.filter(isIdle).length;
  const outside = insights.foraDoCampo[0];
  const lateGps = audit.gpsUntil > 0 && audit.semParada.some((row) => row.events.some((event) => event.arrivedAt > audit.gpsUntil));
  const checks: Array<{ view: AnalysisViewId; text: string; detail: string }> = [
    ...(audit.unmatchedCount ? [{ view: "semParada" as const, text: plural(audit.unmatchedCount, "abastecimento sem parada no GPS", "abastecimentos sem parada no GPS"), detail: `${plural(audit.semParada.length, "equipe", "equipes")}${lateGps ? `. O GPS vai até ${formatEventTime(audit.gpsUntil)}; os de depois entram aqui` : ""}` }] : []),
    ...(audit.stationOnlyCount ? [{ view: "postoSemCartao" as const, text: plural(audit.stationOnlyCount, "parada em posto sem cartão", "paradas em posto sem cartão"), detail: plural(audit.postoSemCartao.length, "equipe", "equipes") }] : []),
    ...(idle ? [{ view: "menosProdutivas" as const, text: plural(idle, "equipe não rodou", "equipes não rodaram"), detail: insights.meta.dayCount > 1 ? "Em pelo menos um dia do período" : "O dia inteiro sem movimento" }] : []),
    ...(outside ? [{ view: "foraDoCampo" as const, text: `${outside.name || outside.plate} ficou ${formatDurationMinutes(outside.totalMinutes)} em posto e onde dorme`, detail: "O maior tempo parado fora do campo" }] : [])
  ];
  const numbers: Array<[string, string]> = [
    [audit.cardDays ? "Distância" : "Total rodado", `${formatNumber(totals.distanceKm)} km`],
    ...(audit.cardDays ? [
      ["Combustível", totals.liters > 0 ? `${formatNumber(totals.liters)} L` : "—"],
      ["Gasto no cartão", totals.spend > 0 ? formatCurrency(totals.spend) : "—"],
      ["Rendimento", kmPerLiter > 0 ? `${formatNumber(kmPerLiter, 1)} km/L` : "—"],
      ["Custo por km", totals.spend > 0 && totals.cardKm > 0 ? `R$ ${formatNumber(totals.spend / totals.cardKm, 2)}` : "—"]
    ] satisfies Array<[string, string]> : [])
  ];
  return (
    <>
      <section className="analysis__block" aria-labelledby="analysis-time">
        <h3 id="analysis-time">Onde o tempo foi gasto</h3>
        {parts.length ? (
          <>
            <div className="analysis__bar" aria-hidden="true">
              {parts.map((part) => <i key={part.id} className={`is-${part.id}`} style={{ flexGrow: part.share }} />)}
            </div>
            <ul className="analysis__parts">
              {parts.map((part) => (
                <li key={part.id}>
                  <button type="button" onClick={() => onView(part.view)}>
                    <i className={`is-${part.id}`} aria-hidden="true" />
                    <span>{part.label}</span>
                    <strong>{Math.round(part.share * 100)}%</strong>
                    <small>{formatDurationMinutes(part.minutes)}</small>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="alerts-none">Sem tempo de operação neste recorte.</p>
        )}
      </section>
      <section className="analysis__block" aria-labelledby="analysis-numbers">
        <h3 id="analysis-numbers">{audit.cardDays ? "Distância e combustível" : "Distância"}</h3>
        <dl className="analysis__numbers">{numbers.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        {!audit.cardDays ? (
          <p className="analysis__aside">Sem dados de abastecimento {dayCount > 1 ? "neste período" : "neste dia"}.</p>
        ) : audit.cardDays < dayCount ? (
          <p className="analysis__aside">Há abastecimento em {audit.cardDays} dos {dayCount} dias. Rendimento e custo por km contam só esses dias.</p>
        ) : null}
      </section>
      {checks.length ? (
        <section className="analysis__block" aria-labelledby="analysis-checks">
          <h3 id="analysis-checks">O que conferir</h3>
          <ul className="analysis__checks">
            {checks.map((check) => (
              <li key={check.view}>
                <button type="button" onClick={() => onView(check.view)}>
                  <span><strong>{check.text}</strong><small>{check.detail}</small></span>
                  <ChevronRight size={17} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function Ranking({ active, insights, vehicles, onMap, onTrace }: Props & { active: AnalysisView }) {
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const all = active.rows(insights);
  const rows = all.map((row, index) => ({ row, rank: index + 1 })).filter(({ row }) => matchesRow(row, query));
  const total = active.total?.(insights) ?? 0;
  const widest = Math.max(1, ...all.map((row) => row.totalMinutes));
  const byPlate = useMemo(() => new Map(vehicles.map((vehicle) => [plateKey(vehicle.plate), vehicle])), [vehicles]);
  const vehicleOf = (row: StopInsightRow) => byPlate.get(plateKey(row.plate));
  const nameOf = (row: StopInsightRow) => vehicleOf(row)?.team?.prefix || row.name || row.plate;
  // "Deslocamento" repetido em toda linha não diz nada: no lugar, de quem é a equipe.
  const detailOf = (row: StopInsightRow) => {
    if (active.id !== "deslocamento") return row.placeName;
    const team = vehicleOf(row)?.team;
    return [team?.supervisor, team?.base ? `base ${baseLabel(team.base)}` : ""].filter(Boolean).join(" · ") || "Sem equipe no cadastro";
  };
  const bases = active.id === "primeiroServico" ? firstServiceBases(all, (row) => vehicleOf(row)?.team?.base ?? "") : [];
  const valueOf = (row: StopInsightRow) => row.metricLabel || formatDurationMinutes(row.totalMinutes);
  const open = openId ? all.find((row) => row.vehicleId === openId) : undefined;

  if (open) {
    const vehicle = vehicleOf(open);
    const exportEvents = () =>
      downloadCsv(`pegasus-${open.plate}-${active.id}.csv`, [
        ["Placa", "Equipe", "Local", "Dia", "Entrou", "Saiu", "DuracaoMin", "NoRecorteMin"],
        ...open.events.map((event) => [
          open.plate, nameOf(open), event.placeName, event.day,
          event.kind === "moving-day" ? "" : formatEventTime(event.arrivedAt),
          event.kind === "moving-day" ? "" : formatEventTime(event.departedAt),
          String(Math.round(event.durationMinutes)), String(Math.round(event.countedMinutes ?? event.durationMinutes))
        ])
      ]);
    return (
      <section className="analysis__block">
        <button type="button" className="analysis__back" onClick={() => setOpenId(null)}><ChevronLeft size={16} aria-hidden="true" />{active.label}</button>
        <header className="analysis__title">
          <div>
            <h3>{nameOf(open)}</h3>
            <p>{[open.plate, vehicle?.team?.supervisor, valueOf(open)].filter(Boolean).join(" · ")}</p>
          </div>
          <button type="button" className="compact-button" disabled={!vehicle} title={vehicle ? undefined : "Placa fora do relatório de GPS"} onClick={() => vehicle && onMap(vehicle.id)}><MapPin size={15} aria-hidden="true" />Ver no mapa</button>
          <button type="button" className="compact-button" disabled={!open.events.length} onClick={exportEvents}>Exportar CSV</button>
        </header>
        {open.events.length ? (
          <ol className="analysis__events">
            {open.events.map((event, index) => (
              <li key={`${event.arrivedAt}-${index}`}>
                <div className="analysis__place"><strong>{event.placeName}</strong><small>{event.day ? formatDayLabel(event.day) : "—"}</small></div>
                <dl>{eventFields(event).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
                {event.day ? (
                  <button type="button" className="compact-button" disabled={!vehicle} aria-label={`Ver o percurso de ${formatDayLabel(event.day)}`} title={vehicle ? "Ver o percurso deste dia" : "Placa fora do relatório de GPS: sem percurso para exibir"} onClick={() => onTrace(open.vehicleId, open.plate, event.day)}>
                    <Route size={16} aria-hidden="true" />
                  </button>
                ) : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className="alerts-none">Não há horários detalhados desta equipe neste recorte.</p>
        )}
        <Orientation plate={open.plate} slice={active.id} />
      </section>
    );
  }

  const exportRanking = () =>
    downloadCsv(`pegasus-${active.id}.csv`, [
      ["Posicao", "Placa", "Equipe", "Supervisor", "Grupo", "Base", "Local", "Leitura", "TotalMin", "MaiorBlocoMin", "Eventos"],
      ...rows.map(({ row, rank }) => [String(rank), row.plate, nameOf(row), vehicleOf(row)?.team?.supervisor ?? "", groupOf(vehicleOf(row) ?? { plate: row.plate }), vehicleOf(row)?.team?.base ?? "", row.placeName, valueOf(row), String(Math.round(row.totalMinutes)), String(Math.round(row.durationMinutes)), String(row.events.length || row.stopCount)])
    ]);

  return (
    <section className="analysis__block">
      <header className="analysis__title">
        <div>
          <h3>{active.label}</h3>
          <p>{active.how}</p>
        </div>
        <label className="search-field analysis__find">
          <Search size={16} aria-hidden="true" />
          <input type="search" placeholder="Buscar equipe, placa ou local" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <button type="button" className="compact-button" disabled={!rows.length} onClick={exportRanking}>Exportar CSV</button>
      </header>
      {bases.length > 1 ? (
        <dl className="analysis__numbers analysis__bases" aria-label="Tempo típico por base">
          {bases.map(({ base, minutes, beyond, days }) => (
            <div key={base} title={plural(days, "saída", "saídas")}>
              <dt>{baseLabel(base)}</dt>
              <dd>
                {historyDuration(minutes)}
                <small>{beyond >= 1 ? `${historyDuration(beyond)} além da estrada` : "só o tempo de estrada"}</small>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {rows.length ? (
        <ol className="analysis__rows">
          {rows.map(({ row, rank }) => (
            <li key={row.vehicleId}>
              <button type="button" onClick={() => setOpenId(row.vehicleId)}>
                <span className="analysis__rank">{rank}</span>
                <span className="analysis__place">
                  <strong>{nameOf(row)}</strong>
                  <small>{nameOf(row) === row.plate ? "" : `${row.plate} · `}{detailOf(row)}{row.liters && active.id === "postos" ? ` · ${formatNumber(row.liters, 1)} L` : ""}</small>
                </span>
                {total > 0 ? <span className="analysis__share" title={`${((row.totalMinutes / total) * 100).toFixed(1).replace(".", ",")}% do total`}><i style={{ width: `${(row.totalMinutes / widest) * 100}%` }} /></span> : <span />}
                <span className="analysis__value"><strong>{valueOf(row)}</strong><small>{active.id === "deslocamento" || active.id === "primeiroServico" ? plural(row.events.length || row.stopCount, "dia", "dias") : plural(row.events.length || row.stopCount, "registro", "registros")}</small></span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="alerts-none">{query.trim() ? "Nenhuma equipe com essa busca." : `${active.empty}.`}</p>
      )}
    </section>
  );
}
