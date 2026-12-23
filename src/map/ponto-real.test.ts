import { expect, test } from "bun:test";
import type { PontoEquipe, PontoResultado } from "../../server/gerenciador";
import { DIVERGENCIA_MIN, extraDoDia, extraNoTotal, pontoDoDia, pontoNoTotal } from "./ponto-real";

const dia = (data: string, medio: number, pessoas = 5, total = medio * pessoas) => ({
  data, pessoas_com_ponto: pessoas, trabalhado_medio_min: 540, extras_total_min: total, extras_medio_min: medio
});
const ponto = (extra: Partial<PontoEquipe> = {}): PontoResultado => ({
  ok: true,
  ponto: { equipe: { prefixo: "MA-BCB-O006M", pessoas: 5 }, ponto_ate: "2026-12-12", ultima_carga: "2026-12-12T20:00:00+00:00", dias: [dia("2026-12-10", 70), dia("2026-12-11", 0)], ...extra }
});

test("dia com ponto traz extra médio por pessoa, total e quantas pessoas", () => {
  expect(pontoDoDia(ponto(), "2026-12-10", 82)).toEqual({ kind: "com-ponto", extraMedio: 70, extraTotal: 350, pessoas: 5, divergencia: null });
  expect(pontoDoDia(ponto(), "2026-12-11", 0)).toMatchObject({ kind: "com-ponto", extraMedio: 0 });
});

test("o que passa de meia hora de diferença entre ponto e GPS é marcado", () => {
  expect(DIVERGENCIA_MIN).toBe(30);
  expect(pontoDoDia(ponto(), "2026-12-10", 70 + 30)).toMatchObject({ divergencia: 30 });
  expect(pontoDoDia(ponto(), "2026-12-10", 70 + 29)).toMatchObject({ divergencia: null });
  expect(pontoDoDia(ponto(), "2026-12-10", 70 - 45)).toMatchObject({ divergencia: 45 });
  expect(pontoDoDia(ponto(), "2026-12-10", null)).toMatchObject({ divergencia: null }); // dia do GPS ainda em andamento
});

test("dia depois da última carga: ponto ainda não carregado, com o último dia que há", () => {
  expect(pontoDoDia(ponto(), "2026-12-13", 0)).toEqual({ kind: "nao-carregado", pontoAte: "2026-12-12" });
  expect(pontoDoDia(ponto({ ponto_ate: null, dias: [] }), "2026-12-10", 0)).toEqual({ kind: "nao-carregado", pontoAte: null });
});

test("dia carregado em que ninguém bateu ponto", () => {
  expect(pontoDoDia(ponto(), "2026-12-09", 0)).toEqual({ kind: "sem-batida" });
});

test("sem resposta, fora do ar ou equipe que o Gerenciador não conhece: não aparece nada para o dia", () => {
  expect(pontoDoDia(null, "2026-12-10", 0)).toEqual({ kind: "indisponivel" });
  expect(pontoDoDia({ ok: false, motivo: "indisponivel" }, "2026-12-10", 0)).toEqual({ kind: "indisponivel" });
  expect(pontoDoDia({ ok: false, motivo: "nao-configurado" }, "2026-12-10", 0)).toEqual({ kind: "indisponivel" });
  expect(pontoDoDia(ponto({ equipe: { prefixo: "X", pessoas: 0 } }), "2026-12-10", 0)).toEqual({ kind: "indisponivel" });
});

test("o total soma só os dias que têm ponto e compara com o GPS nos mesmos dias", () => {
  const gps = new Map<string, number | null>([["2026-12-10", 82], ["2026-12-11", 0], ["2026-12-13", 300], ["2026-12-14", null]]);
  expect(pontoNoTotal(ponto(), ["2026-12-10", "2026-12-11", "2026-12-13", "2026-12-14"], gps)).toEqual({
    dias: 2, de: 4, extraMedio: 70, extraTotal: 350, gpsNosMesmosDias: 82, pontoAte: "2026-12-12"
  });
});

