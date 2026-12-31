import { formatDurationMinutes, formatEventTime, formatNumber } from "../format";
import { historyDuration } from "./day-history";
import { typicalFirstService } from "./first-service";
import type { AnalyticsEventRow, StopInsightRow, StopInsights } from "./insights";
import { durationText } from "./trip-time";

/** As análises da página Análises: o nome, em que grupo ficam, como são feitas e o que mostram. */
export type AnalysisGroup = "tempo" | "combustivel";
export const ANALYSIS_GROUPS: Array<{ id: AnalysisGroup; label: string }> = [
  { id: "tempo", label: "Tempo" },
  { id: "combustivel", label: "Combustível" }
];

export interface AnalysisView {
  id: string;
  label: string;
  group: AnalysisGroup;
  /** Uma frase dizendo de onde sai o número e em que ordem a lista está. */
  how: string;
  empty: string;
  /** Precisa das paradas do dia, que ao vivo ainda não existem. */
  needsStops: boolean;
  /** Número do índice. */
  headline: (insights: StopInsights) => string;
  rows: (insights: StopInsights) => StopInsightRow[];
  /** Total de que cada linha é uma parte; sem ele, não há fatia. */
  total?: (insights: StopInsights) => number;
}

/** No dia vem em `metricLabel`; no período, no começo ou no meio do texto do lugar. */
export const isIdle = (row: StopInsightRow) => row.metricLabel === "Não trabalhou" || /não trabalhou/i.test(row.placeName);

const teams = (count: number) => `${formatNumber(count)} ${count === 1 ? "equipe" : "equipes"}`;

export const ANALYSIS_VIEWS = [
  {
    id: "deslocamento", label: "Deslocamento", group: "tempo", needsStops: false,
    how: "Tempo em movimento de cada equipe, do maior para o menor.", empty: "Nenhum deslocamento neste recorte",
    headline: ({ totals }) => formatDurationMinutes(totals.movingMinutes), rows: (i) => i.deslocamento, total: ({ totals }) => totals.movingMinutes
  },
  {
    id: "paradas", label: "Atividade em campo", group: "tempo", needsStops: true,
    how: "Paradas da jornada fora de posto, da base e de onde o carro dorme, sem o almoço.", empty: "Nenhuma atividade em campo neste recorte",
    headline: ({ totals }) => formatDurationMinutes(totals.fieldMinutes), rows: (i) => i.paradas, total: ({ totals }) => totals.fieldMinutes
  },
  {
    id: "primeiroServico", label: "Até o primeiro serviço", group: "tempo", needsStops: true,
    how: "Da saída da manhã até a primeira parada de serviço de 15 min ou mais. No topo, quem mais passa do tempo de estrada.", empty: "Nenhuma saída com serviço neste recorte",
    headline: ({ primeiroServico }) => { const minutes = typicalFirstService(primeiroServico); return minutes === null ? "—" : historyDuration(minutes); }, rows: (i) => i.primeiroServico
  },
  {
    id: "menosProdutivas", label: "Menos produtivas", group: "tempo", needsStops: true,
    how: "Primeiro quem não saiu, depois quem teve menos tempo em campo.", empty: "Nenhuma equipe neste recorte",
    headline: (i) => { const idle = i.menosProdutivas.filter(isIdle).length; return `${formatNumber(idle)} sem rodar`; }, rows: (i) => i.menosProdutivas
  },
  {
    id: "foraDoCampo", label: "Parado fora do campo", group: "tempo", needsStops: true,
    how: "Tempo parado em posto e onde o carro dorme, somados.", empty: "Nenhuma parada em posto ou onde o carro dorme neste recorte",
    headline: ({ totals }) => formatDurationMinutes(totals.fuelMinutes + totals.hotelMinutes), rows: (i) => i.foraDoCampo, total: ({ totals }) => totals.fuelMinutes + totals.hotelMinutes
  },
  {
    id: "postos", label: "Paradas em postos", group: "tempo", needsStops: true,
    how: "Paradas perto de um posto do mapa ou com cartão usado no horário.", empty: "Nenhuma parada em posto neste recorte",
    headline: ({ totals }) => formatDurationMinutes(totals.fuelMinutes), rows: (i) => i.postos, total: ({ totals }) => totals.fuelMinutes
  },
  {
    id: "hoteis", label: "Onde o carro dorme", group: "tempo", needsStops: true,
    how: "Paradas da jornada a até 150 m de onde o carro passou mais de uma noite, fora da base. Uma obra ao lado também entra.", empty: "Nenhuma parada onde o carro dorme neste recorte",
    headline: ({ totals }) => formatDurationMinutes(totals.hotelMinutes), rows: (i) => i.hoteis, total: ({ totals }) => totals.hotelMinutes
  },
  {
    id: "jornada", label: "Saída e chegada", group: "tempo", needsStops: true,
    how: "Primeira saída e última chegada, só nos dias em que o carro rodou.", empty: "Nenhuma equipe rodou neste recorte",
    headline: ({ audit }) => teams(audit.jornada.length), rows: (i) => i.audit.jornada
  },
  {
    id: "semParada", label: "Cartão sem parada", group: "combustivel", needsStops: true,
    how: "Abastecimentos no cartão sem o carro no posto naquele horário, do maior volume para o menor.", empty: "Todo abastecimento tem parada no GPS",
    headline: ({ audit }) => formatNumber(audit.unmatchedCount), rows: (i) => i.audit.semParada
  },
  {
    id: "postoSemCartao", label: "Posto sem cartão", group: "combustivel", needsStops: true,
    how: "Paradas em posto sem uso do cartão, fora da base, do almoço e do descanso, da mais longa para a menor.", empty: "Toda parada em posto tem cartão",
    headline: ({ audit }) => formatNumber(audit.stationOnlyCount), rows: (i) => i.audit.postoSemCartao
  },
  {
    id: "consumo", label: "Consumo", group: "combustivel", needsStops: false,
    how: "Distância do GPS dividida pelos litros do cartão. O pior consumo vem primeiro.", empty: "Nenhum abastecimento para calcular",
    headline: ({ audit }) => (audit.fleetKmPerLiter > 0 ? `${formatNumber(audit.fleetKmPerLiter, 1)} km/L` : "—"), rows: (i) => i.audit.consumo
  },
  {
    id: "hodometro", label: "Hodômetro e GPS", group: "combustivel", needsStops: false,
    how: "Diferença entre o hodômetro informado no posto e o GPS. Precisa de dois abastecimentos.", empty: "Nenhuma equipe com duas leituras de hodômetro",
    headline: ({ audit }) => teams(audit.hodometro.length), rows: (i) => i.audit.hodometro
  }
] as const satisfies readonly AnalysisView[];

