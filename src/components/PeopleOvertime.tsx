import { useMemo, useState, type CSSProperties } from "react";
import { ChevronLeft, ChevronRight, Clock, TriangleAlert } from "lucide-react";
import { EXTRA_LIMIT_MIN, peopleTable, shiftWeek, weekLabel, weekOf, weekSummary, type PersonDay } from "../map/ponto-pessoas";
import { formatWorkdayDuration } from "../map/workday";
import { today, usePontoPessoas, useSiEquipe } from "./usePonto";

const weekday = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "America/Fortaleza" });
const dayLabel = (day: string) => `${weekday.format(new Date(`${day}T12:00:00-03:00`)).replace(".", "")} ${day.slice(8, 10)}`;

const CLOCKS_KEY = "pegasus.overtimeClocks";
const readClocks = () => {
  try {
    return localStorage.getItem(CLOCKS_KEY) === "1";
  } catch {
    return false;
  }
};

/** Do mais claro ao mais forte: 4h de hora extra num dia já é o tom cheio. */
const heat = (minutes: number) => ({ "--heat": `${Math.round(6 + Math.min(1, minutes / (EXTRA_LIMIT_MIN * 2)) * 30)}%` }) as CSSProperties;

function DayCell({ cell }: { cell: PersonDay }) {
  return (
    <td className={`is-${cell.state}`} style={cell.minutes > 0 ? heat(cell.minutes) : undefined}>
      <span>
        {cell.over ? <TriangleAlert size={12} role="img" aria-label="Passou do limite do dia" /> : null}
        {cell.text}
      </span>
      {cell.lunch ? <em className={cell.lunch.alert ? "is-alert" : ""}>{cell.lunch.text}</em> : null}
      {cell.alerts.map((alert) => (
        <em key={alert.code} className="is-alert" title={alert.title}>{alert.text}</em>
      ))}
      {cell.clock ? <small>{cell.clock}</small> : null}
    </td>
  );
}

/** Quanto cada pessoa da equipe gerou de hora extra na semana e em cada dia, pelo ponto do Gerenciador de Equipes. */
export function PeopleOvertime({ prefix, days }: { prefix: string; days: string[] }) {
  // Começa na semana do último dia comparado; as setas andam semana a semana.
  const [week, setWeek] = useState(() => weekOf(days[days.length - 1] ?? today()));
  const { ponto, loading } = usePontoPessoas(true, prefix, week[0], week[6]);
  const { si } = useSiEquipe(prefix, week[0], week[6]);
  const table = useMemo(() => (ponto?.ok ? peopleTable(ponto.ponto, week, today(), si?.ok ? si.dias : null) : null), [ponto, si, week]);
  const [clocks, setClocks] = useState(readClocks);
  const toggleClocks = () => {
    const next = !clocks;
    setClocks(next);
    try {
      localStorage.setItem(CLOCKS_KEY, next ? "1" : "0");
    } catch {
      // Sem armazenamento: vale só enquanto a janela está aberta.
    }
  };

  if (!prefix) return <p className="insights-aside">Este veículo não tem uma equipe do Gerenciador ligada a ele.</p>;

  const summary = table ? weekSummary(table) : null;
  const most = table ? Math.max(1, ...table.rows.map((row) => row.minutes)) : 1;
  const marks = table?.rows.flatMap((row) => row.cells) ?? [];
  return (
    <>
      <div className="people-week">
        <div className="people-week__nav" role="group" aria-label="Semana">
          <button type="button" onClick={() => setWeek(shiftWeek(week, -1))} aria-label="Semana anterior" title="Semana anterior">
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <strong aria-live="polite">{weekLabel(week)}</strong>
          <button type="button" onClick={() => setWeek(shiftWeek(week, 1))} disabled={week[6] >= today()} aria-label="Próxima semana" title="Próxima semana">
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
        {table?.rows.length ? (
          <button type="button" className="people-week__clocks" aria-pressed={clocks} onClick={toggleClocks}>
            <Clock size={14} aria-hidden="true" />
            Mostrar horários
          </button>
        ) : null}
      </div>

      {loading ? <p className="insights-aside">Buscando o ponto de cada pessoa…</p> : null}
      {!loading && !table ? (
        <p className="insights-aside">
          {ponto && !ponto.ok && ponto.motivo === "nao-configurado"
            ? "O ponto do Gerenciador de Equipes ainda não está ligado ao Pegasus."
            : "Não foi possível buscar o ponto agora. Feche e abra esta janela para tentar de novo."}
        </p>
      ) : null}
      {table && !table.rows.length ? <p className="insights-aside">O Gerenciador não tem ninguém na equipe {prefix}.</p> : null}

      {table?.rows.length && summary ? (
        <>
          <p className="people-summary">
            {summary.total ? <strong>{summary.total}</strong> : null} {summary.text}
          </p>
          {summary.check ? <p className="people-check">{summary.check}</p> : null}
          {summary.rest ? <p className="people-check">{summary.rest}</p> : null}
          {summary.si ? <p className="insights-aside">{summary.si}</p> : null}
          {si && !si.ok ? <p className="people-check">Não foi possível ler a SI no SGPO agora, então a regra do almoço não foi aplicada.</p> : null}
          <div className="people-overtime" tabIndex={0} role="region" aria-label="Hora extra por pessoa na semana">
            <table className={clocks ? "has-clocks" : ""}>
              <thead>
                <tr>
                  <th scope="col">Pessoa</th>
                  <th scope="col" className="is-total">Total da semana</th>
                  {table.days.map((day, index) => {
                    const note = table.dayNotes[index];
                    return (
                      <th key={day} scope="col">
                        {dayLabel(day)}
                        {note ? <small className={note.check ? "is-alert" : ""} title={note.title}>{note.text}</small> : null}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, index) => (
                  <tr key={`${row.name}-${index}`}>
                    <th scope="row">
                      {row.name}
                      {row.role ? <small>{row.role}</small> : null}
                    </th>
                    <td className="is-total">
                      {row.minutes ? <strong>{formatWorkdayDuration(row.minutes)}</strong> : <span>sem extra</span>}
                      <i aria-hidden="true">
                        <b style={{ width: `${(row.minutes / most) * 100}%` }} />
                      </i>
                    </td>
                    {row.cells.map((cell) => (
                      <DayCell key={cell.day} cell={cell} />
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Equipe</th>
                  <td className="is-total">{table.minutes ? formatWorkdayDuration(table.minutes) : "–"}</td>
                  {table.dayTotals.map((value, index) => (
                    <td key={table.days[index]}>{value ? formatWorkdayDuration(value) : "–"}</td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="insights-aside">
            {marks.some((cell) => cell.over) ? (
              <>
                <TriangleAlert size={12} aria-hidden="true" /> passou de 2h extras ou de 10h de trabalho no dia.{" "}
              </>
            ) : null}
            Pelo ponto do Gerenciador de Equipes, com quem está na equipe hoje. Sem SI no SGPO, contam 2h de almoço; com SI, nenhuma. Por isso o total pode ser diferente do Gerenciador, que não conhece a SI.
            {clocks && marks.some((cell) => cell.clock?.endsWith("(+1)")) ? " (+1) é saída depois da meia-noite, contada no dia em que a jornada começou." : ""}
          </p>
        </>
      ) : null}
    </>
  );
}
