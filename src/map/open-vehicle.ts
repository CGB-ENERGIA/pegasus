/**
 * Veículo aberto que os filtros do mapa escondem (motos, reserva, outra gerência). Escolhido no próprio mapa, segue
 * os filtros; pedido por outra página ("Ver no mapa" de um alerta), aparece assim mesmo, sem mexer nos filtros.
 */
type WithId = { id: string };

/** `asked`: o veículo que outra página mandou abrir. */
export const keepsSelection = (selected: string, filtered: readonly WithId[], asked: string | null) => asked === selected || filtered.some(({ id }) => id === selected);

/** `visible` mais o veículo aberto, quando ele está fora do que está marcado. */
export function withOpened<T extends WithId>(visible: readonly T[], filtered: readonly T[], all: readonly T[], selected: string | null, asked: string | null): T[] {
  if (!selected || visible.some(({ id }) => id === selected)) return [...visible];
  const opened = (asked === selected ? all : filtered).find(({ id }) => id === selected);
  return opened ? [...visible, opened] : [...visible];
}

interface Tracked {
  id: string;
  imei: string;
  plate: string;
}
const plateKey = (plate: string) => plate.toUpperCase().replace(/[^A-Z0-9]/g, "");
/** O histórico guarda só o fim do código do rastreador. */
const tracker = (imei: string) => imei.slice(-5);

/**
 * O carro aberto, na lista de outro dia. O id não serve: no ao vivo é o código inteiro do rastreador, no
 * histórico são os 5 últimos dígitos e, sem movimento no dia, vem do cadastro da frota. A placa é a mesma.
 */
export function followVehicle(followed: Pick<Tracked, "imei" | "plate"> | null, vehicles: readonly Tracked[]): string | null {
  const key = followed ? plateKey(followed.plate) : "";
  if (!followed || !key) return null;
  const same = vehicles.filter((vehicle) => plateKey(vehicle.plate) === key);
  if (same.length === 1 && /\d/.test(key)) return same[0].id;
  return same.find((vehicle) => tracker(vehicle.imei) === tracker(followed.imei))?.id ?? null;
}