test("sem nenhum dia com ponto, não há total", () => {
  expect(pontoNoTotal(ponto(), ["2026-12-13"], new Map([["2026-12-13", 10]]))).toBeNull();
  expect(pontoNoTotal(null, ["2026-12-10"], new Map())).toBeNull();
  expect(pontoNoTotal({ ok: false, motivo: "indisponivel" }, ["2026-12-10"], new Map())).toBeNull();
});

test("o dia de hoje fica em aberto: quem ainda não saiu não conta como sem extra", () => {
  const hoje = ponto({ ponto_ate: "2026-12-13", dias: [dia("2026-12-12", 60), dia("2026-12-13", 0)] });
  expect(pontoDoDia(hoje, "2026-12-13", null, "2026-12-13")).toEqual({ kind: "em-andamento" });
  expect(pontoDoDia(hoje, "2026-12-12", 60, "2026-12-13")).toMatchObject({ kind: "com-ponto" });
  expect(pontoNoTotal(hoje, ["2026-12-12", "2026-12-13"], new Map(), "2026-12-13")).toMatchObject({ dias: 1, extraTotal: 300 });
});

// MA-BCB-O006M, 21/12: quatro saíram perto das 02:00 e uma às 11:32.
const madrugada = ponto({ ponto_ate: "2026-12-22", dias: [dia("2026-12-17", 111, 5, 554), dia("2026-12-18", 0), dia("2026-12-21", 377, 5, 1883)] });

test("linha do dia: o que a equipe gerou, a média por pessoa e, se faltou alguém, quantas bateram", () => {
  expect(extraDoDia(madrugada, "2026-12-17", 111, "2026-12-22")).toEqual({ value: "9h14", text: "de hora extra na equipe, 1h51 por pessoa", gps: null });
  expect(extraDoDia(madrugada, "2026-12-18", 0, "2026-12-22")).toEqual({ value: null, text: "Sem hora extra", gps: null });
  const faltouUm = ponto({ ponto_ate: "2026-12-22", dias: [dia("2026-12-17", 60, 4)] });
  expect(extraDoDia(faltouUm, "2026-12-17", 60, "2026-12-22")?.text).toBe("de hora extra na equipe, 1h00 por pessoa (4 de 5 no ponto)");
});

test("linha do dia: diz quando o GPS conta outra história", () => {
  expect(extraDoDia(madrugada, "2026-12-21", 0, "2026-12-22")).toMatchObject({ value: "31h23", gps: "Pelo GPS, não haveria hora extra" });
  expect(extraDoDia(madrugada, "2026-12-17", 189, "2026-12-22")).toMatchObject({ gps: "Pelo GPS, seriam 3h09 por pessoa" });
});

test("linha do dia: sem ponto diz o motivo; sem integração não diz nada", () => {
  expect(extraDoDia(madrugada, "2026-12-22", null, "2026-12-22")?.text).toBe("Ponto de hoje ainda em aberto");
  expect(extraDoDia(madrugada, "2026-12-16", 0, "2026-12-22")?.text).toBe("Ninguém bateu o ponto");
  expect(extraDoDia(madrugada, "2026-12-23", 0, "2026-12-24")?.text).toBe("Ponto ainda não carregado");
  expect(extraDoDia({ ok: false, motivo: "nao-configurado" }, "2026-12-17", 0, "2026-12-22")).toBeNull();
  expect(extraDoDia({ ok: false, motivo: "indisponivel" }, "2026-12-17", 0, "2026-12-22")).toBeNull();
});

test("total: quanto a equipe gerou nos dias escolhidos", () => {
  expect(extraNoTotal(madrugada, ["2026-12-17", "2026-12-18", "2026-12-21"], "2026-12-22")).toEqual({ value: "40h37", text: "de hora extra na equipe em 3 dias, 8h08 por pessoa" });
  expect(extraNoTotal(madrugada, ["2026-12-16", "2026-12-17"], "2026-12-22")).toEqual({ value: "9h14", text: "de hora extra na equipe em 1 dia com ponto, dos 2 escolhidos, 1h51 por pessoa" });
  expect(extraNoTotal(madrugada, ["2026-12-18"], "2026-12-22")).toEqual({ value: null, text: "Sem hora extra pelo ponto" });
  expect(extraNoTotal(null, ["2026-12-17"], "2026-12-22")).toBeNull();
});
