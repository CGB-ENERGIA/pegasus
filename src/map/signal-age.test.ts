import { expect, test } from "bun:test";
import { momentOf, signalAge } from "./signal-age";

const now = Date.parse("2026-12-22T14:30:00-03:00");
const at = (stamp: string) => signalAge(Date.parse(`${stamp}-03:00`), now);

test("sinal de hoje mostra a hora; de ontem ou antes, o dia, e conta como antigo", () => {
  expect(at("2026-12-22T14:18:00")).toEqual({ text: "Último sinal às 14:18", old: false });
  expect(at("2026-12-22T00:01:00").old).toBe(false);
  expect(at("2026-12-21T18:16:00")).toEqual({ text: "Último sinal ontem, 18:16", old: true });
  expect(at("2026-12-19T09:05:00")).toEqual({ text: "Último sinal em 19/12, há 3 dias", old: true });
  expect(at("2025-12-30T09:05:00")).toEqual({ text: "Último sinal em 30/12/2025, há 357 dias", old: true });
});

test("sem horário não inventa data", () => {
  expect(signalAge(0, now)).toEqual({ text: "Sem horário do último sinal", old: true });
});

test("num dia do histórico a conta é feita a partir daquele dia", () => {
  const day = momentOf("2026-12-21", now);
  expect(signalAge(Date.parse("2026-12-21T18:16:00-03:00"), day)).toEqual({ text: "Último sinal às 18:16", old: false });
  expect(momentOf(null, now)).toBe(now);
});
