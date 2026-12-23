import { calendarRange, shiftDay, type CalendarEvent } from "./model";
export function monthGridRange(day: string) {
  const month = calendarRange(day, "month");
  return {
    start: shiftDay(
      month.start,
      -new Date(month.start + "T12:00:00Z").getUTCDay(),
    ),
    end: shiftDay(
      month.end,
      6 - new Date(month.end + "T12:00:00Z").getUTCDay(),
    ),
  };
}
export function eventTone(event: CalendarEvent) {
  return event.appointment &&
    ["leave", "vacation"].includes(event.appointment.kind)
    ? "absence"
    : event.source;
}
const minutes = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
export function eventInterval(event: CalendarEvent) {
  if (event.appointment?.allDay || !event.time) return null;
  const a = event.appointment;
  const start =
    a && a.start.slice(0, 10) < event.day
      ? 0
      : minutes(a ? a.start.slice(11, 16) : event.time);
  const end = a
    ? a.end.slice(0, 10) > event.day
      ? 1440
      : minutes(a.end.slice(11, 16))
    : start + 30;
  return {
    start,
    end: Math.min(1440, Math.max(start + 30, end)),
    knownEnd: !!a,
  };
}
/** Allocate concurrent blocks side by side, independently for each overlap group. */
export function timedEventLayout(events: CalendarEvent[]) {
  const slots = events
    .flatMap((event) => {
      const interval = eventInterval(event);
      return interval ? [{ event, ...interval, column: 0, columns: 1 }] : [];
    })
    .sort(
      (a, b) =>
        a.start - b.start ||
        b.end - a.end ||
        a.event.id.localeCompare(b.event.id),
    );
  let group: typeof slots = [],
    ends: number[] = [],
    groupEnd = -1;
  const finish = () => {
    for (const item of group) item.columns = ends.length;
    group = [];
    ends = [];
  };
  for (const item of slots) {
    if (item.start >= groupEnd) finish();
    let column = ends.findIndex((end) => end <= item.start);
    if (column < 0) column = ends.length;
    item.column = column;
    ends[column] = item.end;
    group.push(item);
    groupEnd = Math.max(...ends);
  }
  finish();
  return slots;
}

/** Compact labels keep the source identifier and customer visible in every view. */
export function calendarEventText(event: CalendarEvent) {
  if (event.source === "operations") {
    const title = event.title.replace(/^(OS\s+\S+)\s*·\s*Operação\s+(\d+)/i, "$1/$2");
    const status = operationStatusLabels[event.status] || event.status;
    return [title, [event.customer, status].filter(Boolean).join(" - ")]
      .filter(Boolean)
      .join(" · ");
  }
  if (event.source === "visits")
    return [event.customer, event.title].filter(Boolean).join(" · ");
  if (event.source === "tasks") {
    const description = event.title.replace(/^TAR-\d+\s*[·–-]?\s*/, "");
    return [`TAR-${event.sourceId}`, event.customer, description]
      .filter(Boolean)
      .join(" · ");
  }
  return event.title;
}
export const operationStatusLabels: Record<string, string> = {
  planning: "Em planejamento",
  pending: "Pendente",
  scheduled: "Programada",
  awaiting_execution: "Aguardando execução",
  executing: "Em execução",
  awaiting_review: "Aguardando revisão",
  reviewed: "Revisada",
  completed: "Concluída",
  cancelled: "Cancelada",
};
