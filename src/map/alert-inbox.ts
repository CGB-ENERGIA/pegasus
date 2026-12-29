import type { DashboardData, OperationAlert, Vehicle } from "../types";
import { plateKey } from "./checklist";
import { hours, moment } from "./repetition-page";
import { isFieldVehicle } from "./team-groups";
import { hasLostSignal } from "./vehicle-alert";

/**
 * A lista de trabalho da página de Alertas: junta os alertas por equipe e separa o que pede atenção do que é só
 * para acompanhar. Os tipos estão em ordem de importância, e é essa a ordem da tela.
 */
export const ATTENTION_KINDS = ["outside", "lost", "speeding", "preventive", "long"] as const;
export const WATCH_KINDS = ["short", "mute", "quiet"] as const;
export type AlertKind = (typeof ATTENTION_KINDS)[number] | (typeof WATCH_KINDS)[number];
const ORDER: readonly AlertKind[] = [...ATTENTION_KINDS, ...WATCH_KINDS];

export const KIND_TEXT: Record<AlertKind, { title: string; hint: string }> = {
  outside: { title: "Fora da programação", hint: "Parou longe de onde a programação do dia mandava" },
  lost: { title: "Perdeu o sinal em serviço", hint: "Rodou hoje, sumiu há 2 h ou mais e não está na base" },
  speeding: { title: "Excesso de velocidade", hint: "Trechos acima de 80 km/h" },
  preventive: { title: "Preventiva vencida", hint: "Continua rodando, sem agendamento no CGB Frota" },
  long: { title: "Parada de 3 h ou mais", hint: "Sem programação para dizer se era o lugar certo" },
  short: { title: "Parada de 30 min a 3 h", hint: "Normal em serviço de campo" },
  mute: { title: "Sem sinal há mais de 1 dia", hint: "Vale conferir o rastreador" },
  quiet: { title: "Sem sinal", hint: "Não rodou, está na base ou perdeu o sinal há pouco" }
};

export interface InboxAlert {
  id: string;
  kind: AlertKind;
  startedAt: number;
  /** null enquanto continua acontecendo. */
  endedAt: number | null;
  minutes: number;
  /** Velocidade: pico e número de trechos. */
  peakKmh?: number;
  count?: number;
  /** Preventiva, em km: quanto passou, em quanto era e em quanto o carro está. */
  overKm?: number;
  nextKm?: number;
  currentKm?: number;
  place: { latitude: number; longitude: number } | null;
}

export interface InboxTeam {
  vehicle: Vehicle;
  /** Do mais importante ao menos. */
  alerts: InboxAlert[];
  main: InboxAlert;
}

const MIN = 60_000;
const DAY_MIN = 24 * 60;
const LONG_MIN = 180;

/** O que pesa dentro do mesmo tipo: na velocidade, o pico; na preventiva, o km que passou; no resto, o tempo. */
const weight = (alert: InboxAlert) => alert.peakKmh ?? alert.overKm ?? alert.minutes;
const byImportance = (a: InboxAlert, b: InboxAlert) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || weight(b) - weight(a);
export const needsAttention = (alert: InboxAlert) => (ATTENTION_KINDS as readonly AlertKind[]).includes(alert.kind);

