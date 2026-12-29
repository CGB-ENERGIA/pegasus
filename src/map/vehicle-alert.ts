import type { Vehicle } from "../types";
import { nearestBase } from "./bases";
import { vehicleMoved } from "./movement";
import { activeOrder } from "./workshop";

/** Alerta piscando ao lado do veículo sem comunicação no mapa. */

/** Vermelho de alerta do triângulo e do anel de pulso. */
export const ALERT_RED = "#ff3131";

/**
 * Anel de pulso em volta do veículo: a cada piscada nasce junto dele (raio `start`) e se expande até sumir (`end`)
 * em `expandMs`, sempre antes da piscada seguinte.
 */
export const ALERT_RING = {
  start: { radius: 10, opacity: 0.9, fill: 0.18 },
  end: { radius: 26, opacity: 0, fill: 0 },
  expandMs: 600
} as const;

/** Metade do ciclo do piscar: aceso por este tempo, apagado pelo mesmo tempo. */
export const ALERT_BLINK_MS = 650;

/** Opacidades do piscar. O "apagado" não é zero para o ícone continuar sendo percebido entre as piscadas. */
export const ALERT_BLINK_LEVELS = { on: 1, off: 0.12 } as const;

/** Nível do ícone no passo `step` do temporizador: começa aceso e alterna. */
export const blinkLevel = (step: number) => (step % 2 === 0 ? ALERT_BLINK_LEVELS.on : ALERT_BLINK_LEVELS.off);

/** Veículo esmaecido pelo filtro (propriedade `dim`) leva o alerta junto, na mesma proporção do ícone do carro (0,28). */
export const alertOpacityExpression = (level: number) =>
  ["case", ["==", ["get", "dim"], 1], Number((level * 0.28).toFixed(4)), level] as const;

/** Só vira alerta depois de tanto tempo sem sinal: aparelho que desliga ao fim do expediente fica sem comunicação logo e não é problema. */
export const LOST_SIGNAL_MIN_MINUTES = 120;

const BRT_OFFSET = 3 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
/** Início do dia (00:00 em Brasília) que contém `now`. */
const startOfBrtDay = (now: number) => Math.floor((now - BRT_OFFSET) / DAY) * DAY + BRT_OFFSET;

/**
 * Perdeu o sinal durante o trabalho: está sem comunicação, já rodou hoje, o último sinal é de hoje e faz pelo menos
 * `LOST_SIGNAL_MIN_MINUTES`, e a última posição não é uma base. Quem está sem comunicação mas não rodou, ou parou na base
 * (aparelho dormindo no pátio), ou só tem sinal de outro dia (visão de histórico), não pisca, senão o mapa fica cheio de alertas.
 */
export const hasLostSignal = (
  vehicle: Pick<Vehicle, "status" | "distanceTodayKm" | "movingMinutes" | "route" | "lastUpdate" | "latitude" | "longitude" | "workshop">,
  now: number = Date.now()
) =>
  vehicle.status === "offline" &&
  vehicleMoved(vehicle) &&
  vehicle.lastUpdate >= startOfBrtDay(now) &&
  now - vehicle.lastUpdate >= LOST_SIGNAL_MIN_MINUTES * 60_000 &&
  !nearestBase(vehicle.latitude, vehicle.longitude) &&
  // Na oficina, a bateria desligada é o normal.
  !activeOrder(vehicle.workshop, now);
