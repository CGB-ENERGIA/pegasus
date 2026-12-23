import type { PessoaDia } from "../../server/gerenciador";
import type { DaySi } from "./si-rule";

/**
 * A regra do almoço da operação aplicada às horas de uma pessoa num dia: programação normal, 2 horas
 * de almoço; com SI, não há almoço. O Gerenciador não conhece a SI: ele desconta o almoço batido ou, com
 * só entrada e saída, o previsto na Escala. Sem certeza sobre a SI, vale a conta dele.
 */
export const LUNCH_MIN = 120;
/** A mesma tolerância do Ponto Diário: 1h50 vale como 2h. */
export const LUNCH_TOLERANCE_MIN = 10;
/** Só tem almoço quem trabalhou mais de 6h. */
export const LUNCH_REQUIRED_AFTER_MIN = 360;
/** Saldo de até isto não é hora extra (tolerância de marcação do Gerenciador). */
const EXTRA_TOLERANCE_MIN = 10;

export interface CountedDay {
  extra: number;
  worked: number;
  /** Hora extra que saiu porque o almoço do dia foi menor que 2h. */
  removed: number;
  /** Hora extra que entrou porque em dia com SI não se desconta o almoço que não foi batido. */
  restored: number;
}

const overtime = (balance: number) => (balance > EXTRA_TOLERANCE_MIN ? balance : 0);

export function countWithLunch(day: PessoaDia, si: DaySi | null): CountedDay {
  const { extra_min: extra, trabalhado_min: worked, intervalo_min: taken } = day;
  const same = { extra, worked, removed: 0, restored: 0 };
  if (!day.completo || taken === null) return same;
  if (si?.kind === "normal") {
    if (worked <= LUNCH_REQUIRED_AFTER_MIN || taken >= LUNCH_MIN - LUNCH_TOLERANCE_MIN) return same;
    const missing = LUNCH_MIN - taken;
    const left = extra ? overtime(extra - missing) : 0;
    return { extra: left, worked: worked - missing, removed: extra - left, restored: 0 };
  }
  if (si?.kind === "si" && day.almoco_batido === false && day.base_min !== null && taken > 0) {
    const whole = overtime(worked + taken - day.base_min);
    return { extra: whole, worked: worked + taken, removed: 0, restored: Math.max(0, whole - extra) };
  }
  return same;
}
