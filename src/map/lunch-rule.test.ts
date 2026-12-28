import { expect, test } from "bun:test";
import type { PessoaDia } from "../../server/gerenciador";
import { countWithLunch } from "./lunch-rule";
import type { DaySi } from "./si-rule";

const NORMAL: DaySi = { kind: "normal" };
const SI: DaySi = { kind: "si", numbers: ["221956"] };
/** Entrou às 07:00 com jornada de 8h30; `span` é o tempo entre a entrada e a saída. */
const day = (span: number, lunch: number, more: Partial<PessoaDia> = {}): PessoaDia => {
  const worked = span - lunch;
  return {
    data: "2026-12-18", entrada: "07:00", saida: "19:00", vira_a_noite: false, completo: true, trabalhado_min: worked,
    extra_min: worked - 510 > 10 ? worked - 510 : 0, intervalo_min: lunch, almoco_batido: true, base_min: 510, alertas: [], ...more
  };
};

test("dia sem SI: pelo menos 2h de almoço, mesmo que o ponto tenha menos", () => {
  // Elismar em 18/12: 9h54 no trabalho, 1h04 de almoço, jornada de 8h: 0h50 de extra vira zero.
  expect(countWithLunch(day(594, 64, { base_min: 480, extra_min: 50 }), NORMAL)).toEqual({ extra: 0, worked: 474, removed: 50, restored: 0 });
  expect(countWithLunch(day(750, 0), NORMAL)).toEqual({ extra: 120, worked: 630, removed: 120, restored: 0 });
});

test("dia sem SI com 2h ou mais de almoço fica como está; 10 minutos a menos são tolerados", () => {
  for (const lunch of [110, 120, 150]) expect(countWithLunch(day(750, lunch), NORMAL)).toEqual({ extra: 240 - lunch, worked: 750 - lunch, removed: 0, restored: 0 });
  expect(countWithLunch(day(750, 109), NORMAL)).toMatchObject({ extra: 120, removed: 11 });
});

test("sobra de até 10 minutos não é hora extra, como no Gerenciador", () => {
  expect(countWithLunch(day(640, 60), NORMAL)).toMatchObject({ extra: 0, removed: 70 });
  expect(countWithLunch(day(641, 60), NORMAL)).toMatchObject({ extra: 11, removed: 60 });
});

test("quem trabalhou até 6h não tem almoço a descontar", () => {
  expect(countWithLunch(day(290, 0), NORMAL)).toEqual({ extra: 0, worked: 290, removed: 0, restored: 0 });
  expect(countWithLunch(day(360, 0, { base_min: 0, extra_min: 360 }), NORMAL)).toMatchObject({ extra: 360, removed: 0 });
});

test("dia com SI: o almoço só previsto volta para as horas", () => {
  expect(countWithLunch(day(750, 120, { almoco_batido: false }), SI)).toEqual({ extra: 240, worked: 750, removed: 0, restored: 120 });
  // Sem extra no Gerenciador, mas com ela quando não se desconta o almoço.
  expect(countWithLunch(day(600, 120, { almoco_batido: false }), SI)).toEqual({ extra: 90, worked: 600, removed: 0, restored: 90 });
  expect(countWithLunch(day(510, 120, { almoco_batido: false }), SI)).toMatchObject({ extra: 0, restored: 0 });
});

test("dia com SI: a pausa batida é real e continua descontada", () => {
  expect(countWithLunch(day(750, 60), SI)).toEqual({ extra: 180, worked: 690, removed: 0, restored: 0 });
});

test("sem saber da SI, sem o intervalo ou com batida faltando, vale a conta do Gerenciador", () => {
  const same = { extra: 240, worked: 750, removed: 0, restored: 0 };
  for (const si of [null, { kind: "unplanned" }, { kind: "check", label: "SI rejeitada", detail: null }] as Array<DaySi | null>) expect(countWithLunch(day(750, 0), si)).toEqual(same);
  expect(countWithLunch(day(750, 0, { intervalo_min: null }), NORMAL)).toEqual(same);
  expect(countWithLunch(day(750, 0, { completo: false }), NORMAL)).toEqual(same);
  // Gerenciador antigo, que não diz se o almoço foi batido nem a jornada do dia.
  expect(countWithLunch(day(750, 120, { almoco_batido: null }), SI)).toMatchObject({ extra: 120, restored: 0 });
  expect(countWithLunch(day(600, 120, { almoco_batido: false, base_min: null }), SI)).toMatchObject({ extra: 0, restored: 0 });
});
