import { expect, test } from "bun:test";
import type { EquipeDias, EscalaAviso, EscalaDia } from "../../server/gerenciador";
import { teamDays } from "./team-days";

const HOJE = "2026-12-28";
const AMANHA = "2026-12-29";
const dia = (data: string, situacao: EscalaDia["situacao"] = "trabalha", avisos: EscalaAviso[] = []): EscalaDia => ({
  data, situacao, entrada: situacao === "trabalha" ? "07:00" : null, saida: situacao === "trabalha" ? "17:30" : null, avisos
});
const tarde: EscalaAviso = { tipo: "entrada", motivo: "Art. 66: a jornada terminou às 21:16; são 11h de descanso até a próxima.", a_partir: "08:16" };
const equipe = (...pessoas: Array<[string, EscalaDia[]]>): EquipeDias => ({ ponto_ate: "2026-12-27", pessoas: pessoas.map(([nome, dias]) => ({ nome, funcao: "ELETRICISTA", dias })) });
const ver = (dados: EquipeDias, clock = "06:30") => teamDays(dados, HOJE, AMANHA, clock);

test("quantos trabalham hoje e amanhã, e a situação de cada um", () => {
  const out = ver(equipe(["ANA SILVA", [dia(HOJE), dia(AMANHA, "folga")]], ["BIA SOUZA", [dia(HOJE, "ausente"), dia(AMANHA)]], ["CAIO LIMA", [dia(HOJE), dia(AMANHA)]]))!;
  expect(out.headings).toEqual(["2 de 3", "2 de 3"]);
  expect(out.rows.map((row) => [row.name, ...row.days.map((day) => day.text)])).toEqual([["Ana Silva", "07:00", "folga"], ["Bia Souza", "ausente", "07:00"], ["Caio Lima", "07:00", "07:00"]]);
  expect(out.notice).toBeNull();
});

test("quem precisa de descanso aparece com a hora, e avisa no resumo do cartão", () => {
  const out = ver(equipe(["JOSENILTON MARIANO LIMA JUNIOR", [dia(HOJE, "trabalha", [tarde]), dia(AMANHA)]]))!;
  expect(out.rows[0].days[0]).toEqual({ text: "07:00", works: true, notices: [{ text: "só a partir de 08:16", title: tarde.motivo }] });
  expect(out.notice).toBe("Josenilton Junior só pode entrar às 08:16 hoje");
});

test("depois da hora liberada, o aviso de hoje sai do resumo; o de amanhã fica", () => {
  const dados = equipe(["ANA SILVA", [dia(HOJE, "trabalha", [tarde]), dia(AMANHA)]]);
  expect(ver(dados, "08:16")!.notice).toBeNull();
  const amanha = equipe(["ANA SILVA", [dia(HOJE), dia(AMANHA, "trabalha", [{ ...tarde, a_partir: "10:04" }])]]);
  expect(ver(amanha, "18:00")!.notice).toBe("Ana Silva só pode entrar às 10:04 amanhã");
});

test("mais de uma pessoa: o resumo conta, sem listar todas", () => {
  const dados = equipe(["ANA SILVA", [dia(HOJE, "trabalha", [tarde]), dia(AMANHA)]], ["BIA SOUZA", [dia(HOJE, "trabalha", [tarde]), dia(AMANHA)]]);
  expect(ver(dados)!.notice).toBe("2 pessoas precisam entrar mais tarde hoje");
});

test("seis dias seguidos e jornadas longas são avisos da pessoa, não do resumo", () => {
  const avisos: EscalaAviso[] = [{ tipo: "folga", motivo: "Art. 67", a_partir: null }, { tipo: "jornada", motivo: "Art. 59", a_partir: null }];
  const out = ver(equipe(["ANA SILVA", [dia(HOJE, "trabalha", avisos), dia(AMANHA)]]))!;
  expect(out.rows[0].days[0].notices.map((item) => item.text)).toEqual(["precisa de folga", "reduzir a jornada"]);
  expect(out.notice).toBeNull();
});

test("sem escala montada não se diz que alguém falta; sem ninguém, não há o que mostrar", () => {
  const out = ver(equipe(["ANA SILVA", [dia(HOJE, null), dia(AMANHA, null)]], ["BIA SOUZA", [dia(HOJE), dia(AMANHA)]]))!;
  expect(out.headings).toEqual(["1 de 2", "1 de 2"]);
  expect(out.rows[0].days[0].text).toBe("sem escala");
  expect(ver(equipe(["ANA SILVA", [dia(HOJE, null), dia(AMANHA, null)]]))).toBeNull();
  expect(ver(equipe())).toBeNull();
});
