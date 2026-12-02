"use client";
import { useEffect, useState, type ReactNode } from "react";
import { brazilDay, type SalesVisit } from "@/lib/visits/model";
import {
  calendarDay,
  calendarRange,
  filterCalendarEvents,
  shiftDay,
  type CalendarEvent,
} from "@/lib/calendar/model";
import { monthGridRange } from "@/lib/calendar/presentation";
import CalendarWorkspace from "./calendar-workspace";
export default function VisitsCalendar({
  visits,
  renderVisit,
  initialDay,
  onDayChange,
  customerName = (v) => v.customer_key,
  sellerName = (v) => v.seller || "",
}: {
  visits: SalesVisit[];
  renderVisit: (visit: SalesVisit) => ReactNode;
  initialDay?: string;
  onDayChange?: (day: string) => void;
  customerName?: (visit: SalesVisit) => string;
  sellerName?: (visit: SalesVisit) => string;
}) {
  const [view, setView] = useState<"month" | "week" | "day">("month"),
    [day, setDay] = useState(() =>
      initialDay
        ? /^\d{4}-\d{2}-\d{2}$/.test(initialDay)
          ? initialDay
          : brazilDay(initialDay)
        : calendarDay(),
    ),
    [state, setState] = useState("all"),
    [search, setSearch] = useState("");
  useEffect(() => {
    if (initialDay)
      setDay(
        /^\d{4}-\d{2}-\d{2}$/.test(initialDay)
          ? initialDay
          : brazilDay(initialDay),
      );
  }, [initialDay]);
  useEffect(() => onDayChange?.(day), [day, onDayChange]);
  const range =
    view === "month" ? monthGridRange(day) : calendarRange(day, view);
  const days = Array.from(
    {
      length:
        Math.round(
          (Date.parse(range.end) - Date.parse(range.start)) / 86400000,
        ) + 1,
    },
    (_, i) => shiftDay(range.start, i),
  );
  const events: CalendarEvent[] = visits.map((v) => ({
    id: "visit:" + v.id,
    source: "visits",
    sourceId: v.id,
    day: brazilDay(v.scheduled_at),
    time: new Date(v.scheduled_at).toLocaleTimeString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      hour: "2-digit",
      minute: "2-digit",
    }),
    title: v.purpose_name || "Visita comercial",
    customer: customerName(v),
    description: v.description,
    status: v.status,
    state:
      v.status === "completed"
        ? "completed"
        : v.status === "cancelled"
          ? "cancelled"
          : "pending",
    href: "/visitas?visit=" + v.id,
    employee: sellerName(v),
  }));
  const visible = filterCalendarEvents(
    events.filter((e) => e.day >= range.start && e.day <= range.end),
    "visits",
    state,
    search,
  );
  function move(delta: number) {
    if (view === "month") {
      const d = new Date(day.slice(0, 7) + "-01T12:00:00Z");
      d.setUTCMonth(d.getUTCMonth() + delta);
      setDay(d.toISOString().slice(0, 10));
    } else setDay(shiftDay(day, delta * (view === "week" ? 7 : 1)));
  }
  return (
    <CalendarWorkspace
      title="Calendário de visitas"
      subtitle="Acompanhe a programação comercial e os detalhes de cada visita."
      scoped
      allowCreate={false}
      showEmployees={false}
      day={day}
      view={view}
      source="visits"
      state={state}
      search={search}
      employee="me"
      employees={[]}
      events={visible}
      days={days}
      loading={false}
      updated=""
      canCreate={false}
      failed={false}
      onDay={setDay}
      onView={setView}
      onSource={() => {}}
      onState={setState}
      onSearch={setSearch}
      onEmployee={() => {}}
      onMove={move}
      onCreate={() => {}}
      onEdit={() => {}}
      renderEvent={(event) => {
        const visit = visits.find((v) => v.id === event.sourceId);
        return visit ? renderVisit(visit) : null;
      }}
    />
  );
}
