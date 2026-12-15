import * as XLSX from "xlsx";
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

function dayFromEpoch(timestamp: number) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(timestamp);
}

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

let statCheckedAt = 0;
let lastEtag = "";

/** Identificador da versão atual do arquivo de abastecimentos (vazio se não houver). */
export async function fuelRefillsStamp() {
  const info = await store.stat(FUEL_REFILLS_KEY);
  return info ? info.etag : "";
}

export async function loadFuelRefills() {
  // Conferir o armazenamento a cada chamada custa uma ida à rede; 10 s bastam.
  if (cache && Date.now() - statCheckedAt < 10_000) return cache.refills;
  const info = await store.stat(FUEL_REFILLS_KEY);
  statCheckedAt = Date.now();
  if (!info) {
    cache = null;
    return [] as FuelRefill[];
  }
  if (cache && cache.etag === info.etag) return cache.refills;
  const bytes = await store.getBytes(FUEL_REFILLS_KEY);
  if (!bytes) return [] as FuelRefill[];
  lastEtag = info.etag;

  const workbook = XLSX.read(Buffer.from(bytes), {
    type: "buffer",
    cellDates: true
  });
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

  refills.sort((a, b) => a.timestamp - b.timestamp);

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

  cache = { etag: lastEtag, refills, byDay, byPlateDay };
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
