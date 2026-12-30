import { expect, test } from "bun:test";
import * as XLSX from "xlsx";
import { joinRefills, parseFuelWorkbook, type FuelRefill } from "./fuel-refills";

const refill = (id: string, day: string, hhmm = "08:00"): FuelRefill => ({
  id, plate: "ABC1D23", timestamp: Date.parse(`${day}T${hhmm}:00-03:00`), day, liters: 10, pricePerLiter: 7, totalValue: 70, fuelType: "DIESEL", stationName: "POSTO", stationCode: null, city: null, state: null, address: null, driver: null, odometer: null
});

test("o horário da planilha é o de Brasília, qualquer que seja o fuso do computador", () => {
  const sheet = XLSX.utils.aoa_to_sheet([["CODIGO TRANSACAO", "PLACA", "DATA TRANSACAO", "LITROS"], [7, "ABC-1D23", 46357.276620370372, 20]]);
  sheet.C2.z = "dd/mm/yyyy hh:mm:ss";
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Transações");
  const [first] = parseFuelWorkbook(XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Uint8Array);
  expect(new Date(first.timestamp).toISOString()).toBe("2026-12-01T09:38:20.000Z");
  expect([first.id, first.plate, first.day, first.liters]).toEqual(["7", "ABC1D23", "2026-12-01", 20]);
});

test("o dia que veio da API substitui o da planilha inteiro; os outros continuam", () => {
  const sheet = [refill("1", "2026-12-13"), refill("2", "2026-12-14"), refill("cancelada", "2026-12-14")];
  const api = new Map([["2026-12-14", [refill("3", "2026-12-14", "07:00"), refill("2", "2026-12-14")]], ["2026-12-15", [refill("4", "2026-12-15")]]]);
  expect(joinRefills(sheet, api).map((item) => item.id)).toEqual(["1", "3", "2", "4"]);
});
