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

interface PlanListProps {
  team: TeamPlan | null;
  /** A leitura do SGPO está velha ou falhou. */
  stale: boolean;
}

/** Obras programadas no SGPO para a equipe do veículo, na ordem do dia. */
export function PlanList({ team, stale }: PlanListProps) {
  return (
    <section className="plan-list" aria-label="Programação do dia">
      <div className="plan-list-head">
        <small>Programação do dia</small>
        {team?.works.length ? <b>{summary(team.works)}</b> : null}
      </div>
      {stale ? <p className="plan-list-stale">Dados do SGPO desatualizados.</p> : null}
      {team?.works.length ? (
        <ol>
          {team.works.map((work) => (
            <li key={work.id}>
              <span className="plan-order" aria-hidden="true">
                {work.order}
              </span>
              <span className="plan-main">
                <b>{work.city ?? "Obra programada"}</b>
                <small>
                  {work.time ?? "sem horário"}
                  {work.latitude === null ? " · sem localização" : ""}
                </small>
              </span>
              <span className={`plan-status plan-status-${work.status.toLowerCase()}`}>{statusLabel(work.status)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="plan-list-empty">Sem programação neste dia.</p>
      )}
    </section>
  );
}
