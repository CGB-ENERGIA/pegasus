import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { PontoResultado } from "../../server/gerenciador";
import type { DaySummary } from "../map/day-compare";
import { MIN_STOP_MINUTES, OVERTIME_TOLERANCE_MIN, scheduleRows, totalInsights, type DayInsight } from "../map/day-insights";
import { pontoDoDia, pontoNoTotal, type PontoDiaEstado } from "../map/ponto-real";
import { formatWorkdayDuration } from "../map/workday";
import { Segmented } from "./controls";
import { CareSection } from "./VehicleCare";
import { PeopleOvertime } from "./PeopleOvertime";
import { today } from "./usePonto";
import "./day-insights.css";

const clock = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" });
const weekday = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "America/Fortaleza" });
const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const km = (value: number) => `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;
const hm = (minutes: number) => formatWorkdayDuration(Math.round(minutes));
const percent = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "");
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Mesmas cores da rosca "Tempo do dia". */
const SLICE_COLORS = { moving: "#61c3d0", field: "#f2c94c", fuel: "#79b889", support: "#8aa4b8", workshop: "#5f8fe8", base: "#9b8cf0", hotel: "#c9a46a" } as const;

/** Texto do ponto num dia; null quando não há o que mostrar. */
function pontoText(state: PontoDiaEstado): string | null {
  switch (state.kind) {
    case "com-ponto": {
      const people = plural(state.pessoas, "pessoa", "pessoas");
      if (!state.extraMedio) return `Ponto: sem extra · ${people}`;
      const total = state.pessoas > 1 ? ` (total ${hm(state.extraTotal)})` : "";
      return `Ponto: +${hm(state.extraMedio)} por pessoa · ${people}${total}`;
    }
    case "em-andamento":
      return "Ponto de hoje ainda em aberto";
    case "nao-carregado":
      return `Ponto ainda não carregado${state.pontoAte ? ` (último dia: ${shortDay(state.pontoAte)})` : ""}`;
    case "sem-batida":
      return "Ponto: ninguém bateu neste dia";
    default:
      return null;
  }
}

type DaysView = "team" | "people";
const VIEW_KEY = "pegasus.insightsView";
const readView = (): DaysView => {
  try {
    return localStorage.getItem(VIEW_KEY) === "people" ? "people" : "team";
  } catch {
    return "team";
  }
};

interface Props {
  plate: string;
  /** Código da equipe (ex.: MA-BCB-O006M), o mesmo do Gerenciador de Equipes. */
  prefix: string;
  /** Ponto real, do Gerenciador de Equipes: null enquanto carrega. */
  ponto: PontoResultado | null;
  pontoLoading: boolean;
  label: string;
  sortedDays: string[];
  days: Array<Pick<DaySummary, "day" | "insight" | "workday">>;
  loading: boolean;
  onClose: () => void;
}

/** O que vai embaixo do número das horas extras. */
export function overtimeNote(days: DayInsight[]): string {
  const total = totalInsights(days);
  if (days.length === 1) {
    if (days[0].inProgress) return "a jornada ainda está em andamento";
    return total.overtimeMinutes > 0 ? "acima da carga de trabalho do dia, pelo GPS" : "a jornada não passou da carga de trabalho, pelo GPS";
  }
  return total.overtimeMinutes > 0 ? `em ${plural(total.overtimeDays, "dia", "dias")} acima da carga de trabalho, pelo GPS` : "nenhum dia passou da carga de trabalho, pelo GPS";
}

/** Janela do botão (i): horas extras estimadas, dia a dia, onde o tempo foi e como a conta é feita. */
export function DayInsightsModal({ plate, prefix, ponto, pontoLoading, label, sortedDays, days, loading, onClose }: Props) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState<DaysView>(readView);
  const chooseView = (next: DaysView) => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Sem armazenamento: vale só enquanto a janela está aberta.
    }
  };
  const total = useMemo(() => totalInsights(days.map((item) => item.insight)), [days]);
  const single = sortedDays.length === 1;
  const noWorkday = !loading && total.daysWithWorkday === 0;

  const gpsByDay = useMemo(() => new Map(days.map((item) => [item.day, item.insight.inProgress ? null : item.insight.overtimeMinutes] as const)), [days]);
  const pontoTotal = useMemo(() => pontoNoTotal(ponto, sortedDays, gpsByDay, today()), [ponto, sortedDays, gpsByDay]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const range = sortedDays.length > 1 ? `${shortDay(sortedDays[0])} a ${shortDay(sortedDays[sortedDays.length - 1])}` : shortDay(sortedDays[0] ?? "");
  // Mesma escala em todos os dias, para as barras poderem ser comparadas.
  const longest = Math.max(0, ...days.map((item) => item.insight.workedMinutes ?? 0));
  const scale = Math.max(12 * 60, Math.ceil(longest / 60) * 60);
  const ticks = Array.from({ length: Math.floor(scale / 240) + 1 }, (_, index) => index * 4);

  const slices = [
    { id: "moving", name: "Deslocando", minutes: total.movingMinutes, color: SLICE_COLORS.moving },
    { id: "field", name: "Em serviço (campo)", minutes: total.fieldMinutes, color: SLICE_COLORS.field },
    { id: "fuel", name: "Em postos", minutes: total.fuelMinutes, color: SLICE_COLORS.fuel },
    { id: "support", name: "Ponto de apoio", minutes: total.supportMinutes, color: SLICE_COLORS.support },
    { id: "workshop", name: "Na oficina", minutes: total.workshopMinutes, color: SLICE_COLORS.workshop },
    { id: "base", name: "Na base", minutes: total.baseMinutes, color: SLICE_COLORS.base },
    { id: "hotel", name: "No hotel", minutes: total.hotelMinutes, color: SLICE_COLORS.hotel }
  ];
  const sliceTotal = slices.reduce((sum, slice) => sum + slice.minutes, 0);

  return createPortal(
    <div className="insights-modal" onClick={onClose}>
      <div className={`insights-modal__panel ${view === "people" || noWorkday ? "is-wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(event) => event.stopPropagation()}>
        <header>
          <div>
            <h2 id={titleId}>Resumo da operação</h2>
            <p>
              <strong>{plate}</strong>
              {label ? ` · ${label}` : ""} · {range}
            </p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Fechar">
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="insights-modal__body">
          {loading ? (
            <p className="insights-empty">{single ? "Carregando o dia…" : "Carregando os dias…"}</p>
          ) : noWorkday ? (
            <>
              <p className="insights-empty">Não foi possível reconhecer a jornada {single ? "neste dia" : "nos dias escolhidos"} pelo GPS.</p>
              {/* O ponto das pessoas não depende do veículo: sem GPS é quando ele mais faz falta. */}
              <section aria-label="Hora extra por pessoa">
                <h3>Hora extra por pessoa</h3>
                <PeopleOvertime prefix={prefix} days={sortedDays} />
              </section>
              <CareSection plate={plate} />
            </>
          ) : (
            <>
              <section className={`insights-hero ${total.overtimeMinutes > 0 ? "has-extra" : ""}`} aria-label="Horas extras">
                <div>
                  <span>Horas extras estimadas</span>
                  <strong>{total.overtimeMinutes > 0 ? hm(total.overtimeMinutes) : "Nenhuma"}</strong>
                  <small>{overtimeNote(days.map((item) => item.insight))}</small>
                  {pontoTotal ? (
                    <p className="insights-hero__ponto">
                      <strong>Pelo ponto: {pontoTotal.extraMedio ? `+${hm(pontoTotal.extraMedio)} por pessoa` : "sem extra"}</strong>
                      {pontoTotal.extraTotal ? ` · ${hm(pontoTotal.extraTotal)} somando as pessoas` : ""}
                      <small>
                        {single ? "No mesmo dia" : pontoTotal.dias === pontoTotal.de ? "Nos mesmos dias" : `Nos ${pontoTotal.dias} de ${pontoTotal.de} dias com ponto`}, o GPS marca +{hm(pontoTotal.gpsNosMesmosDias)}.
                      </small>
                    </p>
                  ) : pontoLoading ? (
                    <p className="insights-hero__ponto is-muted">Buscando o ponto…</p>
                  ) : null}
                </div>
                <dl>
                  <div>
                    <dt>Jornada</dt>
                    <dd>{hm(total.workedMinutes)}</dd>
                  </div>
                  {single ? null : (
                    <div>
                      <dt>Dias</dt>
                      <dd>{total.daysWithWorkday}</dd>
                    </div>
                  )}
                  <div>
                    <dt>Rodou</dt>
                    <dd>{km(total.km)}</dd>
                  </div>
                </dl>
              </section>

              <section aria-label="Dia a dia">
                <div className="insights-days__head">
                  <h3>Dia a dia</h3>
                  <Segmented
                    label="Ver as horas"
                    value={view}
                    onChange={chooseView}
                    options={[{ value: "team", label: "Pelo veículo" }, { value: "people", label: "Hora extra por pessoa" }]}
                  />
                </div>
                {view === "people" ? <PeopleOvertime prefix={prefix} days={sortedDays} /> : <>
                {ponto && !ponto.ok && ponto.motivo === "indisponivel" ? <p className="insights-aside">Não foi possível buscar o ponto agora; mostrando só o GPS.</p> : null}
                <div className="insights-axis" aria-hidden="true">
                  {ticks.map((hour) => (
                    <span key={hour} style={{ left: `${((hour * 60) / scale) * 100}%` }}>
                      {hour}h
                    </span>
                  ))}
                </div>
                <ol className="insights-days">
                  {sortedDays.map((day) => {
                    const summary = days.find((item) => item.day === day);
                    const insight = summary?.insight;
                    const dayLabel = weekday.format(new Date(`${day}T12:00:00-03:00`));
                    if (!insight || insight.workedMinutes === null) {
                      return (
                        <li key={day} className="is-empty">
                          <strong>{dayLabel}</strong>
                          <span>sem dados neste dia</span>
                        </li>
                      );
                    }
                    const extra = insight.overtimeMinutes ?? 0;
                    const regular = Math.max(0, insight.workedMinutes - extra);
                    const load = insight.scheduledMinutes;
                    const workday = summary?.workday;
                    return (
                      <li key={day}>
                        <strong>{dayLabel}</strong>
                        <div
                          className="insights-bar"
                          role="img"
                          aria-label={`Jornada ${hm(insight.workedMinutes)}, carga ${hm(load)}${extra ? `, extra ${hm(extra)}` : ""}`}
                          style={{ ["--grid" as string]: `${(240 / scale) * 100}%` }}
                        >
                          <i className="is-regular" style={{ width: `${(regular / scale) * 100}%` }} />
                          <i className="is-extra" style={{ left: `${(regular / scale) * 100}%`, width: `${(extra / scale) * 100}%` }} />
                          {load > 0 ? <b style={{ left: `${(load / scale) * 100}%` }} /> : null}
                        </div>
                        <div className="insights-day__nums">
                          <span>{hm(insight.workedMinutes)}</span>
                          <em className={extra ? "has-extra" : ""}>{insight.inProgress ? "em andamento" : extra ? `+${hm(extra)}` : "sem extra"}</em>
                        </div>
                        <small>
                          {workday ? `${clock.format(workday.start)} → ${workday.end ? clock.format(workday.end) : "agora"}` : ""}
                          {insight.lunchMinutes ? ` · almoço ${insight.lunchEstimated ? "estimado " : ""}${hm(insight.lunchMinutes)}` : ""}
                          {load > 0 ? ` · carga ${hm(load)}` : " · sem carga: tudo é extra"}
                        </small>
                        {(() => {
                          const state = pontoDoDia(ponto, day, insight.inProgress ? null : insight.overtimeMinutes, today());
                          const text = pontoText(state);
                          if (!text && !pontoLoading) return null;
                          return (
                            <p className={`insights-day__ponto ${state.kind === "com-ponto" ? "" : "is-muted"}`}>
                              {text ?? "Ponto: buscando…"}
                              {state.kind === "com-ponto" && state.divergencia ? <em>GPS e ponto diferem em {hm(state.divergencia)}</em> : null}
                            </p>
                          );
                        })()}
                      </li>
                    );
                  })}
                </ol>
                <p className="insights-legend-line">
                  <i className="is-regular" /> dentro da carga <i className="is-extra" /> hora extra <b /> fim da carga do dia
                </p>
                </>}
              </section>

              <section aria-label="Onde o tempo foi">
                <h3>Onde o tempo foi</h3>
                <div className="insights-stack" role="img" aria-label="Divisão da jornada">
                  {slices
                    .filter((slice) => slice.minutes > 0)
                    .map((slice) => (
                      <i key={slice.id} style={{ flexGrow: slice.minutes, background: slice.color }} />
                    ))}
                </div>
                <ul className="insights-slices">
                  {slices
                    .filter((slice) => slice.minutes > 0 || slice.id === "fuel" || slice.id === "moving")
                    .map((slice) => (
                      <li key={slice.id}>
                        <i style={{ background: slice.color }} aria-hidden="true" />
                        <span>
                          {slice.name}
                          {slice.id === "fuel" ? <small className="insights-slices__hint"> · paradas de {MIN_STOP_MINUTES} min ou mais</small> : null}
                        </span>
                        <strong>{slice.id === "fuel" && total.fuelStops === 0 ? "nenhuma" : hm(slice.minutes)}</strong>
                        <small>
                          {slice.id === "fuel" && total.fuelStops > 0 ? `${plural(total.fuelStops, "parada", "paradas")} · ` : ""}
                          {slice.minutes > 0 ? percent(slice.minutes, sliceTotal) : ""}
                        </small>
                      </li>
                    ))}
                </ul>
                {total.lunchMinutes > 0 ? <p className="insights-aside">Almoço fora da jornada: {hm(total.lunchMinutes)}{total.estimatedLunchMinutes === 0 ? "" : total.estimatedLunchMinutes === total.lunchMinutes ? ", estimado" : `, ${hm(total.estimatedLunchMinutes)} estimadas`}.</p> : null}
              </section>

              <CareSection plate={plate} />

              <section aria-label="Como calculamos" className="insights-how">
                <h3>Como calculamos</h3>
                <ul className="insights-schedule">
                  {scheduleRows().map((row) => (
                    <li key={row.label}>
                      <strong>{row.label}</strong>
                      <span>
                        {row.windows.length ? row.windows.map((window) => <code key={window}>{window}</code>) : <em>tudo é hora extra</em>}
                      </span>
                      <b>{row.minutes ? `carga ${hm(row.minutes)}` : "carga 0h"}</b>
                    </li>
                  ))}
                </ul>
                <ul className="insights-notes">
                  <li>
                    <strong>Jornada</strong> é o tempo da equipe em atividade, da saída de onde dormiu até a chegada, sem o almoço e sem o descanso.
                  </li>
                  <li>
                    <strong>Almoço estimado:</strong> quando o carro fica parado do fim da manhã até a tarde, o GPS não mostra o almoço. Se o dia não tinha SI no SGPO, saem as 2 horas da regra.
                  </li>
                  <li>
                    <strong>Hora extra</strong> é o que a jornada passa da carga do dia. Até {OVERTIME_TOLERANCE_MIN} minutos por dia não contam; passando disso, conta tudo.
                  </li>
                  <li>Dias ainda em andamento aparecem, mas ficam fora da soma das extras.</li>
                  <li>
                    <strong>Postos:</strong> só aparecem paradas de {MIN_STOP_MINUTES} minutos ou mais. Um abastecimento rápido não é registrado pelo GPS.
                  </li>
                  <li>
                    <strong>Ponto:</strong> vem do Gerenciador de Equipes, que recebe a planilha do ponto por carga. Os dias mais recentes (principalmente o de hoje) podem ainda não ter ponto. A extra do ponto é o saldo de cada pessoa acima de {OVERTIME_TOLERANCE_MIN} minutos, e o valor mostrado é a média da equipe.
                  </li>
                  <li>O GPS é uma estimativa feita pelo veículo e não substitui o ponto das pessoas.</li>
                </ul>
              </section>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
