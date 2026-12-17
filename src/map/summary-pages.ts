/** Páginas do cartão do veículo, navegadas por setas no lugar da barra de rolagem. */
export type SummaryPage =
  | { kind: "resumo" | "semana"; title: string }
  | { kind: "pontos"; title: string; from: number; to: number };

/** Pontos por página: o que cabe no cartão sem rolar. */
const POINTS_PER_PAGE = 5;

export function summaryPages(available: { mileage: boolean; plan: boolean; points: number }): SummaryPage[] {
  const pages: SummaryPage[] = [{ kind: "resumo", title: "Resumo" }];
  if (available.mileage || available.plan) {
    const title = available.mileage && available.plan ? "Quilometragem e programação" : available.mileage ? "Quilometragem" : "Programação";
    pages.push({ kind: "semana", title });
  }
  for (let from = 0; from < available.points; from += POINTS_PER_PAGE) {
    pages.push({ kind: "pontos", title: "Pontos do dia", from, to: Math.min(from + POINTS_PER_PAGE, available.points) });
  }
  return pages;
}
