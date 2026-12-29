import { expect, test } from "bun:test";
import type { DashboardData, Vehicle } from "../src/types";
import { createCareSource, parseCare, withPreventiveAlerts } from "./fleet-care";

const payload = {
  documentos: [{ placa: "PEB-5623", tipo: "OUTROS", titulo: "Tacógrafo", vencimento: "2026-12-27", criado: "2026-01-01T00:00:00Z" }, { placa: "", tipo: "CRLV" }],
  preventivas: [{ placa: "SMP0E54", data: "2026-11-10", km: 58689, proxima: 65689 }],
  agendamentos: [{ placa: "SMP0E54", tipo: "AGENDADO", data: "2026-12-30", base: "STI", motivo: null }],
  kms: [{ placa: "SMP0E54", km: 81219, data: "2026-12-24" }]
};

test("junta por placa, com ou sem traço", () => {
  const care = parseCare(payload);
  expect([...care.keys()].sort()).toEqual(["PEB5623", "SMP0E54"]);
  expect(care.get("PEB5623")?.documents).toEqual([{ type: "OUTROS", title: "Tacógrafo", due: "2026-12-27", created: "2026-01-01T00:00:00Z" }]);
  expect(care.get("SMP0E54")).toEqual({
    documents: [], preventive: { day: "2026-11-10", km: 58689, next: 65689 }, schedule: { type: "AGENDADO", day: "2026-12-30", base: "STI", reason: null }, km: { value: 81219, day: "2026-12-24" }
  });
  expect(parseCare(null).size).toBe(0);
});

test("uma leitura vale 10 minutos; sem a função no banco responde que não há dados, sem dizer que o carro está sem documento", async () => {
  let now = 0;
  let calls = 0;
  let status = 404;
  const source = createCareSource(() => ({ url: "https://x.co", key: "k", token: "t" }), async () => { calls += 1; return status === 200 ? Response.json(payload) : new Response("{}", { status }); }, () => now);
  expect(await source.of("SMP0E54")).toBeNull();
  status = 200;
  now += 11 * 60_000;
  expect((await source.of("smp-0e54"))?.km?.value).toBe(81219);
  expect(await source.of("AAA1A11")).toEqual({ documents: [], preventive: null, schedule: null, km: null });
  expect(calls).toBe(2);
});

const NOW = Date.parse("2026-12-29T15:00:00-03:00");
const car = (plate: string, extra: Partial<Vehicle> = {}) => ({ id: plate, plate, name: plate, stops: [], ...extra }) as unknown as Vehicle;
const overdue = (plate: string, kmDay = "2026-12-28") => ({
  preventivas: [{ placa: plate, data: "2026-10-14", km: 193_781, proxima: 200_781 }],
  kms: [{ placa: plate, km: 201_415, data: kmDay }]
});
const alertsOf = (payload: unknown, vehicles: Vehicle[]) => withPreventiveAlerts({ alerts: [], vehicles, source: "trackceo" } as unknown as DashboardData, parseCare(payload), NOW).alerts;

test("preventiva vencida e carro rodando vira alerta, com o km que passou", () => {
  expect(alertsOf(overdue("SMP-6C60"), [car("SMP6C60")])).toEqual([{
    id: "preventive-SMP6C60-200781", vehicleId: "SMP6C60", severity: "warning", title: "Preventiva vencida", detail: "Passou 634 km", action: "Agendar",
    occurredAt: Date.parse("2026-10-14T12:00:00-03:00"), preventive: { over: 634, next: 200_781, current: 201_415 }
  }]);
});

test("agendada, em alerta, na oficina, parada há mais de uma semana ou em dia não gera alerta", () => {
  const scheduled = (tipo: string) => ({ ...overdue("SMP6C60"), agendamentos: [{ placa: "SMP6C60", tipo, data: "2026-12-30", base: "STI", motivo: null }] });
  expect(alertsOf(scheduled("AGENDADO"), [car("SMP6C60")])).toEqual([]);
  expect(alertsOf(scheduled("ALERTA"), [car("SMP6C60")])).toEqual([]);
  const order = { os: "1", kind: "corretiva" as const, reason: null, from: NOW - 3_600_000, to: null, forecast: null, place: null, status: null };
  expect(alertsOf(overdue("SMP6C60"), [car("SMP6C60", { workshop: [order] })])).toEqual([]);
  expect(alertsOf(overdue("SMP6C60"), [car("SMP6C60", { workshop: [{ ...order, driving: true }] })])).toHaveLength(1);
  expect(alertsOf(overdue("SMP6C60", "2026-12-20"), [car("SMP6C60")])).toEqual([]);
  expect(alertsOf({ ...overdue("SMP6C60"), kms: [{ placa: "SMP6C60", km: 200_700, data: "2026-12-28" }] }, [car("SMP6C60")])).toEqual([]);
  expect(alertsOf(overdue("SMP6C60"), [car("OUTRO11")])).toEqual([]);
});

test("sem resposta do CGB Frota o painel segue como estava", () => {
  const dashboard = { alerts: [], vehicles: [car("SMP6C60")] } as unknown as DashboardData;
  expect(withPreventiveAlerts(dashboard, null, NOW)).toBe(dashboard);
});

test("o painel não espera o CGB Frota além do prazo, e a leitura que chegar depois fica guardada", async () => {
  let answer: (response: Response) => void = () => undefined;
  const source = createCareSource(() => ({ url: "https://x.co", key: "k", token: "t" }), () => new Promise((resolve) => { answer = resolve; }), () => 0);
  expect(await source.all(5)).toBeNull();
  answer(Response.json(payload));
  await Bun.sleep(5);
  expect((await source.all(5))?.has("SMP0E54")).toBe(true);
});
