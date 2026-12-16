/** Motos (TIPO "MOTO" na planilha de frota). Ficam fora da visão até o usuário marcar "Motos". */
export function isMoto(vehicle: { vehicleType?: string }): boolean {
  return (vehicle.vehicleType ?? "").trim().toUpperCase() === "MOTO";
}

export function filterMotos<T extends { vehicleType?: string }>(vehicles: T[], includeMotos: boolean): T[] {
  return includeMotos ? vehicles : vehicles.filter((vehicle) => !isMoto(vehicle));
}
