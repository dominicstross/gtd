import type { RecurrenceFrequency, TaskItem } from '../types/task.ts';

const DAY_NAMES_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function parseISO(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const date = new Date(y, m - 1, d);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function formatISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function diffCalendarDays(fromISO: string, toISO: string): number {
  const a = parseISO(fromISO);
  const b = parseISO(toISO);
  if (!a || !b) return 0;
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86400000);
}

function shiftISO(iso: string, days: number): string {
  const d = parseISO(iso);
  if (!d) return '';
  d.setDate(d.getDate() + days);
  return formatISO(d);
}

function addMonthsClamped(base: Date, months: number): Date {
  const targetYear = base.getFullYear();
  const targetMonth = base.getMonth() + months;
  const origDay = base.getDate();
  const firstOfTarget = new Date(targetYear, targetMonth, 1);
  const daysInTarget = new Date(firstOfTarget.getFullYear(), firstOfTarget.getMonth() + 1, 0).getDate();
  return new Date(firstOfTarget.getFullYear(), firstOfTarget.getMonth(), Math.min(origDay, daysInTarget));
}

export function normalizeRecurrenceDays(days: unknown): number[] {
  const rawList: Array<string | number> = [];
  if (Array.isArray(days)) {
    for (const item of days) {
      if (typeof item === 'number' || typeof item === 'string') rawList.push(item);
    }
  } else if (typeof days === 'string' && days.trim()) {
    for (const part of days.split(/[,\s;/]+/)) {
      if (part.trim()) rawList.push(part.trim());
    }
  }

  const out = new Set<number>();
  for (const item of rawList) {
    if (typeof item === 'number') {
      if (Number.isInteger(item) && item >= 0 && item <= 6) out.add(item);
      continue;
    }
    const lower = item.toLowerCase();
    if (/^[0-6]$/.test(lower)) {
      out.add(Number(lower));
      continue;
    }
    if (lower.startsWith('sun')) out.add(0);
    else if (lower.startsWith('mon')) out.add(1);
    else if (lower.startsWith('tue')) out.add(2);
    else if (lower.startsWith('wed')) out.add(3);
    else if (lower.startsWith('thu')) out.add(4);
    else if (lower.startsWith('fri')) out.add(5);
    else if (lower.startsWith('sat')) out.add(6);
  }
  return Array.from(out).sort((a, b) => a - b);
}

export function serializeRecurrenceDays(days: number[]): string {
  const normalized = normalizeRecurrenceDays(days);
  return normalized.map((d) => DAY_NAMES_SHORT[d]).join(', ');
}

function advanceByWeekdaysOfWeek(base: Date, daysOfWeek: number[], weekInterval: number): string {
  const sorted = normalizeRecurrenceDays(daysOfWeek);
  if (sorted.length === 0) {
    const fallback = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 7 * weekInterval);
    return formatISO(fallback);
  }

  const currentDay = base.getDay();
  // First look for a selected day later in the same Sun–Sat week
  const laterInSameWeek = sorted.find((d) => d > currentDay);
  if (laterInSameWeek !== undefined) {
    const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + (laterInSameWeek - currentDay));
    return formatISO(next);
  }

  // Otherwise jump to the first selected day of the week weekInterval weeks later
  const startOfCurrentWeek = new Date(base.getFullYear(), base.getMonth(), base.getDate() - currentDay);
  const target = new Date(
    startOfCurrentWeek.getFullYear(),
    startOfCurrentWeek.getMonth(),
    startOfCurrentWeek.getDate() + weekInterval * 7 + sorted[0]
  );
  return formatISO(target);
}

export function advanceDateByRecurrence(
  baseISO: string,
  frequency: RecurrenceFrequency,
  rawInterval = 1,
  daysOfWeek: number[] = []
): string {
  const base = parseISO(baseISO);
  if (!base || frequency === 'none') return '';
  const interval = Math.max(1, Math.min(365, Math.round(Number(rawInterval) || 1)));
  const selectedDays = normalizeRecurrenceDays(daysOfWeek);

  switch (frequency) {
    case 'daily': {
      const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + interval);
      return formatISO(next);
    }
    case 'weekdays': {
      const next = new Date(base.getFullYear(), base.getMonth(), base.getDate());
      let added = 0;
      while (added < interval) {
        next.setDate(next.getDate() + 1);
        const day = next.getDay();
        if (day !== 0 && day !== 6) added += 1;
      }
      return formatISO(next);
    }
    case 'weekly': {
      if (selectedDays.length > 0) {
        return advanceByWeekdaysOfWeek(base, selectedDays, interval);
      }
      const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 7 * interval);
      return formatISO(next);
    }
    case 'biweekly': {
      if (selectedDays.length > 0) {
        return advanceByWeekdaysOfWeek(base, selectedDays, 2);
      }
      const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 14 * interval);
      return formatISO(next);
    }
    case 'monthly':
      return formatISO(addMonthsClamped(base, interval));
    case 'yearly':
      return formatISO(addMonthsClamped(base, 12 * interval));
    default:
      return '';
  }
}

