/** Páginas do cartão do veículo, navegadas por setas. Os pontos do dia ficam só no histórico completo. */
export type SummaryPage = { kind: "resumo" | "semana"; title: string };

export function summaryPages(available: { mileage: boolean; plan: boolean }): SummaryPage[] {
  const pages: SummaryPage[] = [{ kind: "resumo", title: "Resumo" }];
  if (available.mileage || available.plan) {
    const title = available.mileage && available.plan ? "Quilometragem e programação" : available.mileage ? "Quilometragem" : "Programação";
    pages.push({ kind: "semana", title });
  }
  return pages;
}
