import { useMemo } from "react";
import { Moon, SatelliteDish, Timer, UtensilsCrossed } from "lucide-react";
import type { Coordinate, Hotel, StopPoint } from "../types";
import { nearestBase } from "../map/bases";
import { dayHistory, historyDuration, type HistoryTone } from "../map/day-history";
import { nearestHotel } from "../map/hotels";
import type { TimelineEntry } from "../map/last-signal";
import { placeName } from "../map/place-name";
import { formatWorkdayDuration, type Workday } from "../map/workday";
import { Switch } from "./controls";
import "./day-history.css";

/** As mesmas cores da rosca "Tempo do dia". */
const TONES: Record<HistoryTone, { label: string; color: string }> = {
  moving: { label: "rodando", color: "#61c3d0" },
  onPlan: { label: "na programação", color: "#8fd14f" },
  offPlan: { label: "fora da programação", color: "#ef7a45" },
  workshop: { label: "na oficina", color: "#5f8fe8" },
  field: { label: "em campo", color: "#f2c94c" },
  base: { label: "na base", color: "#9b8cf0" },
  fuel: { label: "em postos", color: "#79b889" },
  hotel: { label: "em hotéis", color: "#c9a46a" },
  support: { label: "no ponto de apoio", color: "#8aa4b8" },
  silent: { label: "sem sinal", color: "#877a7d" },
  meal: { label: "almoço, fora da jornada", color: "#c9a46a" },
  rest: { label: "descanso, fora da jornada", color: "#877a7d" },
  brief: { label: "em paradas curtas", color: "#a39b9d" },
  edge: { label: "", color: "var(--chalk-faint)" }
};

