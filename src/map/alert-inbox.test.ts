import { expect, test } from "bun:test";
import type { OperationAlert, StopPoint, Vehicle } from "../types";
import { alertText, attentionCount, buildInbox, countKinds, fieldOnly, isSeen, readSeen, readWholeFleet, teamsFor, toggleSeen, writeWholeFleet } from "./alert-inbox";

const now = Date.parse("2026-12-22T16:45:00-03:00");
const MIN = 60_000;
const vehicle = (id: string, extra: Partial<Vehicle> = {}): Vehicle => ({
  id, imei: id, name: id, plate: id, driver: "", status: "stopped", speed: 0, latitude: -5, longitude: -46, heading: 0,
  lastUpdate: now - MIN, stoppedMinutes: 0, movingMinutes: 60, distanceTodayKm: 40, route: [], stops: [], repeatedSegments: 0, ...extra
});
const alert = (vehicleId: string, title: string, extra: Partial<OperationAlert> = {}): OperationAlert => ({
  id: `${vehicleId}-${title}`, vehicleId, severity: "warning", title, detail: "", occurredAt: now, action: "", ...extra
});
const live = (vehicles: Vehicle[], alerts: OperationAlert[]) => ({ source: "trackceo" as const, generatedAt: now, vehicles, alerts });
const offline = (minutes: number, extra: Partial<Vehicle> = {}) => ({ status: "offline" as const, lastUpdate: now - minutes * MIN, ...extra });

test("sem sinal só pede atenção quando a equipe rodou hoje, sumiu há 2 h e não está na base", () => {
  const inbox = buildInbox(live(
    [
      vehicle("PERDEU", offline(150)),
      vehicle("AGORA", offline(10)),
      vehicle("NABASE", offline(200, { latitude: -4.22169, longitude: -44.77613 })),
      vehicle("PARADO", offline(200, { distanceTodayKm: 0, movingMinutes: 0 })),
      vehicle("MUDO", offline(3 * 24 * 60))
    ],
    ["PERDEU", "AGORA", "NABASE", "PARADO", "MUDO"].map((id) => alert(id, "Veículo sem comunicação", { severity: "critical" }))
  ));
  const kinds = Object.fromEntries(inbox.map((team) => [team.vehicle.id, team.main.kind]));
  expect(kinds).toEqual({ PERDEU: "lost", AGORA: "quiet", NABASE: "quiet", PARADO: "quiet", MUDO: "mute" });
  expect(attentionCount(inbox)).toBe(1);
});

test("parada ao vivo: fora da programação sempre pede atenção; a comum, só com 3 h ou mais", () => {
  const inbox = buildInbox(live(
    [vehicle("FORA", { stoppedMinutes: 42 }), vehicle("LONGA", { stoppedMinutes: 189 }), vehicle("CURTA", { stoppedMinutes: 55 })],
    [alert("FORA", "Parada fora da programação"), alert("LONGA", "Parada acima do limite"), alert("CURTA", "Parada acima do limite")]
  ));
  expect(inbox.map((team) => [team.vehicle.id, team.main.kind, team.main.minutes])).toEqual([["FORA", "outside", 42], ["LONGA", "long", 189], ["CURTA", "short", 55]]);
  expect(inbox[1].main).toMatchObject({ startedAt: now - 189 * MIN, endedAt: null, place: { latitude: -5, longitude: -46 } });
});

