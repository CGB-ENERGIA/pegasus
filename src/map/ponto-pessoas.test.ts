import { expect, test } from "bun:test";
import type { PessoaDia, PontoPessoas } from "../../server/gerenciador";
import type { SiDays } from "./si-rule";
import { peopleTable, personName, shiftWeek, weekLabel, weekOf, weekSummary } from "./ponto-pessoas";

const bateu = (data: string, entrada: string, saida: string | null, extra: number, more: Partial<PessoaDia> = {}): PessoaDia => ({
  data, entrada, saida, vira_a_noite: false, completo: saida !== null, trabalhado_min: 510 + extra, extra_min: extra, intervalo_min: saida ? 120 : null, almoco_batido: true, base_min: 510, alertas: [], ...more
});
// MA-BCB-O006M na semana de 14/12, como o Gerenciador mostrou (minutos de hora extra de ter a sex).
const semana = weekOf("2026-12-17");
const pessoa = (nome: string, extras: number[]) => ({
  nome, funcao: "ELETRICISTA", sem_ponto: [], dias: extras.map((extra, i) => bateu(`2026-12-${15 + i}`, "07:00", "19:00", extra, i === 2 ? { intervalo_min: 0 } : {}))
});
const equipe: PontoPessoas = {
  ponto_ate: "2026-12-22",
  pessoas: [
    pessoa("VILCEAN ROSA DE SOUSA", [91, 75, 223, 0]),
    pessoa("ELISMAR ROCHA DE SOUSA", [108, 96, 240, 50]),
    pessoa("CLEBSON ANACLETO DA SILVA", [98, 104, 238, 15]),
    pessoa("TEONILDO DA SILVA CARVALHO", [94, 62, 228, 54]),
    pessoa("JOSE RAIMUNDO SILVA DA CONCEICAO", [105, 82, 225, 49])
  ]
};

test("a semana vai de segunda a domingo, também na virada do ano", () => {
  expect(semana).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]);
  expect(weekOf("2026-12-20")).toEqual(semana);
  expect(weekOf("2026-12-14")).toEqual(semana);
  expect(shiftWeek(semana, 2)[0]).toBe("2026-12-28");
  expect(shiftWeek(semana, -1)[6]).toBe("2026-12-13");
  expect(weekLabel(semana)).toBe("14 a 20 de dez.");
  expect(weekLabel(weekOf("2026-12-31"))).toBe("28 de dez. a 03 de jan.");
});

test("os totais fecham com os que o Gerenciador mostrou", () => {
  const table = peopleTable(equipe, semana, "2026-12-23");
  expect(table.rows.map((row) => [row.name, row.minutes])).toEqual([
    ["Elismar Rocha de Sousa", 494], ["Jose Raimundo Silva da Conceicao", 461], ["Clebson Anacleto da Silva", 455], ["Teonildo da Silva Carvalho", 438], ["Vilcean Rosa de Sousa", 389]
  ]);
  expect(table.dayTotals).toEqual([0, 496, 419, 1154, 168]);
  expect(table.minutes).toBe(2237); // 37h17
});

test("sábado e domingo só aparecem quando alguém bateu o ponto", () => {
  expect(peopleTable(equipe, semana, "2026-12-23").days).toEqual(semana.slice(0, 5));
  const sabado: PontoPessoas = { ...equipe, pessoas: [...equipe.pessoas, { nome: "ANA", funcao: "", sem_ponto: [], dias: [bateu("2026-12-19", "07:00", "12:00", 300)] }] };
  expect(peopleTable(sabado, semana, "2026-12-23").days).toEqual(semana.slice(0, 6));
});

test("cada dia: hora extra, mais de 2h e sem almoço, que não é alerta enquanto a SI é desconhecida", () => {
  const [elismar] = peopleTable(equipe, semana, "2026-12-23").rows;
  expect(elismar.cells[1]).toEqual({ day: "2026-12-15", state: "extra", minutes: 108, text: "1h48", clock: "07:00 às 19:00", over: true, alerts: [], lunch: null, removed: 0, restored: 0 });
  expect(elismar.cells[3]).toMatchObject({ minutes: 240, text: "4h00", over: true, lunch: { text: "sem almoço", alert: false } });
  expect(elismar.cells[0]).toMatchObject({ state: "absent", text: "não bateu", clock: null });
});

