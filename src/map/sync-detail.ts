const MAX_LENGTH = 160;

/** Erro de uma sincronização em uma linha legível: sem log do navegador, códigos de cor ou URL. */
export function syncErrorDetail(message: string | null | undefined): string {
  const text = (message ?? "")
    .replace(/\u001b\[[0-9;]*m/g, "")
    .split(/Call log:/)[0]
    .replace(/(\s+at)?\s+https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "Não foi possível atualizar.";
  return text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH)}…` : text;
}
