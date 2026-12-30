import type { Coordinate, StopPoint } from "../types";
import { stopPeriod } from "./history-timeline";
import { placeName } from "./place-name";
import { formatWorkdayDuration } from "./workday";
import { workshopReason } from "./workshop";

/** O que o mapa conta de um ponto do percurso quando se clica nele. */
export interface PointCard {
  title: string;
  lines: string[];
}

interface Options {
  timeZone?: string;
  place?: (at: { latitude: number; longitude: number }) => string | null;
}

const duration = (minutes: number) => (minutes < 60 ? `${Math.round(minutes)} min` : formatWorkdayDuration(Math.round(minutes)));
const distance = (meters: number) => (meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`);
const capitalize = (value: string) => value.charAt(0).toLocaleUpperCase("pt-BR") + value.slice(1);
/** "Ipiranga" vira "Posto Ipiranga"; quem já traz a palavra fica como está. */
const named = (kind: string, name: string | null | undefined) => (!name ? kind : name.toLocaleLowerCase("pt-BR").startsWith(kind.toLocaleLowerCase("pt-BR")) ? name : `${kind} ${name}`);

function kindOf(stop: StopPoint): string {
  if (stop.kind === "jump") return `Salto de GPS${stop.jumpMeters ? ` · ${distance(stop.jumpMeters)}` : ""}`;
  if (stop.kind === "start") return "Início";
  if (stop.kind === "end") return stop.lastSignal ? "Último sinal" : "Fim";
  if (stop.workshop && !stop.meal) return "Oficina";
  if (stop.rest) return stop.place ? `Descanso · ${stop.place}` : "Descanso";
  if (stop.meal) return stop.place ? `Almoço · ${stop.place}` : "Almoço";
  if (stop.support) return "Ponto de apoio";
  if (stop.baseName) return stop.baseName;
  if (stop.isFuelStop) return named("Posto", stop.fuelStationName);
  if (stop.isHotelStop) return named("Hotel", stop.hotelName);
  if (stop.brief) return "Parada curta";
  if (stop.plan) return stop.plan.inside ? "Na programação" : "Fora da programação";
  return stop.anchor ? stop.title : "Parada";
}

export function pointCard(stop: StopPoint, route: readonly Coordinate[], options: Options = {}): PointCard {
  const { timeZone, place = placeName } = options;
  const clock = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone });
  const lines: string[] = [];
  if (stop.kind === "jump") {
    // O salto é marcado onde o sinal voltou; o ponto anterior do percurso é onde ele se perdeu.
    const back = route.findIndex((point) => point.gapBefore && point.timestamp === stop.timestamp);
    const returned = clock.format(stop.timestamp);
    const lost = back > 0 ? clock.format(route[back - 1].timestamp) : null;
    lines.push(
      lost === null ? `O sinal voltou às ${returned}` : lost === returned ? `O GPS pulou este trecho às ${returned}` : `Sem sinal das ${lost} às ${returned}`,
      "O caminho entre os dois pontos não foi registrado"
    );
  } else {
    const day = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone });
    lines.push(stopPeriod(stop, timeZone) ?? `${day.format(stop.timestamp)} · ${clock.format(stop.timestamp)}`);
    const minutes = stop.rest ? (stop.stayMinutes ?? stop.durationMinutes) : stop.durationMinutes;
    if (stop.kind === "stop" && !stop.anchor && minutes > 0) lines.push(`Ficou ${duration(minutes)}${stop.rest ? ", fora da jornada" : stop.meal ? ", descontado da jornada" : ""}`);
    if (stop.lunchInside) lines.push(`Almoço estimado de ${duration(stop.lunchInside)}, descontado da jornada`);
    if (stop.workshop && !stop.meal) {
      lines.push(workshopReason(stop.workshop));
      const where = [stop.workshop.base ?? stop.workshop.place, stop.workshop.os && `OS ${stop.workshop.os}`].filter(Boolean).join(" · ");
      if (where) lines.push(where);
    }
    if (stop.isFuelStop && stop.fuelLiters && stop.fuelLiters > 0) lines.push(`Abasteceu ${stop.fuelLiters.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L`);
    if (stop.plan && !stop.meal && !stop.rest) lines.push(`A ${distance(stop.plan.distanceM)} da obra${stop.plan.inside ? "" : " mais próxima"}`);
  }
  const near = place(stop);
  if (near) lines.push(capitalize(near));
  lines.push(`${stop.latitude.toFixed(5)}, ${stop.longitude.toFixed(5)}`);
  const kind = kindOf(stop);
  return { title: stop.pointLabel ? `Ponto ${stop.pointLabel} · ${kind}` : kind, lines };
}

/**
 * As paradas por trás dos marcadores clicados. Um marcador pode juntar duas paradas no mesmo lugar
 * ("3·5"), e dois marcadores podem estar um sobre o outro: as paradas numeradas vêm primeiro.
 */
export function pickedStops(stops: readonly StopPoint[], marks: ReadonlyArray<{ number: string; at: number }>): StopPoint[] {
  const found = new Set<StopPoint>();
  for (const mark of marks) {
    const numbers = mark.number.split("·").filter(Boolean);
    for (const stop of stops) if (numbers.length ? numbers.includes(stop.pointLabel ?? "") : !stop.pointLabel && stop.timestamp === mark.at) found.add(stop);
  }
  return [...found].sort((a, b) => Number(!a.pointLabel) - Number(!b.pointLabel) || a.timestamp - b.timestamp);
}
