import { useMemo } from "react";
import { peopleTable } from "../map/ponto-pessoas";
import { today, usePontoPessoas } from "./usePonto";

const weekday = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "America/Fortaleza" });
const dayLabel = (day: string) => weekday.format(new Date(`${day}T12:00:00-03:00`));

/** Quanto cada pessoa da equipe gerou de hora extra em cada dia, pelo ponto do Gerenciador de Equipes. */
export function PeopleOvertime({ prefix, days }: { prefix: string; days: string[] }) {
  const { ponto, loading } = usePontoPessoas(true, prefix, days[0], days[days.length - 1]);
  const table = useMemo(() => (ponto?.ok ? peopleTable(ponto.ponto, days, today()) : null), [ponto, days]);

  if (!prefix) return <p className="insights-aside">Este veículo não tem uma equipe do Gerenciador ligada a ele.</p>;
  if (loading) return <p className="insights-aside">Buscando o ponto de cada pessoa…</p>;
  if (!table)
    return (
      <p className="insights-aside">
        {ponto && !ponto.ok && ponto.motivo === "nao-configurado"
          ? "O ponto do Gerenciador de Equipes ainda não está ligado ao Pegasus."
          : "Não foi possível buscar o ponto agora. Feche e abra esta janela para tentar de novo."}
      </p>
    );
  if (!table.rows.length) return <p className="insights-aside">O Gerenciador não tem ninguém na equipe {prefix}.</p>;

  return (
    <>
      <div className="people-overtime" tabIndex={0} role="region" aria-label="Hora extra por pessoa e por dia">
        <table>
          <thead>
            <tr>
              <th scope="col">Pessoa</th>
              {days.map((day) => (
                <th key={day} scope="col">{dayLabel(day)}</th>
              ))}
              <th scope="col">Total</th>
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, index) => (
              <tr key={`${row.name}-${index}`}>
                <th scope="row">
                  {row.name}
                  {row.role ? <small>{row.role}</small> : null}
                </th>
                {row.cells.map((cell) => (
                  <td key={cell.day} className={`is-${cell.state}`}>
                    <span>{cell.text}</span>
                    {cell.clock ? <small>{cell.clock}</small> : null}
                  </td>
                ))}
                <td className={row.total ? "is-extra" : "is-none"}>
                  <span>{row.total ?? "sem extra"}</span>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Equipe</th>
              {table.dayTotals.map((value, index) => (
                <td key={days[index]}>{value ?? "–"}</td>
              ))}
              <td>{table.total ?? "–"}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="insights-aside">Pelo ponto do Gerenciador de Equipes, com quem está na equipe hoje. (+1) é saída depois da meia-noite, contada no dia em que a jornada começou.</p>
    </>
  );
}
