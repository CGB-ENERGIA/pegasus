import { expect, test } from "bun:test";
import type { DashboardData, OperationAlert, Vehicle } from "../src/types";
import { attachWorkshop, createWorkshopSource, dropWorkshopAlerts, parseOrders } from "./workshop";

const settings = () => ({ url: "https://x.supabase.co", key: "k", token: "segredo" });
const NOW = Date.parse("2026-12-29T12:00:00-03:00");
const raw = { placa: "uhy-2c41", os: "26120183", tipo: "corrective", motivo: " Revisão ", entrada: "2026-12-29T12:04:00+00:00", saida: null, previsao: "2026-12-29T14:05:00+00:00", local: "Base pdt", situacao: "Em Execução" };
const parsed = { os: "26120183", kind: "corretiva" as const, reason: "Revisão", from: Date.parse("2026-12-29T09:04:00-03:00"), to: null, forecast: Date.parse("2026-12-29T11:05:00-03:00"), place: "Base pdt", status: "Em Execução" };

test("lê as OS por placa; linha sem placa ou sem entrada não entra", () => {
  expect(parseOrders([raw, { ...raw, placa: "" }, { ...raw, entrada: "x" }, null])).toEqual(new Map([["UHY2C41", [parsed]]]));
  expect(parseOrders({ erro: 1 })).toEqual(new Map());
});

test("uma leitura serve a todos os pedidos por dois minutos", async () => {
  let calls = 0;
  let now = NOW;
  const source = createWorkshopSource(settings, async (url, init) => {
    calls += 1;
    expect(url).toBe("https://x.supabase.co/rest/v1/rpc/pegasus_oficina");
    expect(JSON.parse(String(init.body))).toEqual({ p_token: "segredo", p_de: "2026-11-24", p_ate: "2026-12-29" });
    return Response.json([raw]);
  }, () => now);
  const [first] = await Promise.all([source.orders(), source.orders()]);
  expect(first.get("UHY2C41")).toEqual([parsed]);
  now += 60_000;
  await source.orders();
  expect(calls).toBe(1);
  now += 90_000;
  await source.orders();
  expect(calls).toBe(2);
});

test("sem a função no banco, ou fora do ar, o painel segue sem oficina; falha depois de uma leitura boa mantém a boa", async () => {
  let now = NOW;
  let ok = false;
  const source = createWorkshopSource(settings, async () => (ok ? Response.json([raw]) : new Response("{}", { status: 404 })), () => now);
  expect((await source.orders()).size).toBe(0);
  ok = true;
  now += 180_000;
  expect((await source.orders()).size).toBe(1);
  ok = false;
  now += 180_000;
  expect((await source.orders()).size).toBe(1);
  expect((await createWorkshopSource(() => ({}), async () => { throw new Error("não devia chamar"); }).orders()).size).toBe(0);
});

const car = (plate: string, over: Partial<Vehicle> = {}) => ({ id: plate, plate, stops: [], ...over }) as unknown as Vehicle;

test("cada carro recebe só as OS que tocam o dia do painel", () => {
  const orders = new Map([["UHY2C41", [parsed]]]);
  const dash = (selectedDay: string | null) => ({ selectedDay, vehicles: [car("UHY-2C41"), car("AAA1A11")] }) as unknown as DashboardData;
  expect(attachWorkshop(dash(null), orders, NOW).vehicles.map((vehicle) => vehicle.workshop)).toEqual([[parsed], undefined]);
  expect(attachWorkshop(dash("2026-12-28"), orders, NOW).vehicles[0].workshop).toBeUndefined();
});

test("quem está na oficina não alerta por estar parado nem por estar sem sinal; velocidade continua", () => {
  const alert = (id: string, vehicleId: string, title: string) => ({ id, vehicleId, title }) as OperationAlert;
  const stopAt = Date.parse("2026-12-29T09:30:00-03:00");
  const stop = { index: 1, kind: "stop", latitude: 0, longitude: 0, timestamp: stopAt, durationMinutes: 90, label: "", title: "" };
  const early = { ...stop, timestamp: Date.parse("2026-12-29T07:00:00-03:00"), durationMinutes: 40 };
  const vehicles = [car("A", { workshop: [parsed], stops: [early, stop] as Vehicle["stops"] }), car("B")];
  const live = { source: "trackceo", vehicles, alerts: [alert("1", "A", "Parada acima do limite"), alert("2", "A", "Veículo sem comunicação"), alert("3", "A", "Excesso de velocidade"), alert("4", "B", "Parada acima do limite")] } as unknown as DashboardData;
  expect(dropWorkshopAlerts(live, NOW).alerts.map((item) => item.id)).toEqual(["3", "4"]);
  const past = { source: "import", vehicles, alerts: [alert(`stop-A-${stopAt}`, "A", "Parada prolongada"), alert(`stop-A-${early.timestamp}`, "A", "Parada prolongada")] } as unknown as DashboardData;
  expect(dropWorkshopAlerts(past, NOW).alerts.map((item) => item.id)).toEqual([`stop-A-${early.timestamp}`]);
});
