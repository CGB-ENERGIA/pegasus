import { useId, useState } from "react";
import { ChevronDown, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import "./operation.css";

export interface RankingItem {
  vehicleId: string;
  title: string;
  subtitle: string;
  value: string;
}
export interface RankingSection {
  id: "deslocamento" | "posto" | "hotel" | "base" | "desvio";
  title: string;
  items: RankingItem[];
  emptyText: string;
}
export interface SideMenuProps {
  open: boolean;
  onToggle: () => void;
  sections: RankingSection[];
  onSelect: (vehicleId: string) => void;
  lunch: {
    enabled: boolean;
    onToggle: () => void;
    available: boolean;
    totalKm: number;
    byTeam: Array<{ label: string; km: number }>;
  };
  /** Programação do SGPO (camada no mapa). */
  plan: { enabled: boolean; onToggle: () => void; available: boolean; stale: boolean };
}

const km = (value: number) => `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;

function Section({
  section,
  onSelect,
  defaultOpen
}: {
  section: RankingSection;
  onSelect: (vehicleId: string) => void;
  defaultOpen: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  return (
    <section className="op-section">
      <h3>
        <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((v) => !v)}>
          <span>{section.title}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
      </h3>
      {open && (
        <div id={bodyId}>
          {section.items.length ? (
            <ol className="op-rank">
              {section.items.map((item, index) => (
                <li key={`${item.vehicleId}-${index}`}>
                  <button type="button" onClick={() => onSelect(item.vehicleId)}>
                    <span className="op-rank__pos">{index + 1}</span>
                    <span className="op-rank__text">
                      <strong>{item.title}</strong>
                      <span>{item.subtitle}</span>
                    </span>
                    <span className="op-rank__value">{item.value}</span>
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p className="op-empty">{section.emptyText}</p>
          )}
        </div>
      )}
    </section>
  );
}

export function SideMenu({ open, onToggle, sections, onSelect, lunch, plan }: SideMenuProps) {
  const [layersOpen, setLayersOpen] = useState(true);
  const layersId = useId();
  const panelId = useId();
  return (
    <aside className="op-side" data-open={open} aria-label="Rankings e camadas">
      <button
        type="button"
        className="op-side__handle"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? "Recolher menu lateral" : "Abrir menu lateral"}
        onClick={onToggle}
      >
        {open ? <PanelLeftClose size={16} aria-hidden="true" /> : <PanelLeftOpen size={16} aria-hidden="true" />}
        {!open && <span>Menu</span>}
      </button>

      <div id={panelId} className="op-side__panel" hidden={!open}>
        {sections.map((section, index) => (
          <Section key={section.id} section={section} onSelect={onSelect} defaultOpen={index === 0} />
        ))}

        <section className="op-section">
          <h3>
            <button
              type="button"
              aria-expanded={layersOpen}
              aria-controls={layersId}
              onClick={() => setLayersOpen((v) => !v)}
            >
              <span>Camadas</span>
              <ChevronDown size={14} aria-hidden="true" />
            </button>
          </h3>
          {layersOpen && (
            <div id={layersId} className="op-layers">
              <label className="op-check" data-disabled={!lunch.available}>
                <input
                  type="checkbox"
                  checked={lunch.enabled && lunch.available}
                  disabled={!lunch.available}
                  onChange={lunch.onToggle}
                />
                <span className="op-check__text">
                  <strong>Deslocamento almoço</strong>
                  <small>
                    {lunch.available
                      ? "Trechos acima de 2 km entre 11h e 14h"
                      : "Disponível no histórico ou com um veículo selecionado"}
                  </small>
                </span>
              </label>
              {lunch.enabled && lunch.available && (
                <div className="op-lunch" aria-live="polite">
                  <p>
                    <strong>{km(lunch.totalKm)}</strong> no total
                  </p>
                  {lunch.byTeam.length > 0 && (
                    <ul>
                      {lunch.byTeam.map((row) => (
                        <li key={row.label}>
                          <span>{row.label}</span>
                          <span>{km(row.km)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <label className="op-check" data-disabled={!plan.available}>
                <input
                  type="checkbox"
                  checked={plan.enabled && plan.available}
                  disabled={!plan.available}
                  onChange={plan.onToggle}
                />
                <span className="op-check__text">
                  <strong>Programação</strong>
                  <small>
                    {plan.available
                      ? plan.stale
                        ? "Dados do SGPO desatualizados"
                        : "Serviços programados no SGPO"
                      : "Sem dados do SGPO para este dia"}
                  </small>
                </span>
                {plan.available && plan.stale && <span className="op-soon op-soon--warn">atrasada</span>}
              </label>

              <label className="op-check" data-disabled="true">
                <input type="checkbox" disabled checked={false} readOnly />
                <span className="op-check__text">
                  <strong>Desvio de rota</strong>
                </span>
                <span className="op-soon">em breve</span>
              </label>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
