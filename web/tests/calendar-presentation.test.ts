import { test } from "node:test";
import assert from "node:assert/strict";
import {
  monthGridRange,
  eventInterval,
  timedEventLayout,
} from "../lib/calendar/presentation";
import type { CalendarEvent } from "../lib/calendar/model";
const event = (id: string, time: string): CalendarEvent => ({
  id,
  source: "visits",
  sourceId: id,
  day: "2026-11-18",
  time,
  title: id,
  customer: "",
  description: "",
  status: "scheduled",
  state: "pending",
  href: "/visitas",
});
test("month grid covers complete weeks, including leap days and adjacent months", () => {
  assert.deepEqual(monthGridRange("2026-11-18"), {
    start: "2026-11-01",
    end: "2026-12-05",
  });
  assert.deepEqual(monthGridRange("2024-02-29"), {
    start: "2024-01-28",
    end: "2024-03-02",
  });
  assert.deepEqual(monthGridRange("2026-12-02"), {
    start: "2026-11-29",
    end: "2027-01-02",
  });
});
test("weekly positions use local clock times, clip multi-day appointments and separate unknown durations", () => {
  assert.deepEqual(eventInterval(event("a", "09:30")), {
    start: 570,
    end: 600,
    knownEnd: false,
  });
  assert.equal(eventInterval(event("task", "")), null);
  const a = {
    ...event("a", "23:00"),
    appointment: {
      owner: "one",
      kind: "personal",
      start: "2026-11-17T23:00",
      end: "2026-11-18T02:00",
      allDay: false,
      visibility: "team",
      version: 1,
      editable: true,
    },
  };
  assert.deepEqual(eventInterval(a), { start: 0, end: 120, knownEnd: true });
  assert.equal(
    eventInterval({ ...a, appointment: { ...a.appointment, allDay: true } }),
    null,
  );
});
test("overlap groups reuse lanes without hiding simultaneous events", () => {
  const items = timedEventLayout([
    event("c", "09:20"),
    event("a", "09:00"),
    event("b", "09:00"),
    event("d", "10:00"),
  ]);
  assert.deepEqual(
    items.map((i) => [i.event.id, i.column, i.columns]),
    [
      ["a", 0, 3],
      ["b", 1, 3],
      ["c", 2, 3],
      ["d", 0, 1],
    ],
  );
  const adjacent = timedEventLayout([event("a", "09:00"), event("b", "09:30")]);
  assert.ok(adjacent.every((i) => i.columns === 1));
});

test("calendar labels identify the customer in the requested source-specific order", async () => {
  const { calendarEventText } = await import("../lib/calendar/presentation");
  const base = {
    id: "task:42",
    sourceId: "42",
    day: "2026-12-02",
    time: "09:00",
    customer: "Cliente Alfa",
    description: "Detalhes",
    status: "pending",
    state: "pending" as const,
    href: "/tarefas",
  };
  assert.equal(
    calendarEventText({
      ...base,
      source: "tasks",
      title: "TAR-42 · Retornar orçamento",
    }),
    "TAR-42 · Cliente Alfa · Retornar orçamento",
  );
  assert.equal(
    calendarEventText({
      ...base,
      source: "operations",
      title: "OS 15000 · Operação 01",
      status: "executing",
    }),
    "OS 15000/01 · Cliente Alfa - Em execução",
  );
  assert.equal(
    calendarEventText({ ...base, source: "visits", title: "Prospecção" }),
    "Cliente Alfa · Prospecção",
  );
});
