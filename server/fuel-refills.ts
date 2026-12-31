import * as XLSX from "xlsx";
import { createFuelMonths, readFuelIndex } from "./fuel-api";
import { createSharedRead } from "./shared-read";
import { store } from "./storage";

export const FUEL_REFILLS_KEY = "imports/fuel-refills.xlsx";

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

interface CacheEntry {
  etag: string;
  refills: FuelRefill[];
  byDay: Map<string, FuelRefill[]>;
  byPlateDay: Map<string, FuelRefill[]>;
}

let cache: CacheEntry | null = null;

function pad(value: number) {
  return String(value).padStart(2, "0");
}

/** Excel costuma gravar horário local como se fosse UTC — interpreta como America/Sao_Paulo. */
export function excelLocalToEpoch(value: unknown) {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    const stamp = Date.parse(
      `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}` +
        `T${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}:${pad(value.getUTCSeconds())}-03:00`
    );
    return Number.isFinite(stamp) ? stamp : NaN;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (!parsed) return NaN;
    const stamp = Date.parse(
      `${parsed.y}-${pad(parsed.m)}-${pad(parsed.d)}T${pad(parsed.H)}:${pad(parsed.M)}:${pad(parsed.S)}-03:00`
    );
    return Number.isFinite(stamp) ? stamp : NaN;
  }
  if (typeof value === "string" && value.trim()) {
    const normalized = value.trim().replace(" ", "T");
    const withZone = /[zZ]|[+-]\d{2}:?\d{2}$/.test(normalized)
      ? normalized
      : `${normalized}-03:00`;
    const stamp = Date.parse(withZone);
    return Number.isFinite(stamp) ? stamp : NaN;
  }
  return NaN;
}

const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
const dayFromEpoch = (timestamp: number) => DAY.format(timestamp);

function cleanText(value: unknown) {
  if (value == null) return null;
  const text = String(value).replace(/\s+/g, " ").trim();
  if (!text || text.toUpperCase() === "ND" || text.toUpperCase() === "N/D") return null;
  return text;
}

function normalizePlate(value: unknown) {
  return String(value ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/** Conferir o armazenamento a cada chamada custa idas à rede; 10 s bastam. */
const CHECK_MS = 10_000;
const apiMonths = createFuelMonths(store);
const versions = createSharedRead(async () => {
  const [sheet, index] = await Promise.all([store.stat(FUEL_REFILLS_KEY), readFuelIndex(store)]);
  return { sheet: sheet?.etag ?? "", index };
}, CHECK_MS);

/** Depois de gravar, para a próxima leitura já trazer o novo. */
export const forgetFuelVersions = () => versions.clear();

function stampOf({ sheet, index }: Awaited<ReturnType<typeof versions.get>>, from = "", to = "9999") {
  const revs = Object.entries(index?.days ?? {}).filter(([day]) => day >= from && day <= to).map(([day, { rev }]) => `${day}:${rev}`).sort();
  return [sheet, ...revs].join("|");
}

/** Identificador do que está guardado; com período, só muda quando algo desse período muda. */
export const fuelRefillsStamp = async (from?: string, to?: string) => stampOf(await versions.get(""), from, to);

/** Horário escrito na planilha, sem passar pelo fuso do computador: lê o número do Excel, não a data já convertida. */
export function parseFuelWorkbook(bytes: Uint8Array): FuelRefill[] {
  const workbook = XLSX.read(Buffer.from(bytes), { type: "buffer" });
  const sheetName = workbook.SheetNames.find((name) => /transa/i.test(name)) ?? workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });

  const refills: FuelRefill[] = [];
  for (const row of rows) {
    const plate = normalizePlate(row["PLACA"]);
    const timestamp = excelLocalToEpoch(row["DATA TRANSACAO"]);
    if (!plate || !Number.isFinite(timestamp)) continue;

    const stationName = cleanText(row["NOME ESTABELECIMENTO"]) ?? "Posto";
    const liters = Number(row["LITROS"]);
    const pricePerLiter = Number(row["VL/LITRO"]);
    const totalValue = Number(row["VALOR EMISSAO"]);
    const odometer = Number(row["HODOMETRO OU HORIMETRO"]);
    const code = cleanText(row["CODIGO TRANSACAO"]) ?? `${plate}-${timestamp}`;

    refills.push({
      id: String(code),
      plate,
      timestamp,
      day: dayFromEpoch(timestamp),
      liters: Number.isFinite(liters) ? liters : 0,
      pricePerLiter: Number.isFinite(pricePerLiter) ? pricePerLiter : null,
      totalValue: Number.isFinite(totalValue) ? totalValue : null,
      fuelType: cleanText(row["TIPO COMBUSTIVEL"]) ?? "Combustível",
      stationName,
      stationCode: cleanText(row["CODIGO ESTABELECIMENTO"]),
      city: cleanText(row["CIDADE"]),
      state: cleanText(row["UF"]),
      address: cleanText(row["ENDERECO"]),
      driver: cleanText(row["NOME MOTORISTA"]),
      odometer: Number.isFinite(odometer) ? odometer : null
    });
  }

  return refills;
}

