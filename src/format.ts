/** Textos de data, tempo, dinheiro e arquivo usados em mais de uma tela. */

export function formatEventTime(timestamp: number) {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "—";
  const date = new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit"
  }).format(timestamp);
  const time = new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit"
  }).format(timestamp);
  return `${date} · ${time}`;
}

export function formatDayLabel(day: string | null | undefined) {
  if (!day) return "Período";
  const stamp = Date.parse(`${day}T12:00:00-03:00`);
  if (!Number.isFinite(stamp)) return day;
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "short"
  }).format(stamp);
}

export function formatMonthLabel(monthId: string | null | undefined) {
  if (!monthId) return "Mês";
  const stamp = Date.parse(`${monthId}-15T12:00:00-03:00`);
  if (!Number.isFinite(stamp)) return monthId;
  return new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric"
  }).format(stamp);
}

export function formatPeriodLabel(from: string | null, to: string | null) {
  if (!from || !to) return "Período";
  if (from === to) return formatDayLabel(from);
  return `${formatDayLabel(from)} → ${formatDayLabel(to)}`;
}

export function formatNumber(value: number, digits = 0) {
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  }).format(value);
}

export function formatDurationMinutes(minutes: number) {
  if (!Number.isFinite(minutes) || minutes <= 0) return "0 min";
  if (minutes >= 60) {
    const hours = minutes / 60;
    return `${hours >= 10 ? formatNumber(hours) : hours.toFixed(1).replace(".", ",")} h`;
  }
  return `${Math.round(minutes)} min`;
}

export function formatCurrency(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0
  }).format(value);
}

export function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows
    .map((row) =>
      row
        .map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`)
        .join(";")
    )
    .join("\n");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
