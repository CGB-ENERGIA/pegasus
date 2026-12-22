/** A silhueta de cada tipo da planilha de frota. */
export const VEHICLE_SHAPES = ["moto", "leve", "picape", "caminhao", "munck", "sky", "oficina"] as const;
export type VehicleShape = (typeof VEHICLE_SHAPES)[number];

const RULES: Array<[RegExp, VehicleShape]> = [
  [/^MOTO/, "moto"],
  [/PICAPE|PICK/, "picape"],
  [/MUNCK/, "munck"],
  [/^SKY/, "sky"],
  [/CAMINHAO|CARRETA/, "caminhao"],
  [/OFICINA/, "oficina"]
];

export function shapeOf(vehicleType: string | null | undefined): VehicleShape {
  const type = (vehicleType ?? "").normalize("NFD").replace(/\p{M}/gu, "").trim().toUpperCase();
  return RULES.find(([pattern]) => pattern.test(type))?.[1] ?? "leve";
}
