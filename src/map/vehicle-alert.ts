import type { Vehicle } from "../types";
import { vehicleMoved } from "./movement";

/** Alerta piscando ao lado do veículo sem comunicação no mapa. */

/** Metade do ciclo do piscar: aceso por este tempo, apagado pelo mesmo tempo. */
export const ALERT_BLINK_MS = 650;

/** Opacidades do piscar. O "apagado" não é zero para o ícone continuar sendo percebido entre as piscadas. */
export const ALERT_BLINK_LEVELS = { on: 1, off: 0.12 } as const;

/** Nível do ícone no passo `step` do temporizador: começa aceso e alterna. */
export const blinkLevel = (step: number) => (step % 2 === 0 ? ALERT_BLINK_LEVELS.on : ALERT_BLINK_LEVELS.off);

/** Veículo esmaecido pelo filtro (propriedade `dim`) leva o alerta junto, na mesma proporção do ícone do carro (0,28). */
export const alertOpacityExpression = (level: number) =>
  ["case", ["==", ["get", "dim"], 1], Number((level * 0.28).toFixed(4)), level] as const;

/**
 * Perdeu o sinal durante o trabalho: está sem comunicação e já rodou hoje. Quem está sem comunicação mas não
 * rodou (parado no pátio, aparelho dormindo) não pisca, senão o mapa fica cheio de alertas.
 */
export const hasLostSignal = (vehicle: Pick<Vehicle, "status" | "distanceTodayKm" | "movingMinutes" | "route">) =>
  vehicle.status === "offline" && vehicleMoved(vehicle);
