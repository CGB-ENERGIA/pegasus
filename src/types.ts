export type VehicleStatus = "moving" | "stopped" | "service" | "offline";
export type AlertSeverity = "critical" | "warning" | "info";

export interface Coordinate {
  latitude: number;
  longitude: number;
  timestamp: number;
  speed: number;
  /** O ponto anterior e este não têm caminho no relatório. */
  gapBefore?: boolean;
  jumpMeters?: number;
}

export type WaypointKind = "start" | "stop" | "end" | "jump";

export interface StopPoint {
  index: number;
  kind: WaypointKind;
  latitude: number;
  longitude: number;
  timestamp: number;
  /** Minutos desta parada dentro do dia selecionado. */
  durationMinutes: number;
  /** Duração total da parada, inclusive se atravessar a meia-noite. */
  stayMinutes?: number;
  label: string;
  title: string;
  /** Ponto de início ou fim de deslocamento quando não há parada ali. */
  anchor?: boolean;
  jumpMeters?: number;
  isFuelStop?: boolean;
  fuelStationName?: string | null;
  /** Só combustível; o Arla vai à parte. */
  fuelLiters?: number | null;
  arlaLiters?: number;
  fuelType?: string | null;
  fuelRefillId?: string | null;
  /** Tudo o que foi passado no cartão nesta parada: diesel e Arla, ou dois tanques. */
  fuelRefillIds?: string[];
  isHotelStop?: boolean;
  hotelName?: string | null;
  /** Parada no lugar onde o carro costuma dormir, fora da base: o nome do hotel ou da cidade. */
  bed?: string;
  /** Nome do restaurante, no almoço, ou do hotel, no descanso, quando está na lista das equipes. */
  place?: string;
  /** Fora da jornada (antes de sair de onde dormiu ou depois de chegar para dormir): não é parada de trabalho. */
  rest?: boolean;
  /** Parada feita numa base da empresa (ex.: "Base Santa Inês"). */
  baseName?: string | null;
  /** Número da parada no dia, o mesmo no histórico e no mapa; ausente em descanso, início e fim. */
  pointLabel?: string;
  /** Primeira parada do dia num lugar diferente de onde o veículo passou a noite: ele chegou ali, não dormiu ali. */
  sleptElsewhere?: boolean;
  /** Fim do trajeto com a jornada ainda aberta: é o último sinal recebido, não o fim do trabalho. */
  lastSignal?: boolean;
  /** A parada de almoço do dia: no meio da jornada e descontada dela. */
  meal?: boolean;
  /** Minutos de almoço estimados dentro desta parada longa: o GPS não os vê, a regra das 2 horas sim. */
  lunchInside?: number;
  /** Parada no meio do turno no lugar onde a equipe descansa: ponto de apoio, não serviço de campo. */
  support?: boolean;
  /** Parada curta (5 a 14 min) no meio de um trecho: não é um ponto do dia nem entra nas contas de parada. */
  brief?: boolean;
  /** Parada de trabalho comparada com a programação do SGPO; ausente quando não dá para afirmar. */
  plan?: { inside: boolean; distanceM: number };
  /** Parada com OS aberta na oficina; `base` guarda a base em que o carro estava, se era uma. */
  workshop?: WorkshopOrder & { base: string | null };
}

/** Uma ida do carro à oficina, do mapa de oficina do CGB Frota. */
export interface WorkshopOrder {
  /** Número da OS. */
  os: string | null;
  kind: "preventiva" | "corretiva" | null;
  reason: string | null;
  from: number;
  /** null = ainda na oficina. */
  to: number | null;
  /** Previsão de liberação. */
  forecast: number | null;
  place: string | null;
  /** "Em Execução", "Aguar. Peças", "Em Serv. Externo"… */
  status: string | null;
  /** Aberta desde outro dia, com o carro rodando neste: voltou ao serviço e ninguém encerrou a OS. */
  driving?: boolean;
}

export interface FuelRefill {
  id: string;
  plate: string;
  timestamp: number;
  day: string;
  liters: number;
  pricePerLiter: number | null;
  totalValue: number | null;
  fuelType: string;
  stationName: string;
  stationCode: string | null;
  city: string | null;
  state: string | null;
  address: string | null;
  driver: string | null;
  odometer: number | null;
  /** O carro estava no posto quando o cartão passou, mesmo que por poucos minutos. Ausente não quer dizer que não estava. */
  atStation?: boolean;
}

export interface FuelStation {
  id: string;
  name: string;
  brand: string | null;
  latitude: number;
  longitude: number;
}

