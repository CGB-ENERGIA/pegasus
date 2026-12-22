import { chooseKm } from "../src/map/travel";
import { gpsKmByPlate } from "./route-report";
import { getDailyMileage, plateKey } from "./trackceo";

/** Quilometragem dos dias fechados: o hodômetro da TrackCEO conferido com o GPS do histórico. */

export interface MileageSuspect {
  plate: string;
  /** Em quantos dias o hodômetro falhou. */
  days: number;
  /** Só nesses dias: o que o hodômetro disse e o que o GPS mediu. */
  odometerKm: number;
  gpsKm: number;
}

export interface DailyMileage {
  days: string[];
  vehicles: Array<{ imei: string; plate: string; km: Array<number | null> }>;
}

/** Perda total a partir da qual vale cobrar o conserto do hodômetro. */
const SUSPECT_MIN_KM = 20;

const round = (value: number) => Number(value.toFixed(1));

export function reconcileMileage(odometer: DailyMileage, gps: Map<string, Map<string, number>>) {
  const suspects: MileageSuspect[] = [];
  const vehicles = odometer.vehicles.map((vehicle) => {
    const measured = gps.get(plateKey(vehicle.plate));
    const suspect: MileageSuspect = { plate: vehicle.plate, days: 0, odometerKm: 0, gpsKm: 0 };
    const km = vehicle.km.map((reported, index) => {
      const chosen = chooseKm(reported, measured?.get(odometer.days[index]));
      if (!chosen.byGps) return reported;
      suspect.days += 1;
      suspect.odometerKm += reported ?? 0;
      suspect.gpsKm += chosen.km;
      return round(chosen.km);
    });
    if (suspect.gpsKm - suspect.odometerKm >= SUSPECT_MIN_KM)
      suspects.push({ ...suspect, odometerKm: round(suspect.odometerKm), gpsKm: round(suspect.gpsKm) });
    return { ...vehicle, km };
  });
  suspects.sort((a, b) => b.gpsKm - b.odometerKm - (a.gpsKm - a.odometerKm));
  return { days: odometer.days, vehicles, suspects };
}

export async function getReconciledMileage(days: number) {
  const odometer = await getDailyMileage(days);
  // Sem o histórico, o hodômetro sozinho ainda serve.
  const gps = await gpsKmByPlate(odometer.days).catch(() => new Map<string, Map<string, number>>());
  return reconcileMileage(odometer, gps);
}