function read(alert: OperationAlert, vehicle: Vehicle, now: number): InboxAlert {
  const here = { latitude: vehicle.latitude, longitude: vehicle.longitude };
  const base = { id: alert.id, startedAt: alert.occurredAt, endedAt: alert.occurredAt as number | null, minutes: 0, place: here as InboxAlert["place"] };

  if (alert.preventive) {
    const { over, next, current } = alert.preventive;
    return { ...base, kind: "preventive", endedAt: null, overKm: over, nextKm: next, currentKm: current, place: null };
  }
  if (alert.title === "Excesso de velocidade") {
    const [count, peakKmh, minutes] = (alert.detail.match(/\d+/g) ?? []).map(Number);
    return { ...base, kind: "speeding", minutes: minutes ?? 0, peakKmh: peakKmh ?? 0, count: count ?? 1, place: null };
  }
  if (alert.title === "Veículo sem comunicação") {
    const minutes = Math.max(0, Math.round((now - vehicle.lastUpdate) / MIN));
    return { ...base, kind: hasLostSignal(vehicle, now) ? "lost" : minutes >= DAY_MIN ? "mute" : "quiet", startedAt: vehicle.lastUpdate, endedAt: null, minutes };
  }

  // Parada. No histórico o alerta aponta para a parada do dia; ao vivo, só há quanto tempo o carro está parado.
  const stop = alert.id.startsWith("stop-") ? vehicle.stops.find((item) => item.kind === "stop" && alert.id.endsWith(`-${item.timestamp}`)) : undefined;
  const minutes = Math.round(stop?.durationMinutes ?? vehicle.stoppedMinutes);
  return {
    ...base,
    kind: alert.title === "Parada fora da programação" ? "outside" : minutes >= LONG_MIN ? "long" : "short",
    startedAt: stop?.timestamp ?? now - minutes * MIN,
    endedAt: stop ? stop.timestamp + stop.durationMinutes * MIN : null,
    minutes,
    place: stop ? { latitude: stop.latitude, longitude: stop.longitude } : here
  };
}

export function buildInbox(data: Pick<DashboardData, "source" | "alerts" | "vehicles" | "generatedAt">): InboxTeam[] {
  const vehicles = new Map(data.vehicles.map((vehicle) => [vehicle.id, vehicle]));
  const teams = new Map<string, InboxTeam>();
  for (const alert of data.alerts) {
    const vehicle = vehicles.get(alert.vehicleId);
    if (!vehicle) continue;
    const item = read(alert, vehicle, data.generatedAt);
    const team = teams.get(vehicle.id);
    if (team) team.alerts.push(item);
    else teams.set(vehicle.id, { vehicle, alerts: [item], main: item });
  }
  return sorted([...teams.values()].map((team) => {
    const alerts = [...team.alerts].sort(byImportance);
    return { ...team, alerts, main: alerts[0] };
  }));
}

const sorted = (teams: InboxTeam[]) => teams.sort((a, b) => byImportance(a.main, b.main) || a.vehicle.plate.localeCompare(b.vehicle.plate));

/** Valem para qualquer carro: velocidade e manutenção são segurança, e quem tem programação no dia está em serviço. */
const FOR_ALL: ReadonlySet<AlertKind> = new Set<AlertKind>(["speeding", "preventive", "outside"]);

/** Só as equipes operacionais; dos outros carros, parados no escritório ou no pátio por natureza, apenas o que vale para todos. */
export function fieldOnly(inbox: readonly InboxTeam[]): InboxTeam[] {
  return sorted(inbox.flatMap((team) => {
    if (isFieldVehicle(team.vehicle)) return [team];
    const alerts = team.alerts.filter((alert) => FOR_ALL.has(alert.kind));
    return alerts.length ? [{ ...team, alerts, main: alerts[0] }] : [];
  }));
}

const FLEET_KEY = "pegasus.alertsFleet";
export function readWholeFleet(storage: Pick<Storage, "getItem"> | undefined): boolean {
  try {
    return storage?.getItem(FLEET_KEY) === "all";
  } catch {
    return false;
  }
}
export function writeWholeFleet(storage: Pick<Storage, "setItem"> | undefined, whole: boolean) {
  try {
    storage?.setItem(FLEET_KEY, whole ? "all" : "field");
  } catch {
    // Sem armazenamento: a escolha só não fica lembrada.
  }
}

const km = (value = 0) => `${value.toLocaleString("pt-BR")} km`;
const span = (minutes: number) => (minutes >= 2 * DAY_MIN ? `${Math.floor(minutes / DAY_MIN)} dias` : hours(minutes));