const normal: SiDays = Object.fromEntries(["15", "16", "17", "18"].map((day) => [`2026-12-${day}`, { kind: "normal" as const }]));
const almoco = (more: Partial<PessoaDia>, si: SiDays | null, extra = 240) =>
  peopleTable({ ponto_ate: "2026-12-17", pessoas: [{ nome: "ANA", funcao: "", sem_ponto: [], dias: [bateu("2026-12-17", "07:00", "19:00", extra, { trabalhado_min: 600, ...more })] }] }, semana, "2026-12-23", si).rows[0].cells[3].lunch;

test("dia sem SI: 2h de almoço são obrigatórias, com 10 minutos de tolerância", () => {
  expect(almoco({ intervalo_min: 0 }, normal)).toEqual({ text: "sem almoço", alert: true });
  expect(almoco({ intervalo_min: 64 }, normal)).toEqual({ text: "almoço 1h04", alert: true });
  expect(almoco({ intervalo_min: 109 }, normal)).toMatchObject({ alert: true });
  expect(almoco({ intervalo_min: 110 }, normal)).toBeNull();
  expect(almoco({ intervalo_min: 150 }, normal)).toBeNull();
});

test("dia com SI: a equipe não tira almoço, e isso não é alerta", () => {
  const comSi: SiDays = { "2026-12-17": { kind: "si", numbers: ["221956"] } };
  expect(almoco({ intervalo_min: 0 }, comSi)).toBeNull();
  // O desconto só previsto não vale; a pausa que alguém bateu, sim, e aparece.
  expect(almoco({ intervalo_min: 120, almoco_batido: false }, comSi)).toBeNull();
  expect(almoco({ intervalo_min: 60 }, comSi)).toEqual({ text: "pausa batida 1h00", alert: false });
});

test("na dúvida sobre a SI, mostra que não houve almoço sem acusar", () => {
  const duvida: Array<SiDays | null> = [null, {}, { "2026-12-17": { kind: "unplanned" } }, { "2026-12-17": { kind: "check", label: "conferir SI", detail: "INC 1491276797" } }];
  for (const si of duvida) {
    expect(almoco({ intervalo_min: 0 }, si)).toEqual({ text: "sem almoço", alert: false });
    expect(almoco({ intervalo_min: 60 }, si)).toBeNull();
  }
});

test("quem trabalhou até 6h, ou sem intervalo informado, não é cobrado", () => {
  expect(almoco({ trabalhado_min: 290, intervalo_min: 0 }, normal)).toBeNull();
  expect(almoco({ trabalhado_min: 360, intervalo_min: 0 }, normal)).toBeNull();
  expect(almoco({ intervalo_min: null }, normal)).toBeNull();
});

test("o topo de cada dia diz a SI ou o que conferir", () => {
  const si: SiDays = {
    "2026-12-15": { kind: "si", numbers: ["221956", "221957"] }, "2026-12-16": { kind: "check", label: "SI rejeitada", detail: "207930" }, "2026-12-17": { kind: "normal" }
  };
  expect(peopleTable(equipe, semana, "2026-12-23", si).dayNotes).toEqual([
    null, { text: "SI 221956 +1", title: "SI 221956, 221957: a equipe não tira almoço", check: false }, { text: "SI rejeitada", title: "No SGPO: 207930", check: true }, null,
    { text: "sem programação", title: "O SGPO não tem programação ativa da equipe neste dia", check: false }
  ]);
  expect(peopleTable(equipe, semana, "2026-12-23").dayNotes).toEqual([null, null, null, null, null]);
});

test("o limite do dia é 2h extras ou 10h de trabalho, como no Ponto Diário", () => {
  // Jornada de 8h: 2h extras são 10h de trabalho; com jornada menor, o que pesa são as horas extras.
  const dia = (n: number, extra: number, base: number) => bateu(`2026-12-${15 + n}`, "07:00", "19:00", extra, { trabalhado_min: base + extra, base_min: base });
  const dois: PontoPessoas = { ponto_ate: "2026-12-18", pessoas: [{ nome: "ANA", funcao: "", sem_ponto: [], dias: [dia(0, 120, 480), dia(1, 121, 480), dia(2, 121, 360), dia(3, 100, 510)] }] };
  expect(peopleTable(dois, semana, "2026-12-23").rows[0].cells.slice(1).map((cell) => cell.over)).toEqual([false, true, true, true]);
});

