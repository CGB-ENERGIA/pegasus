import { expect, test } from "bun:test";
import type { HistorySegment } from "./history";
import { reconcileMileage } from "./mileage";
import { segmentKm } from "./segment-km";

const drive = (distanceKm: number, path: number[][] = []): HistorySegment =>
  ({ state: "drive", startTime: "", endTime: "", distanceKm, durationMinutes: 10, start: null, end: null, path });

test("trecho guardado perde só o salto impossível que está no caminho dele", () => {
  const steady = [[-4, -45, 0, 60], [-4.05, -45, 300, 60]];
  expect(segmentKm(drive(5.8, steady))).toBe(5.8);
  expect(segmentKm(drive(30, [...steady, [-4.25, -45, 310, 60]]))).toBeCloseTo(7.8, 1);
  expect(segmentKm({ ...drive(5.8), path: undefined })).toBe(5.8);
});

test("cada dia escolhe entre hodômetro e GPS, e quem falha entra na lista de suspeitos", () => {
  const days = ["2026-12-13", "2026-12-14"];
  const odometer = {
    days,
    vehicles: [
      { imei: "1", plate: "UHY1H51", km: [124.4, 227] },
      { imei: "2", plate: "SOX2G09", km: [100, null] },
      { imei: "3", plate: "UHY-1J11", km: [0, 0] },
      // Corrige o km, mas a perda é pequena demais para cobrar conserto.
      { imei: "4", plate: "SMP0E61", km: [0, 0] }
    ]
  };
  const gps = new Map([
    ["UHY1H51", new Map([["2026-12-13", 234.6], ["2026-12-14", 304]])],
    ["SOX2G09", new Map([["2026-12-13", 101]])],
    ["UHY1J11", new Map([["2026-12-13", 229.4]])],
    ["SMP0E61", new Map([["2026-12-13", 1.2]])]
  ]);
  const { vehicles, suspects } = reconcileMileage(odometer, gps);
  expect(vehicles.map((vehicle) => vehicle.km)).toEqual([[234.6, 304], [100, null], [229.4, 0], [1.2, 0]]);
  expect(suspects).toEqual([
    { plate: "UHY-1J11", days: 1, odometerKm: 0, gpsKm: 229.4 },
    { plate: "UHY1H51", days: 2, odometerKm: 351.4, gpsKm: 538.6 }
  ]);
});