test("no histórico, a parada traz início, fim e lugar, e os alertas da mesma equipe ficam juntos", () => {
  const start = Date.parse("2026-12-18T08:00:00-03:00");
  const stop = { index: 0, kind: "stop", latitude: -3.5, longitude: -45.5, timestamp: start, durationMinutes: 240, label: "", title: "" } as StopPoint;
  const inbox = buildInbox({
    source: "import", generatedAt: now,
    vehicles: [vehicle("A", { stops: [stop] })],
    alerts: [
      alert("A", "Parada prolongada", { id: `stop-A-${start}`, severity: "critical", occurredAt: start + 240 * MIN }),
      alert("A", "Excesso de velocidade", { detail: "13 trecho(s) · pico 110 km/h · 34 min", occurredAt: start - 60 * MIN })
    ]
  });
  expect(inbox).toHaveLength(1);
  expect(inbox[0].alerts.map((item) => item.kind)).toEqual(["speeding", "long"]);
  expect(inbox[0].alerts[0]).toMatchObject({ peakKmh: 110, count: 13, minutes: 34 });
  expect(inbox[0].alerts[1]).toMatchObject({ startedAt: start, endedAt: start + 240 * MIN, minutes: 240, place: { latitude: -3.5, longitude: -45.5 } });
});

test("filtro por tipo mostra a equipe por aquele alerta, da pior para a menor; sem filtro, só o que pede atenção", () => {
  const inbox = buildInbox(live(
    [vehicle("X", { stoppedMinutes: 200 }), vehicle("Y", { stoppedMinutes: 480 }), vehicle("Z", { stoppedMinutes: 40 })],
    ["X", "Y", "Z"].map((id) => alert(id, "Parada acima do limite"))
  ));
  expect(teamsFor(inbox, null).map((team) => team.vehicle.id)).toEqual(["Y", "X"]);
  expect(teamsFor(inbox, "short").map((team) => team.vehicle.id)).toEqual(["Z"]);
  expect(countKinds(inbox)).toMatchObject({ long: 2, short: 1, outside: 0, lost: 0 });
});

test("alerta de veículo que não está no painel não derruba a lista", () => {
  expect(buildInbox(live([], [alert("SUMIU", "Parada acima do limite")]))).toEqual([]);
});

test("visto vale para aquele alerta: parada nova no mesmo dia volta a aparecer", () => {
  const at = (minutes: number) => buildInbox(live([vehicle("X", { stoppedMinutes: minutes })], [alert("X", "Parada acima do limite")]))[0];
  const seen = toggleSeen([], at(200), now);
  expect(isSeen(at(200), seen)).toBe(true);
  // A mesma parada, minutos depois: o começo calculado varia um pouco.
  expect(isSeen(at(205), seen)).toBe(true);
  expect(isSeen(at(400), seen)).toBe(false);
  expect(isSeen(at(200), toggleSeen(seen, at(200), now))).toBe(false);
});

test("equipe só sai da lista quando todos os alertas que pedem atenção foram vistos", () => {
  const team = (outside: boolean) => buildInbox(live(
    [vehicle("X", { stoppedMinutes: 200 })],
    [alert("X", "Parada acima do limite"), ...(outside ? [alert("X", "Excesso de velocidade", { detail: "1 trecho(s) · pico 120 km/h · 2 min" })] : [])]
  ))[0];
  const seen = toggleSeen([], team(false), now);
  expect(isSeen(team(false), seen)).toBe(true);
  expect(isSeen(team(true), seen)).toBe(false);
});

test("vistos guardados: valor estragado vira lista vazia, e os de mais de 30 dias saem", () => {
  const store = (value: string | null) => ({ getItem: () => value });
  expect(readSeen(store(null), now)).toEqual([]);
  expect(readSeen(store("{quebrado"), now)).toEqual([]);
  const item = { plate: "X", kind: "long", startedAt: now, at: now };
  expect(readSeen(store(JSON.stringify([item, { ...item, at: now - 31 * 24 * 60 * MIN }, "lixo"])), now)).toEqual([item] as never);
});

