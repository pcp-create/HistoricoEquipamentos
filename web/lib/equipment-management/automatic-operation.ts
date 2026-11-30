import { brazilToday, validDate, workingDays, type RentalUsage } from './planning';
export type OperationReading = { date: string; meter: number };
export function automaticOperation(readings: OperationReading[], usage?: RentalUsage, today = brazilToday()) {
  const dates = new Map<string, Set<number>>();
  for (const r of readings) {
    if (!validDate(r.date) || r.date > today || r.meter == null || !Number.isFinite(r.meter) || r.meter < 0) continue;
    const values = dates.get(r.date) || new Set<number>(); values.add(r.meter); dates.set(r.date, values);
  }
  const latest = [...dates.keys()].sort().reverse().slice(0, 2);
  if (latest.length < 2) return null;
  const [to, from] = latest;
  if (dates.get(to)!.size !== 1 || dates.get(from)!.size !== 1 || usage?.incomplete) return null;
  const end = [...dates.get(to)!][0], start = [...dates.get(from)!][0];
  const days = usage ? workingDays(from, to, usage) : (Date.parse(to) - Date.parse(from)) / 86400000;
  const hoursDay = (end - start) / days;
  if (days <= 0 || hoursDay < 0 || hoursDay > 24 || !Number.isFinite(hoursDay)) return null;
  return { hoursDay, daysYear: 365, from, to, start, end, days };
}
export function resolveOperation(settings: any, readings: OperationReading[], usage?: RentalUsage) {
  const automatic = automaticOperation(readings, usage);
  const requested = settings.operationMode;
  const operationMode = requested === 'manual' ? 'manual' : automatic ? 'automatic' : 'manual';
  return { ...settings, operationMode, automaticOperation: automatic,
    ...(operationMode === 'automatic' ? { manualHoursDay: settings.manualHoursDay ?? settings.hoursDay, manualDaysYear: settings.manualDaysYear ?? settings.daysYear, hoursDay: automatic!.hoursDay, daysYear: 365 } : requested === 'automatic' ? { hoursDay: settings.manualHoursDay ?? null, daysYear: settings.manualDaysYear ?? null } : {}) };
}
