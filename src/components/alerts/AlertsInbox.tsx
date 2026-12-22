import { useMemo, useState } from "react";
import { Check, Clock3, Gauge, MapPin, MapPinOff, RadioTower, Search, Undo2, X } from "lucide-react";
import { downloadCsv, formatNumber } from "../../format";
import {
  ATTENTION_KINDS,
  KIND_TEXT,
  WATCH_KINDS,
  alertText,
  countKinds,
  isSeen,
  teamsFor,
  toggleSeen,
  type AlertKind,
  type InboxTeam,
  type SeenAlert
} from "../../map/alert-inbox";
import { BASES } from "../../map/bases";
import { placeName } from "../../map/place-name";
import { Segmented } from "../controls";
import { Orientation } from "./Orientation";

const ICONS: Record<AlertKind, typeof Clock3> = {
  outside: MapPinOff, lost: RadioTower, speeding: Gauge, long: Clock3, short: Clock3, mute: RadioTower, quiet: RadioTower
};
const CHOICES_KEY = "pegasus.alerts";
interface Choices {
  kind: AlertKind | null;
  base: string | null;
  seen: boolean;
}
function readChoices(): Choices {
  try {
    const saved = JSON.parse(localStorage.getItem(CHOICES_KEY) ?? "{}") as Partial<Choices>;
    return { kind: saved.kind && saved.kind in KIND_TEXT ? saved.kind : null, base: typeof saved.base === "string" && saved.base ? saved.base : null, seen: saved.seen === true };
  } catch {
    return { kind: null, base: null, seen: false };
  }
}

const teamName = ({ vehicle }: InboxTeam) => vehicle.team?.prefix || vehicle.name;
const plural = (count: number, one: string, many: string) => `${formatNumber(count)} ${count === 1 ? one : many}`;
const baseName = (code: string) => BASES.find((base) => base.code === code)?.name ?? code;

interface Props {
  inbox: InboxTeam[];
  seen: SeenAlert[];
  onSeen: (seen: SeenAlert[]) => void;
  /** Ao vivo ou um dia fechado, já em palavras. */
  live: boolean;
  dayLabel: string;
  now: number;
  onMap: (vehicleId: string) => void;
}

