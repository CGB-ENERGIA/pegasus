/** Quando foi o último sinal, em palavras. O mapa mostra o lugar daquele momento, não o de agora. */

const TIME_ZONE = "America/Fortaleza";
const DAY_MS = 86_400_000;
const BRT_OFFSET_MS = 3 * 3_600_000;

const clock = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: TIME_ZONE });
const shortDate = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: TIME_ZONE });
const longDate = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: TIME_ZONE });
const dayNumber = (timestamp: number) => Math.floor((timestamp - BRT_OFFSET_MS) / DAY_MS);
const year = (timestamp: number) => new Date(timestamp - BRT_OFFSET_MS).getUTCFullYear();

/** De que momento o mapa fala: agora, ou o fim do dia do histórico. */
export const momentOf = (day: string | null, now: number) => (day ? Date.parse(`${day}T23:59:59-03:00`) : now);

/** `old`: não houve sinal no dia mostrado. */
export function signalAge(lastUpdate: number, moment: number): { text: string; old: boolean } {
  if (!Number.isFinite(lastUpdate) || lastUpdate <= 0) return { text: "Sem horário do último sinal", old: true };
  const days = dayNumber(moment) - dayNumber(lastUpdate);
  if (days <= 0) return { text: `Último sinal às ${clock.format(lastUpdate)}`, old: false };
  if (days === 1) return { text: `Último sinal ontem, ${clock.format(lastUpdate)}`, old: true };
  const date = (year(lastUpdate) === year(moment) ? shortDate : longDate).format(lastUpdate);
  return { text: `Último sinal em ${date}, há ${days} dias`, old: true };
}
