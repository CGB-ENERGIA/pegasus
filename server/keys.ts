/** Maiúsculas, só letras e números: a forma comparável de um prefixo de equipe ou nome de aparelho. */
export function normalizeKey(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Pedaços do nome do aparelho: "UHW1C33 -MA-BCB-O001M- 64621" → placa, prefixo da equipe, código. */
export const NAME_SEPARATOR = /\s+-\s*|\s*-\s+|\s+·\s+/;

/** Pedaços normalizados do nome de um aparelho. */
export function nameParts(name: string) {
  return new Set(name.split(NAME_SEPARATOR).map(normalizeKey).filter(Boolean));
}