test("o alerta em palavras: o que foi e quando", () => {
  const base = { id: "a", place: null, minutes: 189, startedAt: now - 189 * MIN, endedAt: null };
  expect(alertText({ ...base, kind: "long" }, now)).toEqual({ what: "Parado há 3h09", when: "desde 13:36" });
  expect(alertText({ ...base, kind: "outside", endedAt: now }, now)).toEqual({ what: "Parou 3h09", when: "das 13:36 às 16:45" });
  expect(alertText({ ...base, kind: "lost" }, now)).toEqual({ what: "Sem sinal há 3h09", when: "último às 13:36" });
  expect(alertText({ ...base, kind: "mute", minutes: 3 * 24 * 60, startedAt: now - 3 * 24 * 60 * MIN }, now)).toEqual({ what: "Sem sinal há 3 dias", when: "último em 19/12 às 16:45" });
  expect(alertText({ ...base, kind: "speeding", peakKmh: 110, count: 1, minutes: 34 }, now)).toEqual({ what: "Pico de 110 km/h", when: "1 trecho, 34 min no total" });
});

const team = (processo: string) => ({ prefix: "", name: "", responsavel: "", supervisor: "", coordenador: "", gerencia: "", base: "", processo });

test("só operacionais: administração, frota, transporte e reserva saem, menos em velocidade e fora da programação", () => {
  const vehicles = [
    vehicle("CAMPO", { stoppedMinutes: 200, sector: "OPERACIONAL", team: team("CONSTRUÇÃO") }),
    vehicle("ADM", { stoppedMinutes: 300, sector: "ADM", team: team("CONSTRUÇÃO") }),
    vehicle("RESERVA", { stoppedMinutes: 200, sector: "RESERVA", team: team("GERE") }),
    vehicle("FROTA", { stoppedMinutes: 200, sector: "OPERACIONAL", team: team("FROTA") }),
    vehicle("SEMCADASTRO", { stoppedMinutes: 200 })
  ];
  const inbox = buildInbox(live(vehicles, [
    ...vehicles.map(({ id }) => alert(id, "Parada acima do limite")),
    alert("ADM", "Excesso de velocidade", { detail: "2 trechos · pico 120 km/h · 6 min" }),
    alert("RESERVA", "Parada fora da programação")
  ]));
  const field = fieldOnly(inbox);
  expect(field.map((item) => [item.vehicle.id, item.alerts.map((each) => each.kind)])).toEqual([
    ["RESERVA", ["outside"]], ["ADM", ["speeding"]], ["CAMPO", ["long"]], ["SEMCADASTRO", ["long"]]
  ]);
  expect(field.every((item) => item.main === item.alerts[0])).toBe(true);
  expect(attentionCount(inbox) - attentionCount(field)).toBe(1);
});

test("a escolha entre operacionais e toda a frota fica lembrada, e o padrão é só operacionais", () => {
  const saved = new Map<string, string>();
  const storage = { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => void saved.set(key, value) };
  expect(readWholeFleet(storage)).toBe(false);
  writeWholeFleet(storage, true);
  expect(readWholeFleet(storage)).toBe(true);
});

test("preventiva vencida: pede atenção em qualquer carro, da que mais passou à que menos passou", () => {
  const due = Date.parse("2026-10-14T12:00:00-03:00");
  const late = (id: string, over: number) => alert(id, "Preventiva vencida", { id: `preventive-${id}-200781`, occurredAt: due, preventive: { over, next: 200_781, current: 200_781 + over } });
  const inbox = buildInbox(live([vehicle("POUCO"), vehicle("MUITO", { sector: "ADM" })], [late("POUCO", 48), late("MUITO", 2_665)]));
  expect(fieldOnly(inbox).map((team) => [team.vehicle.id, team.main.kind, team.main.overKm])).toEqual([["MUITO", "preventive", 2_665], ["POUCO", "preventive", 48]]);
  expect(attentionCount(inbox)).toBe(2);
  expect(alertText(inbox[0].main, now)).toEqual({ what: "Passou 2.665 km", when: "era aos 200.781 km, está com 203.446 km" });
  // Visto continua visto enquanto não houver outra preventiva, mesmo com o km subindo.
  const seen = toggleSeen([], inbox[1], now);
  expect(isSeen(buildInbox(live([vehicle("POUCO")], [late("POUCO", 300)]))[0], seen)).toBe(true);
});