test("saída da madrugada, batida faltando, hoje, dias à frente e ponto não carregado", () => {
  const dados: PontoPessoas = {
    ponto_ate: "2026-12-22",
    pessoas: [{ nome: "ANA", funcao: "", sem_ponto: [], dias: [bateu("2026-12-21", "08:00", "02:09", 459, { vira_a_noite: true }), bateu("2026-12-22", "07:04", null, 0), bateu("2026-12-23", "07:01", null, 0)] }]
  };
  const cells = peopleTable(dados, weekOf("2026-12-23"), "2026-12-23").rows[0].cells;
  expect(cells.map((cell) => [cell.state, cell.text, cell.clock])).toEqual([
    ["extra", "7h39", "08:00 às 02:09 (+1)"], ["incomplete", "falta batida", "entrou 07:04"], ["open", "em aberto", "entrou 07:01"], ["future", "", null], ["future", "", null]
  ]);
  expect(peopleTable({ ...dados, ponto_ate: "2026-12-21", pessoas: [{ ...dados.pessoas[0], dias: [] }] }, weekOf("2026-12-22"), "2026-12-26").rows[0].cells[1]).toMatchObject({ state: "waiting", text: "sem ponto ainda" });
});

test("batida faltando com hora extra já contada mostra as duas coisas", () => {
  const falta: PontoPessoas = { ponto_ate: "2026-12-17", pessoas: [{ nome: "ANA", funcao: "", sem_ponto: [], dias: [bateu("2026-12-17", "05:00", null, 60)] }] };
  expect(peopleTable(falta, semana, "2026-12-23").rows[0].cells[3]).toMatchObject({ state: "incomplete", minutes: 60, text: "1h00, falta batida" });
});

test("a frase do topo diz o total, o dia que pesou e o que conferir", () => {
  expect(weekSummary(peopleTable(equipe, semana, "2026-12-23"))).toEqual({
    total: "37h17",
    text: "de hora extra da equipe na semana. Quinta-feira concentrou 19h14, e 5 pessoas passaram do limite do dia (2h extras ou 10h de trabalho).",
    check: null,
    si: null,
    rest: null
  });
});

test("a frase não exagera: dia que não concentra, uma pessoa só, semana em andamento e semana sem extra", () => {
  const igual: PontoPessoas = { ponto_ate: "2026-12-18", pessoas: [{ nome: "ANA", funcao: "", sem_ponto: [], dias: [bateu("2026-12-15", "07:00", "19:00", 130), bateu("2026-12-16", "07:00", "19:00", 110), bateu("2026-12-18", "07:00", "19:00", 100)] }] };
  expect(weekSummary(peopleTable(igual, semana, "2026-12-23"))).toEqual({ total: "5h40", text: "de hora extra da equipe na semana. 1 pessoa passou do limite do dia (2h extras ou 10h de trabalho).", check: null, si: null, rest: null });
  expect(weekSummary(peopleTable(igual, semana, "2026-12-17")).text).toStartWith("de hora extra da equipe na semana, até agora.");
  const umDia: PontoPessoas = { ponto_ate: "2026-12-18", pessoas: [{ nome: "ANA", funcao: "", sem_ponto: [], dias: [bateu("2026-12-19", "07:00", "12:00", 300)] }] };
  expect(weekSummary(peopleTable(umDia, semana, "2026-12-23")).text).toBe("de hora extra da equipe na semana. Foi tudo no sábado, e 1 pessoa passou do limite do dia (2h extras ou 10h de trabalho).");
  const nada: PontoPessoas = { ponto_ate: "2026-12-18", pessoas: [pessoa("ANA", [0, 0])] };
  expect(weekSummary(peopleTable(nada, semana, "2026-12-23"))).toMatchObject({ total: null, text: "Sem hora extra na semana." });
});

test("nome legível, com as partículas em minúscula", () => {
  expect(personName("JOSE RAIMUNDO SILVA DA COSTA")).toBe("Jose Raimundo Silva da Costa");
  expect(personName("  ANA   D'AVILA E SILVA ")).toBe("Ana D'avila e Silva");
});

test("a frase do almoço diz os dias, quantas pessoas e quanto da hora extra vem disso", () => {
  // 17/12 da MA-BCB-O006M: sem SI, cinco pessoas sem almoço, 2h de cada uma.
  expect(weekSummary(peopleTable(equipe, semana, "2026-12-23", normal)).check).toBe("Menos de 2h de almoço em dia sem SI: quinta-feira (5 pessoas). A conta usa as 2h, e 10h00 saíram da hora extra.");
  const curto: PontoPessoas = { ponto_ate: "2026-12-18", pessoas: [{ nome: "ANA", funcao: "", sem_ponto: [], dias: [bateu("2026-12-15", "07:00", "18:00", 20, { intervalo_min: 60 }), bateu("2026-12-16", "07:00", "17:00", 0, { intervalo_min: 60 }), bateu("2026-12-18", "07:00", "17:00", 0, { intervalo_min: 90 })] }] };
  expect(weekSummary(peopleTable(curto, semana, "2026-12-23", normal)).check).toBe("Menos de 2h de almoço em dia sem SI: terça-feira, quarta-feira e sexta-feira (1 pessoa em cada). A conta usa as 2h, e 0h20 saíram da hora extra.");
  const semExtra: PontoPessoas = { ponto_ate: "2026-12-18", pessoas: [{ nome: "ANA", funcao: "", sem_ponto: [], dias: [bateu("2026-12-16", "07:00", "17:00", 0, { intervalo_min: 60 })] }] };
  expect(weekSummary(peopleTable(semExtra, semana, "2026-12-23", normal)).check).toBe("Menos de 2h de almoço em dia sem SI: quarta-feira (1 pessoa).");
});

