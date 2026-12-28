import type { TeamDaysView } from "../map/team-days";
import "./team-days.css";

/** Quem da equipe trabalha hoje e amanhã. */
export function TeamDays({ view }: { view: TeamDaysView }) {
  return (
    <section className="team-days" aria-label="Equipe hoje e amanhã">
      <table>
        <thead>
          <tr>
            <th scope="col">Pessoa</th>
            {(["Hoje", "Amanhã"] as const).map((label, index) => (
              <th key={label} scope="col">
                {label}
                <small>{view.headings[index]}</small>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {view.rows.map((row, index) => (
            <tr key={`${row.name}-${index}`}>
              <th scope="row">
                {row.name}
                {row.role ? <small>{row.role}</small> : null}
              </th>
              {row.days.map((day, column) => (
                <td key={column} className={day.works ? "is-working" : ""}>
                  {day.text}
                  {day.notices.map((notice) => (
                    <em key={notice.text} title={notice.title}>{notice.text}</em>
                  ))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p>Pela Escala e pelo ponto do Gerenciador de Equipes. O horário é o de entrada; quem ajusta é o supervisor.</p>
    </section>
  );
}
