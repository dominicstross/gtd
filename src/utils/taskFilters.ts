import type {
  ActiveFilter,
  PriorityCode,
  SidebarFilterId,
  SortDirection,
  TaskItem,
  TaskSortField,
  WorkspaceSettings,
} from '../types/task.ts';

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTomorrowISO(): string {
  const now = new Date();
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const y = t.getFullYear();
  const m = String(t.getMonth() + 1).padStart(2, '0');
  const d = String(t.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysISO(iso: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return '';
  const dt = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isDone(task: TaskItem): boolean {
  return task.status.trim().toLowerCase() === 'done';
}

export function isInbox(task: TaskItem): boolean {
  return (
    !isDone(task) &&
    !task.doDate &&
    !task.dueDate &&
    task.somedayMaybe !== 'yes'
  );
}

export function isOverdue(task: TaskItem, today = getTodayISO()): boolean {
  return !isDone(task) && Boolean(task.dueDate) && task.dueDate < today;
}

export function isDueToday(task: TaskItem, today = getTodayISO()): boolean {
  return !isDone(task) && task.dueDate === today;
}

export function isToDoToday(task: TaskItem, today = getTodayISO()): boolean {
  return !isDone(task) && task.doDate === today;
}

export function isDueTomorrow(task: TaskItem, tomorrow = getTomorrowISO()): boolean {
  return !isDone(task) && task.dueDate === tomorrow;
}

export function isTATask(task: TaskItem): boolean {
  if (isDone(task)) return false;
  const assignee = task.assignedTo.trim();
  return /^ta$/i.test(assignee) || /\bta\b/i.test(assignee);
}

export function isWaitingOn(task: TaskItem): boolean {
  return (
    !isDone(task) &&
    (task.waitingOn.trim().length > 0 || task.status.trim().toLowerCase() === 'waiting')
  );
}

export function matchesSidebarFilter(
  task: TaskItem,
  filter: ActiveFilter,
  today = getTodayISO(),
  tomorrow = getTomorrowISO()
): boolean {
  switch (filter.id) {
    case 'all':
      return true;
    case 'inbox':
      return isInbox(task);
    case 'overdue':
      return isOverdue(task, today);
    case 'due-today':
      return isDueToday(task, today);
    case 'todo-today':
      return isToDoToday(task, today);
    case 'due-tomorrow':
      return isDueTomorrow(task, tomorrow);
    case 'priority':
      if (!filter.priorityValue || filter.priorityValue === 'all') {
        return !isDone(task) && (task.priority === '1' || task.priority === '2' || task.priority === '3');
      }
      return !isDone(task) && task.priority === filter.priorityValue;
    case 'projects':
      if (!filter.projectValue) {
        return task.project.trim().length > 0;
      }
      return task.project.trim().toLowerCase() === filter.projectValue.trim().toLowerCase();
    case 'area':
      if (!filter.areaValue) return task.area.trim().length > 0;
      return task.area.trim().toLowerCase() === filter.areaValue.trim().toLowerCase();
    case 'ta-tasks':
      return isTATask(task);
    case 'someday-maybe':
      return !isDone(task) && task.somedayMaybe === 'yes';
    case 'advising':
      return task.area.trim().toLowerCase() === 'advising';
    case 'chair':
      return task.area.trim().toLowerCase() === 'chair';
    case 'waiting-on':
      return isWaitingOn(task);
    case 'completed':
      return isDone(task);
    default:
      return true;
  }
}

export function filterTasks(tasks: TaskItem[], filter: ActiveFilter): TaskItem[] {
  const today = getTodayISO();
  const tomorrow = getTomorrowISO();
  const q = filter.search.trim().toLowerCase();
  const tagQ = filter.tagFilter.trim().toLowerCase();
  const start = filter.dateStart || '';
  const end = filter.dateEnd || '';
  const hasDateRange = Boolean(start || end);
  const byDo = filter.dateFilterByDo !== false;
  const byDue = filter.dateFilterByDue !== false;

  return tasks.filter((task) => {
    if (!matchesSidebarFilter(task, filter, today, tomorrow)) return false;

    if (hasDateRange) {
      const candidateDates: string[] = [];
      if (byDo && task.doDate) candidateDates.push(task.doDate);
      if (byDue && task.dueDate) candidateDates.push(task.dueDate);
      if (candidateDates.length === 0) return false;
      const matchesRange = candidateDates.some((d) => {
        if (start && d < start) return false;
        if (end && d > end) return false;
        return true;
      });
      if (!matchesRange) return false;
    }

    if (tagQ && !task.tags.some((t) => t.toLowerCase() === tagQ)) {
      return false;
    }

    if (q) {
      const haystack = [
        task.id,
        task.task,
        task.notes,
        task.area,
        task.project,
        task.assignedTo,
        task.assignedEmail,
        task.waitingOn,
        task.context,
        task.status,
        task.tags.join(' '),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

export function computeAreaCounts(tasks: TaskItem[], areas: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const area of areas) {
    const lower = area.trim().toLowerCase();
    counts[area] = tasks.filter((t) => !isDone(t) && t.area.trim().toLowerCase() === lower).length;
  }
  return counts;
}

export function computeFilterCounts(tasks: TaskItem[]): Record<SidebarFilterId, number> {
  const today = getTodayISO();
  const tomorrow = getTomorrowISO();
  return {
    all: tasks.length,
    inbox: tasks.filter(isInbox).length,
    overdue: tasks.filter((t) => isOverdue(t, today)).length,
    'due-today': tasks.filter((t) => isDueToday(t, today)).length,
    'todo-today': tasks.filter((t) => isToDoToday(t, today)).length,
    'due-tomorrow': tasks.filter((t) => isDueTomorrow(t, tomorrow)).length,
    priority: tasks.filter((t) => !isDone(t) && Boolean(t.priority)).length,
    projects: tasks.filter((t) => t.project.trim().length > 0).length,
    area: tasks.filter((t) => !isDone(t) && t.area.trim().length > 0).length,
    'ta-tasks': tasks.filter(isTATask).length,
    'someday-maybe': tasks.filter((t) => !isDone(t) && t.somedayMaybe === 'yes').length,
    advising: tasks.filter((t) => t.area.trim().toLowerCase() === 'advising').length,
    chair: tasks.filter((t) => t.area.trim().toLowerCase() === 'chair').length,
    'waiting-on': tasks.filter(isWaitingOn).length,
    completed: tasks.filter(isDone).length,
  };
}

function compareField(a: TaskItem, b: TaskItem, field: Exclude<TaskSortField, 'default'>, mult = 1): number {
  if (field === 'done') {
    const doneA = isDone(a) ? 1 : 0;
    const doneB = isDone(b) ? 1 : 0;
    return (doneA - doneB) * mult;
  }

  const valA = a[field] ?? '';
  const valB = b[field] ?? '';

  if (field === 'priority') {
    const numA = valA === '' ? 99 : Number(valA);
    const numB = valB === '' ? 99 : Number(valB);
    return (numA - numB) * mult;
  }

  if (field === 'doDate' || field === 'dueDate' || field === 'createdDate' || field === 'doneDate') {
    if (!valA && !valB) return 0;
    if (!valA) return 1; // Always push blanks to bottom
    if (!valB) return -1;
    return String(valA).localeCompare(String(valB)) * mult;
  }

  if (field === 'recurrence') {
    const aNone = valA === 'none' || !valA;
    const bNone = valB === 'none' || !valB;
    if (aNone && bNone) return 0;
    if (aNone) return 1;
    if (bNone) return -1;
    return String(valA).localeCompare(String(valB)) * mult;
  }

  const strA = String(valA).trim();
  const strB = String(valB).trim();
  if (!strA && !strB) return 0;
  if (!strA) return 1; // Push blanks to bottom for text fields like Area / Project
  if (!strB) return -1;
  return strA.localeCompare(strB, undefined, { sensitivity: 'base' }) * mult;
}

const DEFAULT_SORT_ORDER: Array<Exclude<TaskSortField, 'default'>> = [
  'dueDate',
  'doDate',
  'area',
  'priority',
  'project',
];

function compareDefaultOrder(a: TaskItem, b: TaskItem): number {
  for (const key of DEFAULT_SORT_ORDER) {
    const diff = compareField(a, b, key, 1);
    if (diff !== 0) return diff;
  }
  return a.task.localeCompare(b.task, undefined, { sensitivity: 'base' });
}

export function sortTasks(
  tasks: TaskItem[],
  field: TaskSortField,
  direction: SortDirection
): TaskItem[] {
  const mult = direction === 'asc' ? 1 : -1;
  return [...tasks].sort((a, b) => {
    const doneA = isDone(a) ? 1 : 0;
    const doneB = isDone(b) ? 1 : 0;

    if (field === 'done') {
      const diff = (doneA - doneB) * mult;
      return diff !== 0 ? diff : compareDefaultOrder(a, b);
    }

    // Always sort completed tasks to the bottom of lists
    if (doneA !== doneB) {
      return doneA - doneB;
    }

    if (field === 'default') {
      return compareDefaultOrder(a, b);
    }

    const primary = compareField(a, b, field, mult);
    if (primary !== 0) return primary;
    return compareDefaultOrder(a, b);
  });
}

export function formatShortDate(iso: string): string {
  if (!iso) return '—';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(date.getTime())) return iso;
  const today = getTodayISO();
  const tomorrow = getTomorrowISO();
  if (iso === today) return 'Today';
  if (iso === tomorrow) return 'Tomorrow';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function getPriorityMeta(
  code: PriorityCode,
  settings: WorkspaceSettings
): { label: string; colorClass: string; textClass: string } {
  if (!code) {
    return {
      label: 'None',
      colorClass: 'text-slate-400 dark:text-slate-500',
      textClass: 'text-slate-400 dark:text-slate-500',
    };
  }
  const found = settings.priorityLabels.find((p) => p.code === code);
  const label = found?.label ?? `P${code}`;
  const color = found?.color ?? (code === '1' ? 'crimson' : code === '2' ? 'amber' : 'teal');
  switch (color) {
    case 'crimson':
      return {
        label,
        colorClass: 'text-rose-600 dark:text-rose-400',
        textClass: 'text-rose-700 dark:text-rose-400',
      };
    case 'amber':
      return {
        label,
        colorClass: 'text-amber-600 dark:text-amber-400',
        textClass: 'text-amber-700 dark:text-amber-400',
      };
    case 'teal':
      return {
        label,
        colorClass: 'text-teal-700 dark:text-teal-400',
        textClass: 'text-teal-700 dark:text-teal-400',
      };
    default:
      return {
        label,
        colorClass: 'text-slate-600 dark:text-slate-300',
        textClass: 'text-slate-600 dark:text-slate-300',
      };
  }
}

export function getSafeHref(raw: string): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.toString();
    return null;
  } catch {
    return null;
  }
}

export const FILTER_LABELS: Record<SidebarFilterId, string> = {
  all: 'All Tasks',
  inbox: 'Inbox',
  overdue: 'Overdue',
  'due-today': 'Due Today',
  'todo-today': 'To Do Today',
  'due-tomorrow': 'Due Tomorrow',
  priority: 'Priority',
  projects: 'Projects',
  area: 'Area',
  'ta-tasks': 'TA Tasks',
  'someday-maybe': 'Someday/Maybe',
  advising: 'Advising',
  chair: 'Chair',
  'waiting-on': 'Waiting On',
  completed: 'Completed',
};

export function getTagTextColor(name: string, settings: WorkspaceSettings): string {
  const cfg = settings.tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
  switch (cfg?.color) {
    case 'teal':
      return 'text-teal-700 dark:text-teal-400';
    case 'blue':
      return 'text-sky-700 dark:text-sky-400';
    case 'amber':
      return 'text-amber-700 dark:text-amber-400';
    case 'crimson':
      return 'text-rose-700 dark:text-rose-400';
    case 'violet':
      return 'text-indigo-700 dark:text-indigo-400';
    default:
      return 'text-slate-600 dark:text-slate-400';
  }
}
