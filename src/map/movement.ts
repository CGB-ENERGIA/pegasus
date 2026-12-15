import type { Vehicle } from "../types";

export function vehicleMoved(
  vehicle: Pick<Vehicle, "distanceTodayKm" | "movingMinutes" | "route">
) {
  if ((vehicle.distanceTodayKm || 0) > 0) return true;
  if ((vehicle.movingMinutes || 0) > 0) return true;
  return (vehicle.route ?? []).some((point) => (point.speed || 0) >= 5);
}
