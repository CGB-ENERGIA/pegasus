import { expect, test } from "bun:test";
import { plannedWithoutVehicle } from "./plan-pending";
import type { SgpoProgramacao } from "./sgpo";

const item = (equipe: string, data: string, over: Partial<SgpoProgramacao> = {}) =>
  ({ id: Math.random(), equipe, data, status: "PROGRAMADA", nota: "440", municipio: "BACABAL", reprogramadaParaId: null, pgs: [], localizacao: null, ...over }) as SgpoProgramacao;
const vehicles = [
  { id: "1", name: "AAA1A11 - MA-BCB-O001M - 1", plate: "AAA1A11", prefix: "MA-BCB-O001M" },
  { id: "2", name: "BBB2B22 - RESERVA - 2", plate: "BBB2B22", prefix: "MA-ITM-V001M" },
  { id: "3", name: "CCC - 3", plate: "CCC3C33", prefix: "MA-STI-O007M" },
  { id: "4", name: "DDD - 4", plate: "DDD4D44", prefix: "MA-STI-O007M" }
];

test("equipes programadas sem carro no cadastro, da mais programada à menos", () => {
  const rows = plannedWithoutVehicle([
    item("MA-BCB-O001M", "2026-12-28"),
    item("MA-BCB-M011M", "2026-12-28"),
    item("MA-STI-O013M", "2026-12-27"), item("MA-STI-O013M", "2026-12-28", { municipio: "SANTA INES" }), item("MA-STI-O013M", "2026-12-28"),
    // Dois carros com o prefixo é outra pendência, não "sem carro".
    item("MA-STI-O007M", "2026-12-28"),
    item("MA-PDT-O099M", "2026-12-28", { status: "CANCELADA" }), item("MA-PDT-O098M", "2026-12-28", { nota: "FOLGA (DSR)" }), item("MA-PDT-O097M", "2026-12-28", { reprogramadaParaId: 9 })
  ], vehicles);
  expect(rows).toEqual([
    { prefix: "MA-STI-O013M", days: 2, last: "2026-12-28", cities: ["BACABAL", "SANTA INES"], similar: null },
    { prefix: "MA-BCB-M011M", days: 1, last: "2026-12-28", cities: ["BACABAL"], similar: null }
  ]);
});

test("prefixo escrito com sobra no SGPO aponta o que existe no cadastro", () => {
  expect(plannedWithoutVehicle([item("1 MA-ITM-V001M", "2026-12-28")], vehicles)[0].similar).toEqual({ prefix: "MA-ITM-V001M", plate: "BBB2B22" });
});
