import { isPlate } from "../src/map/checklist";

export function parseCoordinate(value: string) {
  const match = value
    .trim()
    .match(/^(-?\d+(?:\.\d+)?)([NS]),\s*(-?\d+(?:\.\d+)?)([EW])$/i);
  if (!match) return null;
  const latitude = Number(match[1]) * (match[2].toUpperCase() === "S" ? -1 : 1);
  const longitude = Number(match[3]) * (match[4].toUpperCase() === "W" ? -1 : 1);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { latitude, longitude };
}

export function parseDurationMinutes(label: string) {
  const days = Number(/(\d+)d/.exec(label)?.[1] ?? 0);
  const hours = Number(/(\d+)h/.exec(label)?.[1] ?? 0);
  const minutes = Number(/(\d+)m/.exec(label)?.[1] ?? 0);
  const seconds = Number(/(\d+)s/.exec(label)?.[1] ?? 0);
  return days * 24 * 60 + hours * 60 + minutes + seconds / 60;
}

/** Placa do aparelho no rastreador. Quando o campo dela traz outra coisa (o modelo do carro), vale a que abre o nome. */
export function devicePlate(field: string | undefined, name: string | undefined): string | undefined {
  if (isPlate(field)) return field;
  const fromName = /^[A-Z]{3}\d[A-Z0-9]\d{2}(?![A-Z0-9])/.exec((name ?? "").trim().toUpperCase())?.[0];
  return fromName ?? (field || undefined);
}

export function parseVehicleLabel(raw: string) {
  const label = raw.replace(/^Selecionar:/, "").trim().replace(/\s+/g, " ");
  const plateMatch = label.match(/^([A-Z0-9]{5,8})\b/i);
  const plate = (plateMatch?.[1] ?? label).toUpperCase();
  const codeMatch = label.match(/(\d{4,})(?:\s*)$/);
  const code = codeMatch?.[1] ?? plate;
  const middle = label
    .replace(new RegExp(`^${plate}\\s*-\\s*`, "i"), "")
    .replace(new RegExp(`[-\\s]*${code}\\s*$`), "")
    .replace(/^-+|-+$/g, "")
    .trim();

  return {
    id: code,
    plate,
    name: middle || plate,
    code
  };
}

export function parseDateTime(value: string) {
  const stamp = Date.parse(value.replace(" ", "T") + "-03:00");
  return Number.isFinite(stamp) ? stamp : NaN;
}
