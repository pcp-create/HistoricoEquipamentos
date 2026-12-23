"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Plus,
  Search,
  X,
  Clock,
  User,
  MapPin,
  Wrench,
  ClipboardList,
  ExternalLink,
  CalendarOff,
  SlidersHorizontal,
} from "lucide-react";
import {
  calendarDay,
  calendarSources,
  type CalendarEvent,
} from "@/lib/calendar/model";
import {
  calendarEventText,
  operationStatusLabels,
  eventInterval,
  eventTone,
  timedEventLayout,
} from "@/lib/calendar/presentation";
import "./calendar-workspace.css";

type View = "month" | "week" | "day";
type Props = {
  title?: string;
  subtitle?: string;
  scoped?: boolean;
  allowCreate?: boolean;
  showEmployees?: boolean;
  renderEvent?: (event: CalendarEvent) => ReactNode;
  onOpen?: (event: CalendarEvent) => void;
  day: string;
  view: View;
  source: string;
  state: string;
  search: string;
  employee: string;
  employees: { id: string; name: string }[];
  programmingStatuses?: string[];
  availableProgrammingStatuses?: string[];
  onProgrammingStatuses?: (statuses: string[]) => void;
  events: CalendarEvent[];
  days: string[];
  loading: boolean;
  updated: string;
  canCreate: boolean;
  failed: boolean;
  onDay: (day: string) => void;
  onView: (view: View) => void;
  onSource: (source: string) => void;
  onState: (state: string) => void;
  onSearch: (search: string) => void;
  onEmployee: (employee: string) => void;
  onMove: (delta: number) => void;
  onRefresh?: () => void;
  onCreate: (day: string) => void;
  onEdit: (event: CalendarEvent) => void;
};
const icons = {
  operations: Wrench,
  visits: MapPin,
  tasks: ClipboardList,
  appointments: CalendarDays,
  absence: CalendarOff,
};
const states = {
  pending: "Pendente",
  completed: "Concluído",
  cancelled: "Cancelado",
};
const statuses: Record<string, string> = {
  executing: "Em execução",
  awaiting_review: "Aguardando revisão",
  reviewed: "Revisada",
  awaiting_execution: "Aguardando execução",
  scheduled: "Programada",
  completed: "Concluído",
  cancelled: "Cancelado",
};
const kinds: Record<string, string> = {
  personal: "Compromisso pessoal",
  leave: "Folga",
  vacation: "Férias",
  other: "Outro compromisso",
};
const dateLabel = (
  day: string,
  options: Intl.DateTimeFormatOptions = {
    day: "2-digit",
    month: "long",
    year: "numeric",
  },
) =>
  new Date(day + "T12:00:00Z").toLocaleDateString("pt-BR", {
    ...options,
    timeZone: "UTC",
  });
const timeLabel = (event: CalendarEvent) =>
  event.appointment?.allDay
    ? "Dia inteiro"
    : eventInterval(event)?.start === 0 &&
        event.appointment?.start.slice(0, 10) !== event.day
      ? "Desde 00:00"
      : event.time || "Sem horário";
