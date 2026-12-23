import { ExternalLink, MapPin } from "lucide-react";
import { historyDuration } from "../map/day-history";
import { workInfo } from "../map/work-info";
import type { PlannedWork, TeamPlan } from "../types";

const STATUS_LABEL: Record<string, string> = {
  PROGRAMADA: "Programada",
  ANDAMENTO: "Em andamento",
  CONCLUIDA: "Concluída",
  OBRA_CONCLUIDA: "Obra concluída",
  INCIDENTE: "Incidente"
};

const DONE = new Set(["CONCLUIDA", "OBRA_CONCLUIDA"]);

function statusLabel(status: string) {
  return STATUS_LABEL[status] ?? status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, " ");
}

function summary(all: PlannedWork[]) {
  const works = all.filter((work) => !workInfo(work).dayOff);
  if (!works.length) return null;
  const done = works.filter((work) => DONE.has(work.status)).length;
  const total = `${works.length} ${works.length === 1 ? "obra" : "obras"}`;
  return done ? `${total}, ${done} ${done === 1 ? "concluída" : "concluídas"}` : total;
}

/** Como a obra escolhida é chamada no mapa. */
export const workLabel = (work: Pick<PlannedWork, "city" | "suspect" | "estimated">) => `${work.city ?? "Obra"}${work.suspect ? " (local suspeito)" : work.estimated ? " (local estimado)" : ""}`;

/** Mais longe que isto da cidade da obra, o ponto estimado pode não ser o dela. */
const FAR_FROM_CITY_KM = 30;

interface PlanListProps {
  team: TeamPlan | null;
  /** A leitura do SGPO está velha ou falhou. */
  stale: boolean;
  /** Obra escolhida na lista (destaque no mapa). */
  selectedId?: number | null;
  onSelect?: (work: PlannedWork | null) => void;
  /** Distância, em km, do local escolhido até o trajeto do veículo. */
  selectedDistanceKm?: number | null;
}

/** Obras programadas no SGPO para a equipe do veículo, na ordem do dia. Clique abre as informações e marca o local no mapa. */
export function PlanList({ team, stale, selectedId = null, onSelect, selectedDistanceKm = null }: PlanListProps) {
  return (
    <section className="plan-list" aria-label="Programação do dia">
      <div className="plan-list-head">
        <small>Programação do dia</small>
        {team?.works.length ? <b>{summary(team.works)}</b> : null}
      </div>
      {stale ? <p className="plan-list-stale">Dados do SGPO desatualizados.</p> : null}
      {team?.works.length ? (
        <ol>
          {team.works.map((work) => {
            // A suspeita também abre: ver onde ela caiu é o que ajuda a corrigir o cadastro.
            const mappable = work.latitude !== null && work.longitude !== null && Boolean(onSelect);
            const active = selectedId === work.id;
            const info = workInfo(work);
            // Nota e PEP ficam à vista e fora do botão, para dar para selecionar e copiar.
            const rows = [["Nota", info.note], ["PEP", info.pep], ...(active ? info.details : [])].filter((row): row is [string, string] => Boolean(row[1]));
            const content = (
              <>
                <span className="plan-order" aria-hidden="true">
                  {work.order}
                </span>
                <span className="plan-main">
                  <b>
                    {info.dayOff ?? work.city ?? "Obra programada"}
                    {mappable ? <MapPin size={12} aria-hidden="true" /> : null}
                  </b>
                  {info.dayOff ? null : (
                    <small>
                      {work.time ?? "sem horário"}
                      {work.latitude === null ? " · sem localização" : work.estimated ? " · local estimado" : ""}
                    </small>
                  )}
                  {work.suspect ? (
                    <small className="plan-suspect">Localização suspeita: longe das outras obras do município. Conferir no SGPO.</small>
                  ) : null}
                  {active && selectedDistanceKm !== null && !work.estimated ? (
                    <small className="plan-distance">
                      {selectedDistanceKm < 0.05 ? "No trajeto do veículo" : `${selectedDistanceKm.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km do trajeto do veículo`}
                    </small>
                  ) : null}
                </span>
                {info.dayOff ? null : <span className={`plan-status plan-status-${work.status.toLowerCase()}`}>{statusLabel(work.status)}</span>}
              </>
            );
            return (
              <li key={work.id} className={active ? "is-open" : undefined}>
                {onSelect && !info.dayOff ? (
                  <button
                    type="button"
                    className="plan-pick"
                    aria-pressed={active}
                    title={mappable ? "Ver informações e mostrar no mapa" : "Ver informações da obra"}
                    onClick={() => onSelect(active ? null : work)}
                  >
                    {content}
                  </button>
                ) : (
                  content
                )}
                {rows.length || (active && mappable) ? (
                  <div className="plan-details">
                    {active && work.estimated ? (
                      <p className="plan-estimated">
                        Onde o carro mais ficou parado: <b>{historyDuration(work.estimated.minutes)}</b>
                        {work.city && work.estimated.cityKm !== null && work.estimated.cityKm > FAR_FROM_CITY_KM ? `, a ${Math.round(work.estimated.cityKm)} km de ${work.city}` : ""}. O SGPO não informa o local.
                      </p>
                    ) : null}
                    <dl>
                      {rows.map(([label, value]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                    {active && mappable ? (
                      <a href={`https://www.google.com/maps/search/?api=1&query=${work.latitude},${work.longitude}`} target="_blank" rel="noopener noreferrer">
                        <ExternalLink size={12} aria-hidden="true" /> Abrir no Google Maps
                      </a>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="plan-list-empty">Sem programação neste dia.</p>
      )}
    </section>
  );
}