/** O dia que veio da API vale inteiro no lugar do da planilha: o que foi cancelado na Ticket Log também sai daqui. */
export function joinRefills(sheet: readonly FuelRefill[], api: ReadonlyMap<string, FuelRefill[]>): FuelRefill[] {
  return [...sheet.filter((refill) => !api.has(refill.day)), ...[...api.values()].flat()].sort((a, b) => a.timestamp - b.timestamp);
}

let sheetCache: { etag: string; refills: FuelRefill[] } | null = null;
async function sheetRefills(etag: string) {
  if (!etag) return [];
  if (sheetCache?.etag === etag) return sheetCache.refills;
  const bytes = await store.getBytes(FUEL_REFILLS_KEY);
  if (!bytes) throw new Error("Não foi possível ler a planilha de abastecimentos.");
  sheetCache = { etag, refills: parseFuelWorkbook(bytes) };
  return sheetCache.refills;
}

export async function loadFuelRefills() {
  let refills: FuelRefill[];
  let etag: string;
  try {
    const version = await versions.get("");
    etag = stampOf(version);
    if (cache?.etag === etag) return cache.refills;
    const [fromSheet, fromApi] = await Promise.all([sheetRefills(version.sheet), apiMonths(version.index)]);
    refills = joinRefills(fromSheet, fromApi);
  } catch (error) {
    // Uma leitura que falhou não apaga o que já estava na tela.
    if (cache) return cache.refills;
    throw error;
  }

  const byDay = new Map<string, FuelRefill[]>();
  const byPlateDay = new Map<string, FuelRefill[]>();
  for (const refill of refills) {
    const dayList = byDay.get(refill.day) ?? [];
    dayList.push(refill);
    byDay.set(refill.day, dayList);

    const plateKey = `${refill.plate}:${refill.day}`;
    const plateList = byPlateDay.get(plateKey) ?? [];
    plateList.push(refill);
    byPlateDay.set(plateKey, plateList);
  }

  cache = { etag, refills, byDay, byPlateDay };
  return refills;
}

export async function getFuelRefillsForDay(
  day: string | null) {
  await loadFuelRefills();
  if (!cache) return [] as FuelRefill[];
  if (!day) return cache.refills;
  return cache.byDay.get(day) ?? [];
}

export async function getFuelRefillsForRange(
  from: string,
  to: string) {
  await loadFuelRefills();
  if (!cache) return [] as FuelRefill[];
  const start = from <= to ? from : to;
  const end = from <= to ? to : from;
  return cache.refills.filter((refill) => refill.day >= start && refill.day <= end);
}

export async function getFuelRefillsForPlateDay(
  plate: string,
  day: string | null) {
  await loadFuelRefills();
  if (!cache || !day) return [] as FuelRefill[];
  return cache.byPlateDay.get(`${normalizePlate(plate)}:${day}`) ?? [];
}

export async function fuelRefillStats() {
  const refills = await loadFuelRefills();
  const days = [...(cache?.byDay.keys() ?? [])].sort();
  const plates = new Set(refills.map((item) => item.plate));
  return {
    count: refills.length,
    plates: plates.size,
    days,
    stations: new Set(refills.map((item) => item.stationName)).size
  };
}
