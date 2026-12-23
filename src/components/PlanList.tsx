import { MapPin } from "lucide-react";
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

function summary(works: PlannedWork[]) {
  const done = works.filter((work) => DONE.has(work.status)).length;
  const total = `${works.length} ${works.length === 1 ? "obra" : "obras"}`;
  return done ? `${total}, ${done} ${done === 1 ? "concluída" : "concluídas"}` : total;
}

/** Como a obra escolhida é chamada no mapa. */
export const workLabel = (work: Pick<PlannedWork, "city" | "suspect">) => `${work.city ?? "Obra"}${work.suspect ? " (local suspeito)" : ""}`;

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

/** Obras programadas no SGPO para a equipe do veículo, na ordem do dia. Clique marca o local no mapa. */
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
            const content = (
              <>
                <span className="plan-order" aria-hidden="true">
                  {work.order}
                </span>
                <span className="plan-main">
                  <b>
                    {work.city ?? "Obra programada"}
                    {mappable ? <MapPin size={12} aria-hidden="true" /> : null}
                  </b>
                  <small>
                    {work.time ?? "sem horário"}
                    {work.latitude === null ? " · sem localização" : ""}
                  </small>
                  {work.suspect ? (
                    <small className="plan-suspect">Localização suspeita: longe das outras obras do município. Conferir no SGPO.</small>
                  ) : null}
                  {active && selectedDistanceKm !== null ? (
                    <small className="plan-distance">
                      {selectedDistanceKm.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km do trajeto do veículo
                    </small>
                  ) : null}
                </span>
                <span className={`plan-status plan-status-${work.status.toLowerCase()}`}>{statusLabel(work.status)}</span>
              </>
            );
            return (
              <li key={work.id}>
                {mappable ? (
                  <button
                    type="button"
                    className="plan-pick"
                    aria-pressed={active}
                    title="Mostrar este local no mapa"
                    onClick={() => onSelect?.(active ? null : work)}
                  >
                    {content}
                  </button>
                ) : (
                  content
                )}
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