/** O alerta em duas linhas: o que aconteceu e quando. `now` diz se o dia precisa aparecer. */
export function alertText(alert: InboxAlert, now: number): { what: string; when: string } {
  const [start, end, today] = [moment(alert.startedAt), alert.endedAt === null ? null : moment(alert.endedAt), moment(now)];
  const at = start.date === today.date ? start.time : `${start.date} às ${start.time}`;
  if (alert.kind === "speeding") return { what: `Pico de ${alert.peakKmh} km/h`, when: `${alert.count} ${alert.count === 1 ? "trecho" : "trechos"}, ${hours(alert.minutes)} no total` };
  if (alert.kind === "preventive") return { what: `Passou ${km(alert.overKm)}`, when: `era aos ${km(alert.nextKm)}, está com ${km(alert.currentKm)}` };
  if (alert.kind === "lost" || alert.kind === "mute" || alert.kind === "quiet") return { what: `Sem sinal há ${span(alert.minutes)}`, when: `último às ${at}`.replace(/às (\d\d\/)/, "em $1") };
  return end ? { what: `Parou ${hours(alert.minutes)}`, when: `das ${start.time} às ${end.time}` } : { what: `Parado há ${hours(alert.minutes)}`, when: `desde ${at}` };
}

/** Equipes de um tipo de alerta, vistas por ele; sem tipo, as que pedem atenção. */
export function teamsFor(inbox: readonly InboxTeam[], kind: AlertKind | null): InboxTeam[] {
  if (!kind) return inbox.filter((team) => needsAttention(team.main));
  return sorted(inbox.flatMap((team) => {
    const main = team.alerts.find((alert) => alert.kind === kind);
    return main ? [{ ...team, main }] : [];
  }));
}

/** Equipes por tipo. Uma equipe com dois tipos conta nos dois. */
export function countKinds(inbox: readonly InboxTeam[]): Record<AlertKind, number> {
  return Object.fromEntries(ORDER.map((kind) => [kind, inbox.filter((team) => team.alerts.some((alert) => alert.kind === kind)).length])) as Record<AlertKind, number>;
}

/** Alerta que a pessoa já viu. Guardado pela placa, que é a mesma ao vivo e no histórico. */
export interface SeenAlert {
  plate: string;
  kind: AlertKind;
  startedAt: number;
  at: number;
}
export const SEEN_KEY = "pegasus.alertsSeen";
const SEEN_DAYS = 30;
/** Ao vivo, o começo da parada é calculado a cada leitura e varia alguns minutos. */
const SAME_ALERT_MS = 20 * MIN;

const matches = (seen: SeenAlert, plate: string, alert: InboxAlert) =>
  seen.plate === plate && seen.kind === alert.kind && Math.abs(seen.startedAt - alert.startedAt) <= SAME_ALERT_MS;
/** Os alertas que contam para a equipe sair da lista: os que pedem atenção ou, se não houver, todos. */
const relevant = (team: InboxTeam) => {
  const attention = team.alerts.filter(needsAttention);
  return attention.length ? attention : team.alerts;
};

export function isSeen(team: InboxTeam, seen: readonly SeenAlert[]): boolean {
  const plate = plateKey(team.vehicle.plate);
  return relevant(team).every((alert) => seen.some((item) => matches(item, plate, alert)));
}

/** Marca todos os alertas da equipe como vistos, ou desfaz. */
export function toggleSeen(seen: readonly SeenAlert[], team: InboxTeam, now: number): SeenAlert[] {
  const plate = plateKey(team.vehicle.plate);
  const others = seen.filter((item) => !team.alerts.some((alert) => matches(item, plate, alert)));
  return isSeen(team, seen) ? others : [...others, ...team.alerts.map(({ kind, startedAt }) => ({ plate, kind, startedAt, at: now }))];
}

export function readSeen(storage: Pick<Storage, "getItem"> | undefined, now: number): SeenAlert[] {
  try {
    const saved = JSON.parse(storage?.getItem(SEEN_KEY) ?? "[]") as SeenAlert[];
    if (!Array.isArray(saved)) return [];
    return saved.filter((item) => typeof item?.plate === "string" && ORDER.includes(item.kind) && Number.isFinite(item.startedAt) && now - item.at < SEEN_DAYS * DAY_MIN * MIN);
  } catch {
    return [];
  }
}

/** Equipes que pedem atenção e ainda não foram vistas: o número do sino. */
export const attentionCount = (inbox: readonly InboxTeam[], seen: readonly SeenAlert[] = []) => teamsFor(inbox, null).filter((team) => !isSeen(team, seen)).length;