function EventDetails({
  event,
  onClose,
  onEdit,
  renderEvent,
}: {
  renderEvent?: (event: CalendarEvent) => ReactNode;
  event: CalendarEvent;
  onClose: () => void;
  onEdit: (event: CalendarEvent) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const Icon = icons[eventTone(event)];
  return (
    <dialog
      ref={ref}
      className="cw-details"
      aria-label="Detalhes do compromisso"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <span className={"cw-type cw-tone-" + eventTone(event)}>
          <Icon size={18} />
          {event.appointment
            ? kinds[event.appointment.kind]
            : calendarSources[event.source]}
        </span>
        <button
          type="button"
          className="cw-icon-button"
          aria-label="Fechar detalhes"
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </header>
      <h2>{event.title}</h2>
      <span className={"cw-status cw-status-" + event.state}>
        {statuses[event.status] || states[event.state]}
      </span>
      <dl>
        <div>
          <dt>Data e horário</dt>
          <dd>
            {event.appointment ? (
              <>
                {dateLabel(event.appointment.start.slice(0, 10))}
                {!event.appointment.allDay &&
                  " às " + event.appointment.start.slice(11, 16)}{" "}
                até {dateLabel(event.appointment.end.slice(0, 10))}
                {!event.appointment.allDay &&
                  " às " + event.appointment.end.slice(11, 16)}
                {event.appointment.allDay && " · Dia inteiro"}
              </>
            ) : (
              <>
                {dateLabel(event.day)} · {timeLabel(event)}
              </>
            )}
          </dd>
        </div>
        {event.employee && (
          <div>
            <dt>Responsável</dt>
            <dd>{event.employee}</dd>
          </div>
        )}
        {event.customer && (
          <div>
            <dt>Cliente</dt>
            <dd>{event.customer}</dd>
          </div>
        )}
        {event.description && (
          <div>
            <dt>Observações</dt>
            <dd className="cw-notes">{event.description}</dd>
          </div>
        )}
        {event.appointment && (
          <div>
            <dt>Visibilidade</dt>
            <dd>
              {event.appointment.visibility === "private"
                ? "Somente o funcionário"
                : "Equipe"}
            </dd>
          </div>
        )}
      </dl>
      {renderEvent?.(event)}
      <footer>
        {event.appointment ? (
          event.appointment.editable && (
            <button
              className="button primary"
              type="button"
              onClick={() => {
                onClose();
                onEdit(event);
              }}
            >
              Editar compromisso
            </button>
          )
        ) : (
          <a className="button primary" href={event.href}>
            <ExternalLink size={16} />
            Abrir{" "}
            {event.source === "operations"
              ? "OS"
              : event.source === "visits"
                ? "visita"
                : "tarefa"}
          </a>
        )}
        <button className="button" type="button" onClick={onClose}>
          Fechar
        </button>
      </footer>
    </dialog>
  );
}
export default function CalendarWorkspace(p: Props) {
  const [detail, setDetail] = useState<CalendarEvent | null>(null),
    timeline = useRef<HTMLDivElement>(null);
  const today = calendarDay(),
    active =
      Number(!p.scoped && p.source !== "all") +
      Number(p.employee !== "me") +
      Number(p.state !== "all") +
      Number(!!p.search.trim());
  const activeFilters = active + Number(!!p.programmingStatuses?.length);
  const grouped = new Map(
    p.days.map((day) => [day, p.events.filter((event) => event.day === day)]),
  );
  const selected = p.events.filter((event) => event.day === p.day);
  useEffect(() => {
    if (p.view === "week" && timeline.current)
      timeline.current.scrollTop = 7 * 60;
  }, [p.view, p.days[0]]);
  // If a refresh removes an event, do not leave stale editable details open.
  const currentDetail = detail
    ? p.events.find((event) => event.id === detail.id)
    : undefined;
  const monthTitle = dateLabel(p.day, { month: "long", year: "numeric" });
  const title =
    p.view === "week"
      ? `${dateLabel(p.days[0], { day: "numeric", month: "short" })} – ${dateLabel(p.days.at(-1)!, { day: "numeric", month: "short", year: "numeric" })}`
      : p.view === "day"
        ? dateLabel(p.day)
        : monthTitle;
  const openEvent = (event: CalendarEvent) =>
    p.onOpen ? p.onOpen(event) : setDetail(event);
  function chip(event: CalendarEvent, compact = false) {
    const Icon = icons[eventTone(event)];
    return (
      <button
        type="button"
        key={event.id}
        className={
          "cw-event-chip cw-tone-" +
          eventTone(event) +
          (compact ? " cw-compact" : "")
        }
        title={`${timeLabel(event)} · ${calendarEventText(event)}`}
        onClick={() => openEvent(event)}
      >
        <Icon size={13} aria-hidden="true" />
        <span>
          {event.time && !event.appointment?.allDay && (
            <b>{timeLabel(event)} </b>
          )}
          {calendarEventText(event)}
        </span>
      </button>
    );
  }
  function agenda(events: CalendarEvent[], date: string) {
    return (
      <section
        className="cw-agenda"
        aria-label={"Compromissos de " + dateLabel(date)}
      >
        <header>
          <div>
            <h2>
              {dateLabel(date, {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
            </h2>
            <span>
              {events.length}{" "}
              {events.length === 1 ? "compromisso" : "compromissos"}
            </span>
          </div>
          {p.allowCreate !== false && (
            <button
              type="button"
              disabled={!p.canCreate}
              onClick={() => p.onCreate(date)}
              aria-label={"Adicionar à agenda de " + dateLabel(date)}
            >
              <Plus size={16} />
              Adicionar
            </button>
          )}
        </header>
        {!events.length ? (
          <div className="cw-empty">
            <CalendarDays size={28} />
            <strong>
              {p.loading
                ? "Carregando compromissos…"
                : p.failed
                  ? "Não foi possível carregar esta data."
                  : "Nenhum compromisso nesta data"}
            </strong>
            <p>
              {p.failed
                ? "Use Atualizar para tentar novamente."
                : "Selecione outra data ou ajuste os filtros."}
            </p>
          </div>
        ) : (
          events.map((event) => {
            const Icon = icons[eventTone(event)];
            const custom = p.renderEvent?.(event);
            if (custom) return <div key={event.id}>{custom}</div>;
            return (
              <article
                className={"cw-agenda-event cw-tone-" + eventTone(event)}
                key={event.id}
              >
                <div className="cw-event-time">
                  <Clock size={15} />
                  {timeLabel(event)}
                </div>
                <button
                  className="cw-event-summary"
                  type="button"
                  onClick={() => openEvent(event)}
                >
                  <span className="cw-event-category">
                    <Icon size={14} />
                    {event.appointment
                      ? kinds[event.appointment.kind]
                      : calendarSources[event.source]}
                  </span>
                  <strong>{calendarEventText(event)}</strong>
                  {event.employee && (
                    <span className="cw-event-owner">
                      <User size={13} />
                      {event.employee}
                    </span>
                  )}
                </button>
                <span className={"cw-status cw-status-" + event.state}>
                  {statuses[event.status] || states[event.state]}
                </span>
              </article>
            );
          })
        )}
      </section>
    );
  }
  return (
    <section
      className="calendar-workspace"
      aria-label={p.title || "Calendário integrado"}
      aria-busy={p.loading}
    >
      <header className="cw-heading">
        <div>
          <span className="cw-eyebrow">AGENDA DA EQUIPE</span>
          <h1>{p.title || "Calendário Geral"}</h1>
          <p>
            {p.subtitle ||
              "Visualize e gerencie os compromissos, atividades e programações da equipe."}
          </p>
        </div>
        <div className="cw-heading-actions">
          {p.onRefresh && (
            <button
              className="cw-icon-button"
              type="button"
              title="Atualizar calendário"
              aria-label="Atualizar calendário"
              onClick={p.onRefresh}
            >
              <RefreshCw size={18} className={p.loading ? "cw-spinning" : ""} />
            </button>
          )}
          {p.allowCreate !== false && (
            <button
              type="button"
              className="cw-primary"
              disabled={!p.canCreate}
              onClick={() => p.onCreate(p.day)}
            >
              <Plus size={18} />
              Novo compromisso
            </button>
          )}
        </div>
      </header>
      <div className="cw-panel">
        <div className="cw-toolbar">
          <div
            className="cw-views"
            role="group"
            aria-label="Período do calendário"
          >
            {(["month", "week", "day"] as const).map((view) => (
              <button
                type="button"
                key={view}
                aria-pressed={p.view === view}
                onClick={() => p.onView(view)}
              >
                {view === "month" ? "Mês" : view === "week" ? "Semana" : "Dia"}
              </button>
            ))}
          </div>
        </div>
        <div className="cw-period cw-os-period">
          <button
            type="button"
            className="cw-icon-button"
            aria-label="Período anterior"
            onClick={() => p.onMove(-1)}
          >
            <ChevronLeft size={18} />
          </button>
          <strong aria-live="polite">{title}</strong>
          <button
            type="button"
            className="cw-icon-button"
            aria-label="Próximo período"
            onClick={() => p.onMove(1)}
          >
            <ChevronRight size={18} />
          </button>
          <button type="button" onClick={() => p.onDay(today)}>
            Hoje
          </button>
        </div>
        <div className="cw-filter-area">
          {!p.scoped && (
            <nav className="cw-sources" aria-label="Origem dos eventos">
              {[["all", "Todos"], ...Object.entries(calendarSources)].map(
                ([id, label]) => (
                  <button
                    type="button"
                    key={id}
                    aria-pressed={p.source === id}
                    onClick={() => p.onSource(id)}
                  >
                    {id !== "all" && (
                      <span className={"cw-source-dot cw-tone-" + id} />
                    )}
                    {label}
                  </button>
                ),
              )}
            </nav>
          )}
          <div className="cw-filters">
            {p.showEmployees !== false && (
              <label>
                Funcionário
                <select
                  aria-label="Funcionário"
                  value={p.employee}
                  onChange={(e) => p.onEmployee(e.target.value)}
                >
                  <option value="me">Meus eventos</option>
                  <option value="all">Todos os funcionários</option>
                  {p.employees.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Situação
              <select
                aria-label="Situação dos eventos"
                value={p.state}
                onChange={(e) => p.onState(e.target.value)}
              >
                <option value="all">Todas</option>
                <option value="pending">Pendentes</option>
                <option value="completed">Concluídos</option>
                <option value="cancelled">Cancelados</option>
              </select>
            </label>
            {(p.source === "operations" || p.source === "all") && p.onProgrammingStatuses && (
              <div className="cw-programming-filter">
                <span>Status Programação</span>
                <details>
                  <summary>{p.programmingStatuses?.length ? `${p.programmingStatuses.length} selecionado(s)` : "Todos os status"}</summary>
                  <div className="cw-programming-options">
                    {(p.availableProgrammingStatuses || []).sort((a,b) => (operationStatusLabels[a] || a).localeCompare(operationStatusLabels[b] || b, "pt-BR")).map(status => (
                      <label key={status}>
                        <input type="checkbox" checked={p.programmingStatuses?.includes(status) || false} onChange={e => p.onProgrammingStatuses!(e.target.checked ? [...(p.programmingStatuses || []), status] : (p.programmingStatuses || []).filter(item => item !== status))} />
                        {operationStatusLabels[status] || status}
                      </label>
                    ))}
                  </div>
                </details>
              </div>
            )}
            <label className="cw-search">
              Pesquisar
              <span>
                <Search size={17} />
                <input
                  value={p.search}
                  onChange={(e) => p.onSearch(e.target.value)}
                  placeholder="Cliente, OS, tarefa ou descrição"
                />
              </span>
            </label>
          </div>
          {!!activeFilters && (
            <div className="cw-filter-summary">
              <span>
                <SlidersHorizontal size={14} />
                {activeFilters} {activeFilters === 1 ? "filtro ativo" : "filtros ativos"}
              </span>
              <button
                type="button"
                onClick={() => {
                  p.onSource("all");
                  p.onState("all");
                  p.onSearch("");
                  p.onEmployee("me");
                  p.onProgrammingStatuses?.([]);
                }}
              >
                <X size={14} />
                Limpar filtros
              </button>
            </div>
          )}
        </div>
        <div className="cw-feedback" role="status">
          {p.loading
            ? "Atualizando compromissos…"
            : p.events.length
              ? `${p.events.length} compromissos no período`
              : "Nenhum compromisso neste período com os filtros selecionados."}
          {!p.loading && <span>Horário de Brasília</span>}
        </div>
        {p.view === "month" && (
          <>
            <div className="cw-month-grid" aria-label="Visualização mensal">
              {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((d) => (
                <div className="cw-weekday" key={d}>
                  {d}
                </div>
              ))}
              {p.days.map((date) => {
                const events = grouped.get(date) || [];
                return (
                  <div
                    key={date}
                    className={
                      "cw-month-cell" +
                      (date.slice(0, 7) !== p.day.slice(0, 7)
                        ? " cw-outside"
                        : "") +
                      (date === p.day ? " cw-selected" : "")
                    }
                  >
                    <div className="cw-cell-heading">
                      <button
                        type="button"
                        className="cw-day-number"
                        aria-label={`${dateLabel(date)}: ${events.length} compromissos`}
                        aria-pressed={p.day === date}
                        aria-current={date === today ? "date" : undefined}
                        onClick={() => p.onDay(date)}
                      >
                        {Number(date.slice(-2))}
                      </button>
                      {p.allowCreate !== false && (
                        <button
                          className="cw-cell-add"
                          type="button"
                          title="Adicionar compromisso"
                          aria-label={
                            "Adicionar compromisso em " + dateLabel(date)
                          }
                          disabled={!p.canCreate}
                          onClick={() => p.onCreate(date)}
                        >
                          <Plus size={13} />
                        </button>
                      )}
                    </div>
                    <div className="cw-cell-events">
                      {events.slice(0, 3).map((event) => chip(event, true))}
                      {events.length > 3 && (
                        <button
                          type="button"
                          className="cw-more"
                          onClick={() => {
                            p.onDay(date);
                            p.onView("day");
                          }}
                        >
                          +{events.length - 3} compromissos
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      className="cw-mobile-count"
                      aria-label={`Ver ${events.length} compromissos de ${dateLabel(date)}`}
                      onClick={() => {
                        p.onDay(date);
                        p.onView("day");
                      }}
                    >
                      {events.length > 0 ? events.length : ""}
                    </button>
                  </div>
                );
              })}
            </div>
            {agenda(selected, p.day)}
          </>
        )}
        {p.view === "week" && (
          <>
            <div className="cw-week-desktop">
              <div className="cw-week-head">
                <span>Brasília</span>
                {p.days.map((date) => (
                  <button
                    type="button"
                    key={date}
                    aria-current={date === today ? "date" : undefined}
                    onClick={() => {
                      p.onDay(date);
                      p.onView("day");
                    }}
                  >
                    {dateLabel(date, { weekday: "short" })}
                    <b>{Number(date.slice(-2))}</b>
                  </button>
                ))}
              </div>
              <div className="cw-all-day">
                <span>
                  Dia inteiro
                  <br />
                  sem horário
                </span>
                {p.days.map((date) => (
                  <div key={date}>
                    {(grouped.get(date) || [])
                      .filter((e) => !eventInterval(e))
                      .map((e) => chip(e, true))}
                  </div>
                ))}
              </div>
              <div ref={timeline} className="cw-timeline-scroll">
                <div className="cw-timeline">
                  <div className="cw-hours">
                    {Array.from({ length: 24 }, (_, hour) => (
                      <span key={hour} style={{ top: hour * 60 }}>
                        {String(hour).padStart(2, "0")}:00
                      </span>
                    ))}
                  </div>
                  {p.days.map((date) => (
                    <div className="cw-time-column" key={date}>
                      {timedEventLayout(grouped.get(date) || []).map((item) => (
                        <button
                          type="button"
                          key={item.event.id}
                          className={
                            "cw-time-event cw-tone-" + eventTone(item.event)
                          }
                          style={{
                            top: item.start,
                            height: item.end - item.start,
                            width: `calc(${100 / item.columns}% - 4px)`,
                            left: `calc(${(100 * item.column) / item.columns}% + 2px)`,
                          }}
                          title={`${timeLabel(item.event)} · ${calendarEventText(item.event)}`}
                          onClick={() => openEvent(item.event)}
                        >
                          <span>
                            <b className="cw-inline-time">
                              {timeLabel(item.event)}{" "}
                            </b>
                            {calendarEventText(item.event)}
                          </span>
                          <small>{item.event.employee}</small>
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
              <p className="cw-duration-note">
                Os blocos de OS e visitas indicam o horário de início; a duração
                não foi informada.
              </p>
            </div>
            <div className="cw-week-mobile">
              {p.days.map((date) => (
                <div key={date}>{agenda(grouped.get(date) || [], date)}</div>
              ))}
            </div>
          </>
        )}
        {p.view === "day" && agenda(selected, p.day)}
        <footer className="cw-footer">
          <span>
            <CalendarDays size={14} />
            Agenda integrada
          </span>
          {p.updated && (
            <span>
              Atualizado em{" "}
              {new Date(p.updated).toLocaleString("pt-BR", {
                timeZone: "America/Sao_Paulo",
              })}
            </span>
          )}
        </footer>
      </div>
      {currentDetail && (
        <EventDetails
          event={currentDetail}
          onClose={() => setDetail(null)}
          onEdit={p.onEdit}
          renderEvent={p.renderEvent}
        />
      )}
    </section>
  );
}