const km = (value: number) => `${value.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;

interface Props {
  entries: readonly TimelineEntry[];
  workday: Workday | null;
  /** O veículo não rodou no dia. */
  idle: boolean;
  distanceKm: number;
  route: Coordinate[];
  hotels: Hotel[];
  /** Paradas de 5 a 14 min do dia; aparecem só com `showBrief`. */
  brief: StopPoint[];
  showBrief: boolean;
  onToggleBrief: () => void;
  /** Leva o carro até o ponto no mapa e abre a janela dele. */
  onOpen: (stop: StopPoint, label: string) => void;
}

/** O dia do veículo do começo ao fim: a barra do dia, os lugares e o que foi rodado entre eles. */
export function DayHistory({ entries, workday, idle: still, distanceKm, route, hotels, brief, showBrief, onToggleBrief, onOpen }: Props) {
  // Um sinal solto num dia parado vira uma jornada de um minuto: não é dia trabalhado.
  const idle = still || (distanceKm < 0.1 && workday !== null && workday.end !== null && workday.minutes <= 1);
  const day = useMemo(
    () =>
      dayHistory({
        entries,
        workday,
        idle,
        now: Date.now(),
        route,
        brief: showBrief ? brief : [],
        names: {
          base: (at) => {
            const base = nearestBase(at.latitude, at.longitude);
            return base ? `Base ${base.name}` : null;
          },
          hotel: (at) => nearestHotel(at.latitude, at.longitude, hotels, 700)?.hotel.name ?? null,
          place: placeName
        }
      }),
    [brief, entries, hotels, idle, route, showBrief, workday]
  );
  const legend = useMemo(() => {
    const totals = new Map<HistoryTone, number>();
    for (const part of day.bar) totals.set(part.tone, (totals.get(part.tone) ?? 0) + part.minutes);
    return [...totals];
  }, [day]);

  return (
    <>
      <dl className="day-history__totals">
        <div>
          <dt>Jornada</dt>
          <dd>{idle ? "Não rodou" : workday ? formatWorkdayDuration(workday.minutes) : "–"}</dd>
          {workday && workday.end === null ? <small>em andamento</small> : null}
        </div>
        <div>
          <dt>Rodou</dt>
          <dd>{km(distanceKm)}</dd>
        </div>
        <div>
          <dt>Parado</dt>
          <dd>{day.parked.count ? historyDuration(day.parked.minutes) : "–"}</dd>
          {day.parked.count ? <small>em {day.parked.count} {day.parked.count === 1 ? "ponto" : "pontos"}</small> : null}
        </div>
      </dl>
      {day.bar.length ? (
        <>
          <div className="day-history__bar" role="img" aria-label={`O dia em ordem: ${day.bar.map((part) => `${TONES[part.tone].label} ${historyDuration(part.minutes)}`).join(", ")}`}>
            {day.bar.map((part, index) => (
              <i key={index} title={`${TONES[part.tone].label}, ${historyDuration(part.minutes)}`} style={{ flexGrow: part.minutes, background: TONES[part.tone].color }} className={part.tone === "meal" || part.tone === "rest" ? "is-off" : ""} />
            ))}
          </div>
          <ul className="day-history__legend">
            {legend.map(([tone, minutes]) => (
              <li key={tone}>
                <i style={{ background: TONES[tone].color }} className={tone === "meal" || tone === "rest" ? "is-off" : ""} aria-hidden="true" />
                {TONES[tone].label} <b>{historyDuration(minutes)}</b>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {brief.length ? (
        <div className="day-history__switch">
          <Switch icon={<Timer size={15} aria-hidden="true" />} label={`${brief.length} ${brief.length === 1 ? "parada curta" : "paradas curtas"}, de 5 a 14 min`} on={showBrief} onToggle={onToggleBrief} />
        </div>
      ) : null}
      {day.rows.length ? (
        <ol className="day-history">
          {day.rows.map((row) =>
            row.kind === "trip" ? (
              <li key={row.key} className="day-history__trip">
                <span />
                <i aria-hidden="true" />
                <p>
                  {km(row.km)}
                  {row.timeUnsure ? ", com o horário impreciso" : row.minutes ? ` em ${historyDuration(row.minutes)}` : ""}
                  {row.brief.length ? `, com ${historyDuration(row.briefMinutes)} em ${row.brief.length === 1 ? "1 parada curta" : `${row.brief.length} paradas curtas`}` : ""}
                  {row.onlyLeg ? ", sem paradas de 15 min ou mais" : ""}
                  {row.lostKm >= 0.1 ? (
                    <em title="O GPS pulou de um ponto ao outro: o caminho entre eles não foi registrado">
                      <SatelliteDish size={12} aria-hidden="true" /> {km(row.lostKm)} sem caminho registrado
                    </em>
                  ) : null}
                  {row.glitchKm >= 0.1 ? (
                    <em title="Rápido demais para ser estrada: não entrou nos km deste trecho">
                      <SatelliteDish size={12} aria-hidden="true" /> o GPS pulou {km(row.glitchKm)}, fora da conta
                    </em>
                  ) : null}
                </p>
                {row.brief.map((item) => (
                  <button key={item.key} type="button" className="day-history__brief" title="Mostrar no mapa" onClick={() => onOpen(item.stop, `${item.time}, ${item.title}`)}>
                    <time>{item.time}</time>
                    <i aria-hidden="true" />
                    <span>{item.title}</span>
                    <b>{item.duration}</b>
                  </button>
                ))}
              </li>
            ) : (
              <li key={row.key} className={`day-history__place${row.silent ? " is-silent" : ""}`}>
                <button type="button" title="Mostrar no mapa" onClick={() => onOpen(row.stop, `${row.time}, ${row.title}`)}>
                  <time>{row.time}</time>
                  <i aria-hidden="true" style={{ background: TONES[row.tone].color }} />
                  <span>
                    <strong>{row.title}</strong>
                    <small>
                      {row.tone === "meal" ? <UtensilsCrossed size={11} aria-hidden="true" /> : null}
                      {row.note}
                    </small>
                    {row.silent ? <small className="day-history__silent">O rastreador parou de enviar. Não dá para saber o que o veículo fez depois disso.</small> : null}
                  </span>
                  {row.duration ? (
                    <b>
                      {row.duration}
                      {row.stay ? <small>{row.stay}</small> : null}
                    </b>
                  ) : null}
                </button>
              </li>
            )
          )}
        </ol>
      ) : (
        <p className="history-empty-copy">Sem eventos de parada neste percurso. Reproduza a rota no mapa ou aguarde o carregamento do dia.</p>
      )}
      {day.before || day.after || day.outsideKm >= 1 ? (
        <p className="day-history__rest">
          <Moon size={13} aria-hidden="true" />
          <span>
            {day.before ? <>Antes da jornada: {day.before}.</> : null} {day.after ? <>Depois: {day.after}.</> : null}
            {day.outsideKm >= 1 ? <> Rodou mais <b>{km(day.outsideKm)}</b> fora da jornada, já somados no total do dia.</> : null}
          </span>
        </p>
      ) : null}
    </>
  );
}