/** A lista de trabalho: uma linha por equipe, da mais importante à menos, com o detalhe ao lado. */
export function AlertsInbox({ inbox, seen, onSeen, live, dayLabel, now, onMap }: Props) {
  const [choices, setChoices] = useState(readChoices);
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const { kind, base } = choices;

  const choose = (change: Partial<Choices>) => {
    const next = { ...choices, ...change };
    setChoices(next);
    setOpenId(null);
    try {
      localStorage.setItem(CHOICES_KEY, JSON.stringify(next));
    } catch {
      // Sem armazenamento: a escolha só não fica lembrada.
    }
  };

  const bases = useMemo(
    () => [...new Set(inbox.flatMap((team) => team.vehicle.team?.base || []))].sort((a, b) => baseName(a).localeCompare(baseName(b), "pt-BR")),
    [inbox]
  );
  const inBase = useMemo(() => (base ? inbox.filter((team) => team.vehicle.team?.base === base) : inbox), [base, inbox]);
  const counts = useMemo(() => countKinds(inBase), [inBase]);
  const attention = useMemo(() => teamsFor(inBase, null), [inBase]);
  const listed = useMemo(() => (kind ? teamsFor(inBase, kind) : attention), [attention, inBase, kind]);
  const pending = listed.filter((team) => !isSeen(team, seen));
  const done = listed.filter((team) => isSeen(team, seen));
  const waiting = attention.filter((team) => !isSeen(team, seen)).length;
  const places = useMemo(() => new Map(inBase.map((team) => [team.vehicle.id, team.main.place ? placeName(team.main.place) : null])), [inBase]);

  const term = query.trim().toLocaleLowerCase("pt-BR");
  const shown = (choices.seen ? done : pending).filter(
    (team) =>
      !term ||
      `${team.vehicle.plate} ${team.vehicle.name} ${team.vehicle.team?.prefix ?? ""} ${team.vehicle.team?.supervisor ?? ""} ${places.get(team.vehicle.id) ?? ""}`.toLocaleLowerCase("pt-BR").includes(term)
  );
  const chosen = shown.find((team) => team.vehicle.id === openId) ?? null;
  // Com espaço ao lado da lista, o primeiro já vem aberto; no celular o detalhe só abre no toque.
  const detail = chosen ?? shown[0] ?? null;

  const mark = (team: InboxTeam) => {
    const index = shown.indexOf(team);
    onSeen(toggleSeen(seen, team, Date.now()));
    // Segue para a próxima da fila, sem abrir nada para quem não tinha aberto.
    if (chosen) setOpenId((shown[index + 1] ?? shown[index - 1])?.vehicle.id ?? null);
  };

  const exportCsv = () =>
    downloadCsv("pegasus-alertas.csv", [
      ["Equipe", "Placa", "Supervisor", "Base", "Alerta", "O que", "Quando", "Local", "Visto"],
      ...shown.flatMap((team) =>
        team.alerts.map((alert) => {
          const text = alertText(alert, now);
          return [teamName(team), team.vehicle.plate, team.vehicle.team?.supervisor ?? "", team.vehicle.team?.base ?? "", KIND_TEXT[alert.kind].title, text.what, text.when, alert.place ? (placeName(alert.place) ?? "") : "", isSeen(team, seen) ? "Sim" : "Não"];
        })
      )
    ]);

  return (
    <>
      <p className="alerts-lead">
        {waiting ? (
          <>
            <strong>{plural(waiting, "equipe pede", "equipes pedem")} atenção</strong> {live ? "agora" : `em ${dayLabel}`}
            {base ? ` na base ${baseName(base)}` : ""}.
          </>
        ) : attention.length ? (
          <><strong>Tudo visto.</strong> {plural(attention.length, "equipe pedia", "equipes pediam")} atenção {live ? "hoje" : `em ${dayLabel}`}.</>
        ) : (
          <><strong>Nenhuma equipe pede atenção</strong> {live ? "agora" : `em ${dayLabel}`}.</>
        )}
      </p>

      <div className="alerts-kinds" role="group" aria-label="Tipo de alerta">
        {ATTENTION_KINDS.map((id) => {
          const Icon = ICONS[id];
          const count = counts[id];
          return (
            <button key={id} type="button" className={`is-${id}`} aria-pressed={kind === id} disabled={!count && kind !== id} onClick={() => choose({ kind: kind === id ? null : id })}>
              <Icon size={17} aria-hidden="true" />
              <strong>{formatNumber(count)}</strong>
              <span>{KIND_TEXT[id].title}</span>
              <small>{id === "speeding" && live ? "Calculado quando o dia fecha" : KIND_TEXT[id].hint}</small>
            </button>
          );
        })}
      </div>

      <div className="alerts-watch" role="group" aria-label="Só para acompanhar">
        <span>Só para acompanhar</span>
        {WATCH_KINDS.filter((id) => counts[id] || kind === id).map((id) => (
          <button key={id} type="button" aria-pressed={kind === id} title={KIND_TEXT[id].hint} onClick={() => choose({ kind: kind === id ? null : id })}>
            {KIND_TEXT[id].title} <b>{formatNumber(counts[id])}</b>
          </button>
        ))}
        {WATCH_KINDS.every((id) => !counts[id]) ? <em>nada no momento</em> : null}
      </div>

      <div className="alerts-filters">
        <Segmented
          label="Situação"
          value={choices.seen ? "seen" : "pending"}
          onChange={(value) => choose({ seen: value === "seen" })}
          options={[{ value: "pending", label: `Para ver ${pending.length}` }, { value: "seen", label: `Vistos ${done.length}` }]}
        />
        <label className="alerts-select">
          <span className="sr-only">Base</span>
          <select value={base ?? ""} onChange={(event) => choose({ base: event.target.value || null })}>
            <option value="">Todas as bases</option>
            {bases.map((code) => <option key={code} value={code}>{baseName(code)}</option>)}
            {base && !bases.includes(base) ? <option value={base}>{baseName(base)}</option> : null}
          </select>
        </label>
        <label className="search-field alerts-find">
          <Search size={16} aria-hidden="true" />
          <input type="search" placeholder="Buscar equipe, placa, supervisor ou cidade" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <button type="button" className="compact-button" disabled={!shown.length} onClick={exportCsv}>Exportar CSV</button>
      </div>

      {shown.length ? (
        <div className="alerts-work">
          <ol className="alerts-list">
            {shown.map((team, index) => {
              const text = alertText(team.main, now);
              const Icon = ICONS[team.main.kind];
              const place = places.get(team.vehicle.id);
              const group = !kind && team.main.kind !== shown[index - 1]?.main.kind ? team.main.kind : null;
              const others = team.alerts.length - 1;
              return (
                <li key={team.vehicle.id}>
                  {group ? <h3>{KIND_TEXT[group].title}</h3> : null}
                  <div className={`alerts-item is-${team.main.kind}${team === detail ? " is-open" : ""}`}>
                    <button type="button" className="alerts-item__open" aria-pressed={team === chosen} onClick={() => setOpenId(team.vehicle.id)}>
                      <Icon size={17} aria-hidden="true" />
                      <span className="alerts-item__who">
                        <strong>{teamName(team)}</strong>
                        <small>{[team.vehicle.plate, team.vehicle.team?.supervisor].filter(Boolean).join(" · ")}</small>
                      </span>
                      <span className="alerts-item__where">
                        <span>{team.main.kind === "speeding" ? "No percurso do dia" : (place ?? "Local sem cidade por perto")}</span>
                        <small>{others ? `mais ${plural(others, "alerta", "alertas")}` : (team.vehicle.team?.base ? `base ${baseName(team.vehicle.team.base)}` : "sem equipe no cadastro")}</small>
                      </span>
                      <span className="alerts-item__what">
                        <strong>{text.what}</strong>
                        <small>{text.when}</small>
                      </span>
                    </button>
                    <button type="button" className="compact-button alerts-item__seen" title={choices.seen ? "Voltar para a lista" : "Marcar como visto"} aria-label={`${choices.seen ? "Voltar para a lista" : "Marcar como visto"}: ${teamName(team)}`} onClick={() => mark(team)}>
                      {choices.seen ? <Undo2 size={16} aria-hidden="true" /> : <Check size={16} aria-hidden="true" />}
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
          {detail ? (
            <TeamDetail key={detail.vehicle.id} team={detail} seen={choices.seen} chosen={detail === chosen} now={now} live={live} onMap={onMap} onSeen={() => mark(detail)} onClose={() => setOpenId(null)} />
          ) : null}
        </div>
      ) : (
        <p className="alerts-none">
          {term || base ? "Nenhuma equipe com esse filtro." : choices.seen ? "Nada marcado como visto ainda." : kind ? "Nada deste tipo para ver." : "Nada para ver. Os tipos em \u201cSó para acompanhar\u201d continuam disponíveis acima."}{" "}
          {term || base || kind ? <button type="button" onClick={() => { setQuery(""); choose({ kind: null, base: null }); }}>Limpar filtros</button> : null}
        </p>
      )}
    </>
  );
}

const STATUS = { moving: "Em movimento", stopped: "Parado", offline: "Sem sinal", service: "Em serviço" } as const;

function TeamDetail({ team, seen, chosen, now, live, onMap, onSeen, onClose }: { team: InboxTeam; seen: boolean; chosen: boolean; now: number; live: boolean; onMap: (id: string) => void; onSeen: () => void; onClose: () => void }) {
  const { vehicle, alerts } = team;
  const facts: Array<[string, string]> = [
    ["Supervisor", vehicle.team?.supervisor || "—"],
    ["Base", vehicle.team?.base ? baseName(vehicle.team.base) : "—"],
    [live ? "Rodou hoje" : "Rodou no dia", `${formatNumber(vehicle.distanceTodayKm, vehicle.distanceTodayKm < 10 ? 1 : 0)} km`],
    ...(live ? [["Agora", STATUS[vehicle.status]] as [string, string]] : [["Veículo", vehicle.vehicleType || "—"] as [string, string]])
  ];
  return (
    <aside className={`alerts-detail${chosen ? " is-chosen" : ""}`} aria-label={`Alertas de ${teamName(team)}`}>
      <header>
        <div>
          <h3>{teamName(team)}</h3>
          <p>{vehicle.plate}</p>
        </div>
        <button type="button" className="icon-button alerts-detail__close" onClick={onClose} aria-label="Fechar detalhe"><X size={17} aria-hidden="true" /></button>
      </header>
      <dl>
        {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <ul className="alerts-detail__list">
        {alerts.map((alert) => {
          const text = alertText(alert, now);
          const place = alert.place ? placeName(alert.place) : null;
          const Icon = ICONS[alert.kind];
          return (
            <li key={alert.id} className={`is-${alert.kind}`}>
              <Icon size={16} aria-hidden="true" />
              <div>
                <strong>{KIND_TEXT[alert.kind].title}</strong>
                <span>{text.what}, {text.when}{place ? `, ${/^a \d/.test(place) ? place : `em ${place}`}` : ""}.</span>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="alerts-detail__actions">
        <button type="button" className="alerts-primary" onClick={() => onMap(vehicle.id)}><MapPin size={16} aria-hidden="true" />Ver no mapa</button>
        <button type="button" className="compact-button" onClick={onSeen}>{seen ? <Undo2 size={15} aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}{seen ? "Voltar para a lista" : "Marcar como visto"}</button>
      </div>
      <Orientation vehicleId={vehicle.id} plate={vehicle.plate} slice="todos" />
    </aside>
  );
}