/** Combustível só aparece com abastecimento no recorte: sem ele, os números seriam traços ou acusações falsas. */
export const shownGroups = ({ audit }: { audit: Pick<StopInsights["audit"], "cardDays"> }) => ANALYSIS_GROUPS.filter((group) => group.id !== "combustivel" || audit.cardDays > 0);

export type AnalysisViewId = (typeof ANALYSIS_VIEWS)[number]["id"];
export const viewOf = (id: string): AnalysisView | undefined => ANALYSIS_VIEWS.find((view) => view.id === id);

export interface TimePart {
  id: "moving" | "field" | "fuel" | "hotel";
  label: string;
  minutes: number;
  share: number;
  view: AnalysisViewId;
}

/** Como o tempo se dividiu, da maior parte para a menor. */
export function timeShares({ totals }: Pick<StopInsights, "totals">): TimePart[] {
  if (totals.totalMinutes <= 0) return [];
  const parts: Array<Omit<TimePart, "share">> = [
    { id: "moving", label: "Deslocamento", minutes: totals.movingMinutes, view: "deslocamento" },
    { id: "field", label: "Em campo", minutes: totals.fieldMinutes, view: "paradas" },
    { id: "fuel", label: "Em postos", minutes: totals.fuelMinutes, view: "postos" },
    { id: "hotel", label: "Onde o carro dorme", minutes: totals.hotelMinutes, view: "hoteis" }
  ];
  return parts.filter((part) => part.minutes > 0).map((part) => ({ ...part, share: part.minutes / totals.totalMinutes })).sort((a, b) => b.minutes - a.minutes);
}

export function matchesRow(row: StopInsightRow, query: string): boolean {
  return `${row.plate} ${row.name} ${row.placeName}`.toLocaleLowerCase("pt-BR").includes(query.trim().toLocaleLowerCase("pt-BR"));
}

const liters = (value: number | undefined) => (value && value > 0 ? `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L` : "—");

/** O que cada evento tem para mostrar, em pares de rótulo e valor. */
export function eventFields(event: AnalyticsEventRow): Array<[label: string, value: string]> {
  if (event.kind === "shift") return [["Saída", formatEventTime(event.arrivedAt)], ["Chegada", formatEventTime(event.departedAt)]];
  if (event.kind === "first") return [["Saiu", formatEventTime(event.arrivedAt)], ["Começou", formatEventTime(event.departedAt)], ["Levou", historyDuration(event.durationMinutes)], ["Estrada", `cerca de ${durationText(event.roadMinutes ?? 0)}`]];
  if (event.kind === "refill") return [["Cartão", formatEventTime(event.arrivedAt)], ["Litros", liters(event.liters)]];
  if (event.kind === "odometer") return [["Cartão", formatEventTime(event.arrivedAt)], ["Hodômetro", event.placeName.split("hodômetro ").at(-1) || event.placeName]];
  if (event.kind === "moving-day") return event.durationMinutes > 0 ? [["Tempo", formatDurationMinutes(event.durationMinutes)]] : [["Litros", liters(event.liters)]];
  const fields: Array<[string, string]> = [["Entrou", formatEventTime(event.arrivedAt)], ["Saiu", formatEventTime(event.departedAt)], ["Duração", formatDurationMinutes(event.durationMinutes)]];
  if (event.countedMinutes != null && event.countedMinutes !== event.durationMinutes) fields.push(["No recorte", formatDurationMinutes(event.countedMinutes)]);
  return fields;
}
