import type { StopPoint } from "../types";
import { distanceMeters } from "./fuel";

/** Bases da CGB. Os pontos foram conferidos com o local onde os carros de cada base param. */
export interface Base {
  code: string;
  name: string;
  latitude: number;
  longitude: number;
}

export const BASES: Base[] = [
  { code: "BCB", name: "Bacabal", latitude: -4.22169, longitude: -44.77613 },
  { code: "STI", name: "Santa Inês", latitude: -3.6818, longitude: -45.39644 },
  { code: "ITM", name: "Itapecuru Mirim", latitude: -3.40284, longitude: -44.358 },
  { code: "BDC", name: "Barra do Corda", latitude: -5.52693, longitude: -45.23293 },
  { code: "PDS", name: "Pedreiras", latitude: -4.57552, longitude: -44.60502 },
  { code: "PDT", name: "Presidente Dutra", latitude: -5.31092, longitude: -44.4867 }
];

/** Até essa distância do ponto, a parada foi na base. */
export const BASE_RADIUS_M = 300;

export function nearestBase(latitude: number, longitude: number): Base | null {
  let best: { base: Base; meters: number } | null = null;
  for (const base of BASES) {
    const meters = distanceMeters(base.latitude, base.longitude, latitude, longitude);
    if (meters <= BASE_RADIUS_M && (!best || meters < best.meters)) best = { base, meters };
  }
  return best?.base ?? null;
}

/**
 * Marca as paradas feitas numa base. `homeBase` é a base do veículo na frota (ex.: "STI"),
 * para sinalizar quando ele para na base de outra cidade. Rode depois de posto e hotel:
 * a base vale mais do que um posto ou hotel vizinho, mas não do que um abastecimento no cartão.
 */
export function annotateStopsWithBases(stops: StopPoint[], homeBase: string | undefined): StopPoint[] {
  const home = BASES.find((base) => base.code === (homeBase ?? "").trim().toUpperCase()) ?? null;
  return stops.map((stop) => {
    if (stop.kind !== "stop" || stop.anchor || stop.durationMinutes <= 0 || stop.fuelRefillId) return stop;
    const base = nearestBase(stop.latitude, stop.longitude);
    if (!base) return stop;
    return {
      ...stop,
      isFuelStop: false,
      fuelStationName: null,
      isHotelStop: false,
      hotelName: null,
      baseName: `Base ${base.name}${home && home.code !== base.code ? " (outra base)" : ""}`
    };
  });
}

/** Raio da área desenhada em volta da base, e a folga além da parada mais afastada. */
const AREA_MIN_RADIUS_M = 150;
const AREA_MARGIN_M = 40;

function formatMinutes(minutes: number) {
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`;
}

/**
 * Um pino por base. `visible` são as bases da camada (vazio = camada desligada) e `stops`, as paradas
 * do veículo selecionado: a base onde ele parou aparece sempre, com o total do dia na etiqueta.
 */
export function baseMarkers(
  visible: Base[],
  stops: StopPoint[],
  timeZone?: string
): Array<{ base: Base; label: string; radiusM: number; details: string[] }> {
  const byCode = new Map<string, StopPoint[]>();
  for (const stop of stops) {
    if (!stop.baseName) continue;
    const base = nearestBase(stop.latitude, stop.longitude);
    if (base) byCode.set(base.code, [...(byCode.get(base.code) ?? []), stop]);
  }
  return BASES.filter((base) => byCode.has(base.code) || visible.some((item) => item.code === base.code)).map((base) => {
    const here = byCode.get(base.code);
    if (!here) return { base, label: `Base ${base.name}`, radiusM: AREA_MIN_RADIUS_M, details: [] };
    const area = {
      radiusM: Math.round(
        here.reduce((max, stop) => Math.max(max, distanceMeters(base.latitude, base.longitude, stop.latitude, stop.longitude) + AREA_MARGIN_M), AREA_MIN_RADIUS_M)
      ),
      details: [...here].sort((a, b) => a.timestamp - b.timestamp).map((stop) => baseStopLabel(stop, timeZone))
    };
    const work = here.filter((stop) => !stop.rest);
    if (!work.length) return { base, label: `Base ${base.name}\nDescanso`, ...area };
    const total = work.reduce((sum, stop) => sum + stop.durationMinutes, 0);
    return { base, label: `Base ${base.name}\n${formatMinutes(total)} · ${work.length} ${work.length === 1 ? "parada" : "paradas"}`, ...area };
  });
}

/** Uma parada na base, como aparece ao passar o mouse na área: "07:24 às 08:06 · 42 min". */
export function baseStopLabel(stop: StopPoint, timeZone?: string): string {
  const time = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone });
  const period = `${time.format(stop.timestamp)} às ${time.format(stop.timestamp + (stop.stayMinutes ?? stop.durationMinutes) * 60_000)}`;
  return stop.rest ? `Descanso · ${period}` : `${period} · ${formatMinutes(stop.durationMinutes)}`;
}

/** Distância mínima entre dois pontos desenhados, para um não cobrir o outro. */
const DOT_GAP_M = 30;

export interface BaseStopDot {
  latitude: number;
  longitude: number;
  /** Ordem da parada naquela base, no dia; vazio para o pernoite. */
  number: string;
  title: string;
  lines: string[];
}

/** Um ponto por parada feita em base, com o que mostrar ao passar o mouse ou clicar. */
export function baseStopDots(stops: StopPoint[], timeZone?: string): BaseStopDot[] {
  const time = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone });
  const here = stops
    .flatMap((stop) => {
      const base = stop.baseName ? nearestBase(stop.latitude, stop.longitude) : null;
      return base ? [{ stop, base }] : [];
    })
    .sort((a, b) => a.stop.timestamp - b.stop.timestamp);

  const total = new Map<string, number>();
  for (const { stop, base } of here) if (!stop.rest) total.set(base.code, (total.get(base.code) ?? 0) + 1);

  const seen = new Map<string, number>();
  const dots: BaseStopDot[] = [];
  for (const { stop, base } of here) {
    let { latitude, longitude } = stop;
    // Parada quase em cima de outra: afasta em volta do ponto do GPS até achar espaço.
    for (let attempt = 1; attempt <= 24; attempt++) {
      if (dots.every((dot) => distanceMeters(dot.latitude, dot.longitude, latitude, longitude) > DOT_GAP_M)) break;
      const radius = (DOT_GAP_M + 6) * Math.ceil(attempt / 6);
      const angle = (attempt % 6) * (Math.PI / 3);
      latitude = stop.latitude + (radius * Math.sin(angle)) / 111_320;
      longitude = stop.longitude + (radius * Math.cos(angle)) / (111_320 * Math.cos((stop.latitude * Math.PI) / 180));
    }
    const left = stop.timestamp + (stop.stayMinutes ?? stop.durationMinutes) * 60_000;
    const period = [`Chegou às ${time.format(stop.timestamp)}`, `Saiu às ${time.format(left)}`];
    if (stop.rest) {
      dots.push({ latitude, longitude, number: "", title: `Base ${base.name} · Descanso`, lines: [...period, "Fora da jornada"] });
      continue;
    }
    const order = (seen.get(base.code) ?? 0) + 1;
    seen.set(base.code, order);
    dots.push({
      latitude,
      longitude,
      number: String(order),
      title: `Base ${base.name} · Parada ${order} de ${total.get(base.code)}`,
      lines: [...period, `Ficou ${formatMinutes(stop.durationMinutes)}`]
    });
  }
  return dots;
}