export function computeNextOccurrenceDates(
  task: Pick<
    TaskItem,
    'doDate' | 'dueDate' | 'recurrence' | 'recurrenceInterval' | 'recurrenceEndDate' | 'recurrenceDays'
  >,
  todayISO: string
): { doDate: string; dueDate: string } | null {
  if (task.recurrence === 'none') return null;

  const selectedDays = normalizeRecurrenceDays(task.recurrenceDays);
  const useDaysOfWeek =
    (task.recurrence === 'weekly' || task.recurrence === 'biweekly') && selectedDays.length > 0;

  let nextDoDate = '';
  let nextDueDate = '';

  if (useDaysOfWeek && task.dueDate && task.doDate) {
    // Advance dueDate to the next chosen weekday and shift doDate by the same offset
    // so lead time (e.g. prep Friday for Monday due) is preserved.
    nextDueDate = advanceDateByRecurrence(task.dueDate, task.recurrence, task.recurrenceInterval, selectedDays);
    const delta = diffCalendarDays(task.dueDate, nextDueDate);
    nextDoDate = shiftISO(task.doDate, delta);
  } else {
    if (task.doDate) {
      nextDoDate = advanceDateByRecurrence(task.doDate, task.recurrence, task.recurrenceInterval, selectedDays);
    }
    if (task.dueDate) {
      nextDueDate = advanceDateByRecurrence(task.dueDate, task.recurrence, task.recurrenceInterval, selectedDays);
    }
  }

  // If neither date was set, anchor the next occurrence to today so it resurfaces on schedule
  if (!nextDoDate && !nextDueDate) {
    nextDoDate = advanceDateByRecurrence(todayISO, task.recurrence, task.recurrenceInterval, selectedDays);
  }

  const checkDate = nextDueDate || nextDoDate;
  if (task.recurrenceEndDate && checkDate && checkDate > task.recurrenceEndDate) {
    return null;
  }

  return { doDate: nextDoDate, dueDate: nextDueDate };
}

export function formatRecurrenceDaysLabel(days: number[]): string {
  const sorted = normalizeRecurrenceDays(days);
  if (sorted.length === 0) return '';
  if (sorted.length === 5 && sorted.join(',') === '1,2,3,4,5') return 'Mon–Fri';
  if (sorted.length === 2 && sorted.join(',') === '0,6') return 'Sat–Sun';
  if (sorted.length === 7) return 'Every day';
  return sorted.map((d) => DAY_NAMES_SHORT[d]).join(', ');
}

export function formatRecurrenceLabel(
  frequency: RecurrenceFrequency,
  interval = 1,
  daysOfWeek: number[] = []
): string {
  const n = Math.max(1, Math.round(Number(interval) || 1));
  const dayLabel = formatRecurrenceDaysLabel(daysOfWeek);

  switch (frequency) {
    case 'daily':
      return n === 1 ? 'Daily' : `Every ${n}d`;
    case 'weekdays':
      return n === 1 ? 'Weekdays' : `Every ${n} wkdays`;
    case 'weekly':
      if (dayLabel) {
        return n === 1 ? dayLabel : `Every ${n}w · ${dayLabel}`;
      }
      return n === 1 ? 'Weekly' : `Every ${n}w`;
    case 'biweekly':
      return dayLabel ? `Biweekly · ${dayLabel}` : 'Biweekly';
    case 'monthly':
      return n === 1 ? 'Monthly' : `Every ${n}mo`;
    case 'yearly':
      return n === 1 ? 'Yearly' : `Every ${n}y`;
    default:
      return '';
  }
}

export function isRecurring(task: Pick<TaskItem, 'recurrence'>): boolean {
  return task.recurrence !== 'none';
}
