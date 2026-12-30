import { expect, test } from "bun:test";
import type { SiResultado } from "../src/map/si-rule";
import type { PessoaDia, PontoPessoas } from "./gerenciador";
import { pontoDaEquipe, siDaEquipe } from "./ponto-equipe";

const dia = (data: string, extra: number, intervalo: number, more: Partial<PessoaDia> = {}): PessoaDia => ({
  data, entrada: "07:00", saida: "19:00", vira_a_noite: false, completo: true, trabalhado_min: 480 + extra, extra_min: extra, intervalo_min: intervalo, almoco_batido: true, base_min: 480, alertas: [], ...more
});
// MA-BCB-O006M em 17 e 18/12: na sexta quatro almoçaram 1h, e o quinto saiu ao meio-dia.
const EQUIPE: PontoPessoas = {
  ponto_ate: "2026-12-22",
  pessoas: [[120, 50, 64], [105, 49, 60], [118, 15, 64], [108, 54, 60]].map(([qui, sex, almoco], i) => ({ nome: `PESSOA ${i}`, funcao: "", sem_ponto: [], dias: [dia("2026-12-18", sex, almoco), dia("2026-12-17", qui, 120)] }))
    .concat([{ nome: "PESSOA 4", funcao: "", sem_ponto: [], dias: [dia("2026-12-18", 0, 0, { trabalhado_min: 290 }), dia("2026-12-17", 103, 120)] }])
};
const pessoas = async () => ({ ok: true as const, ponto: EQUIPE });
const siDe = (dias: Extract<SiResultado, { ok: true }>["dias"]) => async (): Promise<SiResultado> => ({ ok: true, dias });

test("os totais da equipe saem com a regra do almoço, e sem nomes", async () => {
  const si = siDe({ "2026-12-17": { kind: "normal" }, "2026-12-18": { kind: "normal" } });
  const out = await pontoDaEquipe("MA-BCB-O006M", "2026-12-14", "2026-12-18", { pessoas, si });
  if (!out.ok) throw new Error("falhou");
  expect(out.ponto.equipe).toEqual({ prefixo: "MA-BCB-O006M", pessoas: 5 });
  expect(out.ponto.dias.map((d) => [d.data, d.pessoas_com_ponto, d.extras_total_min, d.extras_medio_min])).toEqual([["2026-12-17", 5, 554, 111], ["2026-12-18", 5, 0, 0]]);
  expect(JSON.stringify(out)).not.toContain("PESSOA");
});

test("sem resposta do SGPO vale a conta do Gerenciador", async () => {
  const out = await pontoDaEquipe("X", "2026-12-17", "2026-12-18", { pessoas, si: async () => ({ ok: false, motivo: "indisponivel" }) });
  expect(out.ok && out.ponto.dias.map((d) => d.extras_total_min)).toEqual([554, 168]);
});

test("período maior que 31 dias pergunta a SI em partes, sem repetir dia", async () => {
  const pedidos: string[] = [];
  const si = async (_: string, from: string, to: string): Promise<SiResultado> => (pedidos.push(`${from} a ${to}`), { ok: true, dias: {} });
  await pontoDaEquipe("X", "2026-11-10", "2026-12-20", { pessoas, si });
  expect(pedidos).toEqual(["2026-11-10 a 2026-12-10", "2026-12-11 a 2026-12-20"]);
});

test("falha do Gerenciador passa adiante", async () => {
  const falha = { ok: false as const, motivo: "indisponivel" as const };
  expect(await pontoDaEquipe("X", "2026-12-17", "2026-12-18", { pessoas: async () => falha, si: siDe({}) })).toEqual(falha);
});

test("a SI de um período longo é pedida em partes de até 31 dias, e uma falha vale para o todo", async () => {
  const asked: string[] = [];
  const read = async (_: string, from: string, to: string): Promise<SiResultado> => {
    asked.push(`${from} ${to}`);
    return { ok: true, dias: { [from]: { kind: "normal" } } };
  };
  expect(await siDaEquipe("X", "2026-11-05", "2026-12-20", read)).toEqual({ ok: true, dias: { "2026-11-05": { kind: "normal" }, "2026-12-06": { kind: "normal" } } });
  expect(asked).toEqual(["2026-11-05 2026-12-05", "2026-12-06 2026-12-20"]);
  const half = async (prefix: string, from: string, to: string): Promise<SiResultado> => (from === "2026-11-05" ? read(prefix, from, to) : { ok: false, motivo: "indisponivel" });
  expect(await siDaEquipe("X", "2026-11-05", "2026-12-20", half)).toEqual({ ok: false, motivo: "indisponivel" });
});
