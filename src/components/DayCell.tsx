export const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
export const weekDay = (day: string) => new Date(`${day}T12:00:00-03:00`).toLocaleDateString("pt-BR", { weekday: "short", timeZone: "America/Fortaleza" }).replace(".", "");

/** A data da linha. Fica em toda linha, mesmo com um dia só na tela: a linha vai sozinha em print para o supervisor. */
export function DayCell({ day }: { day: string }) {
  return <td className="visits__day">{shortDay(day)}<small>{weekDay(day)}</small></td>;
}
