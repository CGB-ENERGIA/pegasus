interface MileageStripProps {
  days: string[];
  km: Array<number | null>;
}

const WEEKDAY = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "America/Fortaleza" });
const DAY_LABEL = new Intl.DateTimeFormat("pt-BR", {
  weekday: "short",
  day: "2-digit",
  month: "short",
  timeZone: "America/Fortaleza"
});

function stamp(day: string) {
  return Date.parse(`${day}T12:00:00-03:00`);
}

function formatKm(value: number) {
  return value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
}

/** Quilometragem diária (Open API TrackCEO) dos últimos dias, uma barra por dia. */
export function MileageStrip({ days, km }: MileageStripProps) {
  const values = km.map((value) => value ?? 0);
  const max = Math.max(...values, 1);
  const total = values.reduce((sum, value) => sum + value, 0);
  const summary = days
    .map((day, index) => `${DAY_LABEL.format(stamp(day))}: ${formatKm(values[index])} km`)
    .join("; ");

  return (
    <div className="mileage-strip">
      <div className="mileage-strip-head">
        <small>Quilometragem · últimos {days.length} dias</small>
        <b>{formatKm(total)} km</b>
      </div>
      <ol className="mileage-bars" role="img" aria-label={`Quilometragem por dia. ${summary}`}>
        {days.map((day, index) => (
          <li key={day} title={`${DAY_LABEL.format(stamp(day))} · ${formatKm(values[index])} km`}>
            <span className="mileage-value">{values[index] > 0 ? Math.round(values[index]) : ""}</span>
            <i
              className={values[index] > 0 ? "mileage-bar" : "mileage-bar is-empty"}
              style={{ height: `${Math.max(values[index] / max, 0.04) * 100}%` }}
            />
            <span className="mileage-day">{WEEKDAY.format(stamp(day)).replace(".", "")}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
