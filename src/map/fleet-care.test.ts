import { describe, expect, test } from "bun:test";
import { careNotices, careOf, dueText, type CareSource } from "./fleet-care";

const TODAY = "2026-12-29";
const none: CareSource = { documents: [], preventive: null, schedule: null, km: null };
const doc = (type: string, due: string | null, created = "2026-01-01", title = "") => ({ type, title, due, created });

describe("documentos, pela regra do CGB Frota", () => {
  test("a versão que vence por último substitui as anteriores do mesmo tipo renovável", () => {
    const care = careOf({ ...none, documents: [doc("CRLV", "2026-01-10"), doc("CRLV", "2027-12-31"), doc("OUTROS", "2026-01-10"), doc("OUTROS", "2027-01-05")] }, TODAY);
    expect(care.documents.map(({ label, due, state }) => [label, due, state])).toEqual([["Outros", "2026-01-10", "expired"], ["Outros", "2027-01-05", "soon"], ["CRLV", "2027-12-31", "valid"]]);
  });
  test("vence em 30 dias ou menos é 'em breve'; no dia ainda não venceu", () => {
    const state = (due: string) => careOf({ ...none, documents: [doc("LAUDO", due)] }, TODAY).documents[0].state;
    expect([state("2026-12-28"), state("2026-12-29"), state("2027-01-28"), state("2027-01-29")]).toEqual(["expired", "soon", "soon", "valid"]);
  });
  test("diz quais essenciais faltam", () => {
    expect(careOf({ ...none, documents: [doc("CRLV", null)] }, TODAY).missing).toEqual(["Seguro", "IPVA"]);
  });
  test("texto do vencimento", () => {
    expect(["2026-12-25", "2026-12-28", "2026-12-29", "2026-12-30", "2027-01-05"].map((due) => dueText(due, TODAY))).toEqual(["vencido há 4 dias", "venceu ontem", "vence hoje", "vence amanhã", "vence em 7 dias"]);
  });
});

describe("preventiva", () => {
  const preventive = { day: "2026-11-10", km: 58_689, next: 65_689 };
  const km = (value: number) => ({ value, day: "2026-12-24" });
  const state = (source: Partial<CareSource>) => careOf({ ...none, ...source }, TODAY).preventive.state;
  test("vencida, perto e em dia, pelo km do último checklist", () => {
    expect(careOf({ ...none, preventive, km: km(81_219) }, TODAY).preventive).toMatchObject({ state: "overdue", remaining: -15_530, next: 65_689, current: 81_219 });
    expect([state({ preventive, km: km(65_189) }), state({ preventive, km: km(65_188) })]).toEqual(["near", "ok"]);
  });
  test("sem registro, sem km; agendamento e alerta mandam sobre o km", () => {
    expect([state({}), state({ preventive })]).toEqual(["unknown", "noKm"]);
    expect(state({ preventive, km: km(81_219), schedule: { type: "AGENDADO", day: "2026-12-30", base: "STI", reason: null } })).toBe("scheduled");
    expect(state({ preventive, km: km(81_219), schedule: { type: "ALERTA", day: null, base: "STI", reason: "Barulho" } })).toBe("alert");
  });
});

test("o cartão só avisa o que pede ação: vencido, uma semana para vencer e preventiva", () => {
  const care = careOf({
    documents: [doc("CERTIFICADO", "2026-12-25"), doc("LAUDO", "2027-01-05"), doc("SEGURO", "2027-01-20")],
    preventive: { day: "2026-11-10", km: 58_689, next: 65_689 }, km: { value: 81_219, day: "2026-12-24" }, schedule: null
  }, TODAY);
  expect(careNotices(care, TODAY)).toEqual([
    { tone: "bad", text: "Certificado vencido há 4 dias" },
    { tone: "warn", text: "Laudo vence em 7 dias" },
    { tone: "bad", text: "Preventiva passou 15.530 km" }
  ]);
  expect(careNotices(careOf(none, TODAY), TODAY)).toEqual([]);
});

test("registro provisório (km 0 ou 111) não vira 'passou 27 mil km'", () => {
  const care = careOf({ ...none, preventive: { day: "2026-08-31", km: 111, next: 444 }, km: { value: 9_134, day: "2026-12-24" } }, TODAY);
  expect(care.preventive.placeholder).toBe(true);
  expect(careNotices(care, TODAY)).toEqual([]);
});