test("com SI na quinta, a semana não cobra almoço", () => {
  expect(weekSummary(peopleTable(equipe, semana, "2026-12-23", { ...normal, "2026-12-17": { kind: "si", numbers: ["221956"] } })).check).toBeNull();
});

test("a regra entra nos totais: 2h em dia sem SI, nada em dia com SI", () => {
  const comRegra = peopleTable(equipe, semana, "2026-12-23", normal);
  // Quinta sem almoço: cada um perde 2h (1154 - 600).
  expect(comRegra.dayTotals).toEqual([0, 496, 419, 554, 168]);
  const bruto: PontoPessoas = { ponto_ate: "2026-12-18", pessoas: [{ nome: "ANA", funcao: "", sem_ponto: [], dias: [bateu("2026-12-16", "07:00", "19:30", 120, { almoco_batido: false })] }] };
  const comSi = peopleTable(bruto, semana, "2026-12-23", { "2026-12-16": { kind: "si", numbers: ["221956"] } });
  expect(comSi.rows[0].cells[2]).toMatchObject({ minutes: 240, text: "4h00", over: true, restored: 120 });
  expect(weekSummary(comSi)).toMatchObject({ total: "4h00", check: null, si: "Dia com SI não tem almoço: quarta-feira. Sem esse desconto, 2h00 entraram na hora extra." });
});

test("quem não bateu: folga, ausência e falta deixam de ser só 'não bateu'", () => {
  const dados: PontoPessoas = { ponto_ate: "2026-12-22", pessoas: [{ nome: "ANA", funcao: "", dias: [], sem_ponto: [
    { data: "2026-12-14", motivo: "folga" }, { data: "2026-12-15", motivo: "falta" }, { data: "2026-12-16", motivo: "ausente" }, { data: "2026-12-17", motivo: "feriado" }
  ] }] };
  expect(peopleTable(dados, semana, "2026-12-23").rows[0].cells.map((cell) => [cell.state, cell.text])).toEqual([
    ["off", "folga"], ["missed", "falta"], ["off", "ausente"], ["off", "feriado"], ["absent", "não bateu"]
  ]);
  // Hoje, quem está de folga não está "em aberto"; dia à frente continua vazio.
  expect(peopleTable(dados, semana, "2026-12-14").rows[0].cells.slice(0, 2).map((cell) => cell.text)).toEqual(["folga", ""]);
});

test("descanso curto, dias seguidos e folga trabalhada aparecem no dia e na frase", () => {
  const alertas = [
    { codigo: "interjornada", detalhe: "9h57 entre as jornadas (mínimo 11h00)." }, { codigo: "dias_seguidos", detalhe: "8º dia seguido de trabalho." },
    { codigo: "folga_trabalhada", detalhe: "O dia era de folga e trabalhou 8h00, das 07:00 às 17:00." }, { codigo: "novo", detalhe: "x" }
  ];
  const ana = (nome: string, lista: typeof alertas) => ({ nome, funcao: "", sem_ponto: [], dias: [bateu("2026-12-16", "07:00", "17:00", 0, { alertas: lista })] });
  const table = peopleTable({ ponto_ate: "2026-12-22", pessoas: [ana("ANA", alertas), ana("BIA", alertas.slice(0, 1))] }, semana, "2026-12-23");
  expect(table.rows[0].cells[2].alerts.map((alert) => [alert.text, alert.title])).toEqual([
    ["descanso 9h57", alertas[0].detalhe], ["8º dia seguido", alertas[1].detalhe], ["era folga", alertas[2].detalhe]
  ]);
  expect(weekSummary(table).rest).toBe("Descanso: 2 pessoas com menos de 11h entre as jornadas, 1 pessoa com mais de 6 dias seguidos e 1 pessoa que trabalhou na folga.");
});
