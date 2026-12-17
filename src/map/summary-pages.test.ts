import { expect, test } from "bun:test";
import { summaryPages } from "./summary-pages";

test("primeira página é sempre o resumo", () => {
  expect(summaryPages({ mileage: false, plan: false, points: 0 })).toEqual([{ kind: "resumo", title: "Resumo" }]);
});

test("quilometragem e programação dividem uma página só, antes dos pontos", () => {
  expect(summaryPages({ mileage: true, plan: true, points: 3 }).map((page) => page.title)).toEqual(["Resumo", "Quilometragem e programação", "Pontos do dia"]);
});

test("com só uma das duas, a página leva o nome dela", () => {
  expect(summaryPages({ mileage: true, plan: false, points: 0 }).map((page) => page.title)).toEqual(["Resumo", "Quilometragem"]);
  expect(summaryPages({ mileage: false, plan: true, points: 0 }).map((page) => page.title)).toEqual(["Resumo", "Programação"]);
});

test("os pontos são divididos de 5 em 5, para nenhuma página precisar de rolagem", () => {
  const pages = summaryPages({ mileage: false, plan: false, points: 12 }).filter((page) => page.kind === "pontos");
  expect(pages).toEqual([
    { kind: "pontos", title: "Pontos do dia", from: 0, to: 5 },
    { kind: "pontos", title: "Pontos do dia", from: 5, to: 10 },
    { kind: "pontos", title: "Pontos do dia", from: 10, to: 12 }
  ]);
});