export interface Hotel {
  id: string;
  name: string;
  brand: string | null;
  /** Da lista das equipes, com o ponto conferido: só vale de perto. */
  team?: true;
  latitude: number;
  longitude: number;
}

/** Onde o veículo esteve há pouco: [longitude, latitude, instante]. */
export type TrailPoint = [number, number, number];

export interface Vehicle {
  id: string;
  imei: string;
  name: string;
  plate: string;
  driver: string;
  status: VehicleStatus;
  speed: number;
  latitude: number;
  longitude: number;
  heading: number;
  lastUpdate: number;
  stoppedMinutes: number;
  movingMinutes?: number;
  distanceTodayKm: number;
  /** O hodômetro da TrackCEO falhou neste dia: o km foi medido pelo GPS. */
  distanceByGps?: boolean;
  /** Caminho dos últimos minutos, só no painel ao vivo. */
  trail?: TrailPoint[];
  route: Coordinate[];
  stops: StopPoint[];
  /** Períodos sem nenhum sinal no dia do histórico, vistos no percurso completo: [começo, fim]. */
  silences?: Array<[from: number, to: number]>;
  repeatedSegments: number;
  /** Deslocamento entre 11h e 14h (trechos ≥ 2 km); ausente quando não houve. */
  lunch?: { km: number; trips: Array<Array<[number, number]>> };
  /** Equipe do cadastro (gerência, coordenação, supervisor, processo), quando o veículo casa com uma. */
  team?: VehicleTeam;
  /** Tipo do veículo na planilha de frota (ex.: MOTO, MUNCK, PICAPE LEVE). */
  vehicleType?: string;
  /** Setor na planilha de frota (ADM, OPERACIONAL, FROTA, RESERVA…). ADM vai para o grupo ADM. */
  sector?: string;
  /** As OS da oficina que tocam o dia do painel, da mais nova à mais antiga. */
  workshop?: WorkshopOrder[];
}

export interface VehicleTeam {
  prefix: string;
  name: string;
  responsavel: string;
  supervisor: string;
  coordenador: string;
  gerencia: string;
  base: string;
  processo: string;
}

export interface OperationAlert {
  id: string;
  vehicleId: string;
  severity: AlertSeverity;
  title: string;
  detail: string;
  occurredAt: number;
  action: string;
  /** Só na preventiva vencida, em km: quanto passou, em quanto era e em quanto o carro está. */
  preventive?: { over: number; next: number; current: number };
}

export interface DashboardData {
  source: "demo" | "trackceo" | "import";
  importKind?: "route" | "excess-speed";
  availableDays?: string[];
  selectedDay?: string | null;
  /** Em dia do histórico: a Open API está configurada, então o modo "Hoje · ao vivo" continua disponível. */
  liveAvailable?: boolean;
  generatedAt: number;
  vehicles: Vehicle[];
  alerts: OperationAlert[];
}


/** Obra programada no SGPO para uma equipe, já na ordem do dia. */
export interface PlannedWork {
  id: number;
  /** Posição na ordem do dia da equipe, a partir de 1. */
  order: number;
  time: string | null;
  status: string;
  kind: string | null;
  category: string | null;
  pep: string | null;
  note: string | null;
  city: string | null;
  period?: string | null;
  feeder?: string | null;
  /** Texto do campo SI; ausente quando o SGPO não informou (≠ null, que é "sem SI"). */
  si?: string | null;
  siRejected?: boolean;
  siPending?: boolean;
  latitude: number | null;
  longitude: number | null;
  points: Array<{ code: string; latitude: number; longitude: number }>;
  /** EME sem local no SGPO: a coordenada é de onde o carro mais ficou parado, e a que distância da cidade da obra. */
  estimated?: { minutes: number; cityKm: number | null };
  /** A coordenada do SGPO está longe demais do município da obra: não usar no mapa nem no desvio. */
  suspect?: boolean;
}

export interface TeamPlan {
  /** Prefixo da equipe no SGPO (ex.: MA-BCB-O001M). */
  prefix: string;
  vehicleId: string | null;
  vehicleName: string | null;
  works: PlannedWork[];
}

export interface DayPlan {
  day: string;
  configured: boolean;
  updatedAt: number | null;
  /** A leitura do SGPO está velha ou falhou: mostrar com aviso. */
  stale: boolean;
  error: string | null;
  teams: TeamPlan[];
  /** Equipes do SGPO sem veículo correspondente. */
  unmatched: string[];
}
