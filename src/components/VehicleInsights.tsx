import { useCallback, useMemo, useRef, useState } from "react";
import { Info } from "lucide-react";
import type { Coordinate, StopPoint, WorkshopOrder } from "../types";
import { insightOfDay } from "../map/day-insights";
import type { Workday } from "../map/workday";
import { DayInsightsModal } from "./DayInsightsModal";
import { usePonto } from "./usePonto";

interface Props {
  plate: string;
  prefix: string;
  name: string;
  /** Dia que está no mapa, AAAA-MM-DD. */
  day: string;
  km: number;
  stops: StopPoint[];
  route: Coordinate[];
  workshop?: WorkshopOrder[];
  workday: Workday | null;
  loading: boolean;
}

/** Um sinal solto num dia parado vira uma jornada de zero minuto, que não é jornada nenhuma. */
export const realWorkday = (workday: Workday | null) => (workday && (workday.end === null || workday.minutes > 0) ? workday : null);

/** O (i) do cartão do veículo: o mesmo resumo de Comparar dias, só com o dia que está no mapa. */
export function VehicleInsights(props: Props) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    button.current?.focus();
  }, []);
  return (
    <>
      <button
        ref={button}
        type="button"
        className={`compare-info ${open ? "is-on" : ""}`}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label="Resumo da operação"
        title="Resumo da operação"
      >
        <Info size={14} aria-hidden="true" />
      </button>
      {open ? <VehicleDay {...props} onClose={close} /> : null}
    </>
  );
}

/** À parte, para o ponto só ser buscado com a janela aberta. */
function VehicleDay({ plate, prefix, name, day, km, stops, route, workshop, workday, loading, onClose }: Props & { onClose: () => void }) {
  const { ponto, loading: pontoLoading } = usePonto(prefix, day, day);
  const sortedDays = useMemo(() => [day], [day]);
  const days = useMemo(() => {
    const worked = realWorkday(workday);
    return [{ day, workday: worked, insight: insightOfDay({ day, stops, workday: worked, distanceKm: km, route, workshop }) }];
  }, [day, km, route, stops, workday, workshop]);
  return <DayInsightsModal plate={plate} prefix={prefix} ponto={ponto} pontoLoading={pontoLoading} label={prefix || name} sortedDays={sortedDays} days={days} loading={loading} onClose={onClose} />;
}
