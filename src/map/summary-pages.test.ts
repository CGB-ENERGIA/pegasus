import { expect, test } from "bun:test";
import { summaryPages } from "./summary-pages";

test("sem quilometragem nem programação, só existe o resumo", () => {
  expect(summaryPages({ mileage: false, plan: false })).toEqual([{ kind: "resumo", title: "Resumo" }]);
});

test("quilometragem e programação dividem uma página só, e os pontos do dia não têm página", () => {
  expect(summaryPages({ mileage: true, plan: true }).map((page) => page.title)).toEqual(["Resumo", "Quilometragem e programação"]);
});

test("com só uma das duas, a página leva o nome dela", () => {
  expect(summaryPages({ mileage: true, plan: false }).map((page) => page.title)).toEqual(["Resumo", "Quilometragem"]);
  expect(summaryPages({ mileage: false, plan: true }).map((page) => page.title)).toEqual(["Resumo", "Programação"]);
});

test("com a escala do Gerenciador, a equipe é a última página", () => {
  expect(summaryPages({ mileage: true, plan: true, team: true }).map((page) => page.title)).toEqual(["Resumo", "Quilometragem e programação", "Equipe hoje e amanhã"]);
});
