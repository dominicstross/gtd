import {
  AlertCircle,
  Calendar as CalendarIcon,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  MapPin,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { GoogleCalendarControls } from './GoogleCalendarControls.tsx';
import {
  CalendarAuthError,
  fetchCalendarEventsForRange,
  fetchCalendarList,
  initCalendarAuth,
  signInForCalendar,
  signOutCalendar,
  type GoogleCalendarEvent,
  type GoogleCalendarInfo,
} from '../services/googleCalendar.ts';
import {
  TIMEBLOCK_CATEGORIES,
  type TaskItem,
  type TimeBlockCategory,
  type TimeBlockItem,
  type WorkspaceSettings,
} from '../types/task.ts';
import {
  getPriorityMeta,
  getTodayISO,
  isDone,
  isDueToday,
  isInbox,
  isOverdue,
  isTATask,
  isToDoToday,
} from '../utils/taskFilters.ts';

interface TimeBlocksViewProps {
  timeBlocks: TimeBlockItem[];
  tasks: TaskItem[];
  settings: WorkspaceSettings;
  onCreateBlock: (payload: Partial<TimeBlockItem>, syncTaskDoDate?: boolean) => Promise<void>;
  onUpdateBlock: (id: string, patch: Partial<TimeBlockItem>, syncTaskDoDate?: boolean) => Promise<void>;
  onDeleteBlock: (id: string) => Promise<void>;
  onToggleTaskDone: (task: TaskItem) => Promise<void>;
}

// 7:00 AM (420 min) to 8:00 PM (1200 min) in 15-min increments = 52 slots
const START_HOUR = 7;
const END_HOUR = 20;
const SLOT_MINUTES = 15;
const TOTAL_SLOTS = ((END_HOUR - START_HOUR) * 60) / SLOT_MINUTES; // 52
const SLOT_HEIGHT = 20; // px per 15-minute increment (80px/hr)
const GRID_HEIGHT = TOTAL_SLOTS * SLOT_HEIGHT; // 1040px

const SLOTS = Array.from({ length: TOTAL_SLOTS }, (_, i) => {
  const totalMin = START_HOUR * 60 + i * SLOT_MINUTES;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return {
    index: i,
    time: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
    isHour: m === 0,
    isHalfHour: m === 30,
  };
});

function formatTime12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12} ${period}` : `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

function addMinutesToTime(startTime: string, minutes: number): string {
  const [h, m] = startTime.split(':').map(Number);
  const total = Math.min(END_HOUR * 60, h * 60 + m + minutes);
  const eh = Math.floor(total / 60);
  const em = total % 60;
  return `${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}`;
}

function timeToOffsetPx(startTime: string): number {
  const [h, m] = startTime.split(':').map(Number);
  const minutesFromStart = Math.max(0, h * 60 + m - START_HOUR * 60);
  return (minutesFromStart / SLOT_MINUTES) * SLOT_HEIGHT;
}

function getMondayISO(refISO?: string): string {
  const base = refISO ? parseLocalDate(refISO) : new Date();
  const day = base.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  base.setDate(base.getDate() + diff);
  return toLocalISO(base);
}

function parseLocalDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function toLocalISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysISO(iso: string, days: number): string {
  const d = parseLocalDate(iso);
  d.setDate(d.getDate() + days);
  return toLocalISO(d);
}

function buildDayRange(startISO: string, endISO: string): string[] {
  const out: string[] = [];
  let current = startISO;
  let guard = 0;
  while (current <= endISO && guard < 14) {
    out.push(current);
    current = addDaysISO(current, 1);
    guard += 1;
  }
  return out.length > 0 ? out : [startISO];
}

function getCategoryClasses(category: TimeBlockCategory, completed: boolean): string {
  if (completed) {
    return 'bg-slate-100 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500';
  }
  switch (category) {
    case 'Focus':
      return 'bg-teal-50 dark:bg-teal-950/70 border-teal-300 dark:border-teal-800 text-teal-950 dark:text-teal-100';
    case 'Meeting':
      return 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800 text-indigo-950 dark:text-indigo-100';
    case 'Advising':
      return 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-100';
    case 'Teaching':
      return 'bg-sky-50 dark:bg-sky-950/60 border-sky-200 dark:border-sky-800 text-sky-950 dark:text-sky-100';
    case 'Admin':
      return 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100';
    case 'Task':
    default:
      return 'bg-white dark:bg-slate-800/90 border-teal-500/60 dark:border-teal-600/60 text-slate-900 dark:text-slate-100 shadow-xs';
  }
}

type TrayFilter = 'all-open' | 'unscheduled' | 'inbox' | 'overdue' | 'due-today' | 'todo-today' | 'ta-tasks' | 'chair' | 'advising';

export function TimeBlocksView({
  timeBlocks,
  tasks,
  settings,
  onCreateBlock,
  onUpdateBlock,
  onDeleteBlock,
  onToggleTaskDone,
}: TimeBlocksViewProps) {
  const today = useMemo(() => getTodayISO(), []);
  const [rangeMode, setRangeMode] = useState<'today' | 'week' | 'custom'>('week');
  const [focusedDate, setFocusedDate] = useState<string>(() => getTodayISO());
  const [weekStart, setWeekStart] = useState<string>(() => getMondayISO());
  const [customStart, setCustomStart] = useState<string>(() => getMondayISO());
  const [customEnd, setCustomEnd] = useState<string>(() => addDaysISO(getMondayISO(), 6));

  const [trayOpen, setTrayOpen] = useState(true);
  const [trayFilter, setTrayFilter] = useState<TrayFilter>('all-open');
  const [traySearch, setTraySearch] = useState('');
  const [syncDoDate, setSyncDoDate] = useState(true);

  const [dropTarget, setDropTarget] = useState<{ date: string; time: string } | null>(null);
  const [resizing, setResizing] = useState<{
    id: string;
    startY: number;
    origDuration: number;
    previewDuration: number;
    maxMinutes: number;
  } | null>(null);

  const [modalState, setModalState] = useState<{
    open: boolean;
    editing: TimeBlockItem | null;
    date: string;
    startTime: string;
  }>({ open: false, editing: null, date: today, startTime: '09:00' });

  // Google Calendar (read-only overlay, token strictly in memory)
  const [gcalUser, setGcalUser] = useState<User | null>(null);
  const [gcalToken, setGcalToken] = useState<string | null>(null);
  const [gcalSigningIn, setGcalSigningIn] = useState(false);
  const [gcalLoading, setGcalLoading] = useState(false);
  const [gcalError, setGcalError] = useState('');
  const [gcalNeedsReconnect, setGcalNeedsReconnect] = useState(false);
  const [gcalCalendars, setGcalCalendars] = useState<GoogleCalendarInfo[]>([]);
  const [selectedCalendarIds, setSelectedCalendarIds] = useState<string[]>([]);
  const [showGcalOverlay, setShowGcalOverlay] = useState(true);
  const [gcalEvents, setGcalEvents] = useState<GoogleCalendarEvent[]>([]);
  const [gcalRefreshTick, setGcalRefreshTick] = useState(0);
  const [selectedGcalEvent, setSelectedGcalEvent] = useState<GoogleCalendarEvent | null>(null);

  useEffect(() => {
    return initCalendarAuth(
      (user, token) => {
        setGcalUser(user);
        setGcalToken(token);
      },
      () => {
        setGcalUser(null);
        setGcalToken(null);
        setGcalEvents([]);
      }
    );
  }, []);

  const handleGcalSignIn = useCallback(async () => {
    setGcalSigningIn(true);
    setGcalError('');
    setGcalNeedsReconnect(false);
    try {
      const { user, accessToken } = await signInForCalendar();
      setGcalUser(user);
      setGcalToken(accessToken);

      const list = await fetchCalendarList(accessToken);
      setGcalCalendars(list);

      let savedIds: string[] | null = null;
      try {
        const raw = localStorage.getItem('sheetboard-gcal-selected');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) savedIds = parsed.filter((x): x is string => typeof x === 'string');
        }
      } catch {
        // Ignore storage errors
      }

      const validSaved = savedIds ? list.filter((c) => savedIds!.includes(c.id)).map((c) => c.id) : [];
      const nextSelected =
        validSaved.length > 0 ? validSaved : list.filter((c) => c.selected).map((c) => c.id);
      setSelectedCalendarIds(nextSelected.length > 0 ? nextSelected : list.slice(0, 1).map((c) => c.id));
    } catch (err) {
      if (err instanceof CalendarAuthError) {
        setGcalNeedsReconnect(true);
        setGcalError(err.message);
      } else {
        setGcalError('Google Calendar sign-in was cancelled or blocked. Please allow pop-ups and try again.');
      }
    } finally {
      setGcalSigningIn(false);
    }
  }, []);

  const handleGcalSignOut = useCallback(async () => {
    await signOutCalendar();
    setGcalUser(null);
    setGcalToken(null);
    setGcalCalendars([]);
    setGcalEvents([]);
    setGcalError('');
    setGcalNeedsReconnect(false);
  }, []);

  const handleToggleCalendar = useCallback((id: string) => {
    setSelectedCalendarIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem('sheetboard-gcal-selected', JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const days = useMemo(() => {
    if (rangeMode === 'today') {
      return [focusedDate];
    }
    if (rangeMode === 'week') {
      return buildDayRange(weekStart, addDaysISO(weekStart, 6));
    }
    const start = customStart <= customEnd ? customStart : customEnd;
    const end = customStart <= customEnd ? customEnd : customStart;
    return buildDayRange(start, end);
  }, [rangeMode, focusedDate, weekStart, customStart, customEnd]);

  // Fetch live Google Calendar events for the visible date range
  useEffect(() => {
    if (!gcalToken || !showGcalOverlay || selectedCalendarIds.length === 0) {
      setGcalEvents([]);
      return;
    }
    const activeCalendars = gcalCalendars.filter((c) => selectedCalendarIds.includes(c.id));
    if (activeCalendars.length === 0) {
      setGcalEvents([]);
      return;
    }

    let cancelled = false;
    setGcalLoading(true);
    setGcalError('');

    void fetchCalendarEventsForRange(gcalToken, activeCalendars, days)
      .then((events) => {
        if (!cancelled) {
          setGcalEvents(events);
          setGcalNeedsReconnect(false);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof CalendarAuthError) {
          setGcalToken(null);
          setGcalEvents([]);
          setGcalNeedsReconnect(true);
          setGcalError(err.message);
        } else {
          setGcalError(err instanceof Error ? err.message : 'Unable to load Google Calendar events.');
        }
      })
      .finally(() => {
        if (!cancelled) setGcalLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [gcalToken, gcalCalendars, selectedCalendarIds, days, showGcalOverlay, gcalRefreshTick]);

  const scheduledTaskIds = useMemo(() => {
    const daySet = new Set(days);
    return new Set(timeBlocks.filter((b) => daySet.has(b.date) && b.taskId).map((b) => b.taskId));
  }, [timeBlocks, days]);

  const allScheduledTaskIds = useMemo(() => {
    return new Set(timeBlocks.filter((b) => b.taskId).map((b) => b.taskId));
  }, [timeBlocks]);

  const trayTasks = useMemo(() => {
    const q = traySearch.trim().toLowerCase();
    return tasks
      .filter((t) => {
        if (isDone(t)) return false;
        switch (trayFilter) {
          case 'unscheduled':
            if (allScheduledTaskIds.has(t.id)) return false;
            break;
          case 'inbox':
            if (!isInbox(t)) return false;
            break;
          case 'overdue':
            if (!isOverdue(t, today)) return false;
            break;
          case 'due-today':
            if (!isDueToday(t, today)) return false;
            break;
          case 'todo-today':
            if (!isToDoToday(t, today)) return false;
            break;
          case 'ta-tasks':
            if (!isTATask(t)) return false;
            break;
          case 'chair':
            if (t.area.trim().toLowerCase() !== 'chair') return false;
            break;
          case 'advising':
            if (t.area.trim().toLowerCase() !== 'advising') return false;
            break;
          default:
            break;
        }
        if (q) {
          const hay = `${t.task} ${t.project} ${t.area} ${t.assignedTo}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const pa = a.priority ? Number(a.priority) : 9;
        const pb = b.priority ? Number(b.priority) : 9;
        if (pa !== pb) return pa - pb;
        return (a.dueDate || '9999').localeCompare(b.dueDate || '9999');
      });
  }, [tasks, trayFilter, traySearch, today, allScheduledTaskIds]);

  // Global mouse/pointer resize handlers
  const resizingRef = useRef(resizing);
  resizingRef.current = resizing;

  useEffect(() => {
    if (!resizing) return;

    const handleMove = (e: PointerEvent) => {
      const curr = resizingRef.current;
      if (!curr) return;
      const deltaY = e.clientY - curr.startY;
      const deltaSlots = Math.round(deltaY / SLOT_HEIGHT);
      const nextDuration = Math.max(
        15,
        Math.min(curr.maxMinutes, curr.origDuration + deltaSlots * SLOT_MINUTES)
      );
      if (nextDuration !== curr.previewDuration) {
        setResizing({ ...curr, previewDuration: nextDuration });
      }
    };

    const handleUp = () => {
      const curr = resizingRef.current;
      setResizing(null);
      if (curr && curr.previewDuration !== curr.origDuration) {
        void onUpdateBlock(curr.id, { durationMinutes: curr.previewDuration });
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [resizing !== null, onUpdateBlock]);

  const handleDragStartTask = (e: React.DragEvent, task: TaskItem) => {
    e.dataTransfer.setData('application/x-sheetboard-task', JSON.stringify(task));
    e.dataTransfer.effectAllowed = 'copy';
  };

  const handleDragStartBlock = (e: React.DragEvent, block: TimeBlockItem) => {
    e.dataTransfer.setData('application/x-sheetboard-block', JSON.stringify(block));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleSlotDrop = async (e: React.DragEvent, date: string, startTime: string) => {
    e.preventDefault();
    setDropTarget(null);

    const taskRaw = e.dataTransfer.getData('application/x-sheetboard-task');
    if (taskRaw) {
      try {
        const task = JSON.parse(taskRaw) as TaskItem;
        await onCreateBlock(
          {
            date,
            startTime,
            durationMinutes: 15,
            title: task.task,
            taskId: task.id,
            category: task.area.toLowerCase() === 'advising' ? 'Advising' : task.area.toLowerCase() === 'teaching' ? 'Teaching' : 'Task',
            notes: task.notes,
            completed: false,
          },
          syncDoDate
        );
      } catch {
        // Ignore malformed drag data
      }
      return;
    }

    const blockRaw = e.dataTransfer.getData('application/x-sheetboard-block');
    if (blockRaw) {
      try {
        const block = JSON.parse(blockRaw) as TimeBlockItem;
        if (block.date !== date || block.startTime !== startTime) {
          await onUpdateBlock(block.id, { date, startTime }, syncDoDate);
        }
      } catch {
        // Ignore malformed drag data
      }
    }
  };

  const rangeLabel = useMemo(() => {
    if (days.length === 0) return '';
    if (days.length === 1) {
      return parseLocalDate(days[0]).toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    }
    const first = parseLocalDate(days[0]);
    const last = parseLocalDate(days[days.length - 1]);
    const firstStr = first.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const lastStr = last.toLocaleDateString('en-US', {
      month: first.getMonth() === last.getMonth() ? undefined : 'short',
      day: 'numeric',
      year: 'numeric',
    });
    return `${firstStr} – ${lastStr}`;
  }, [days]);

  const totalHoursInView = useMemo(() => {
    const daySet = new Set(days);
    const totalMin = timeBlocks
      .filter((b) => daySet.has(b.date))
      .reduce((sum, b) => sum + b.durationMinutes, 0);
    return (totalMin / 60).toFixed(1).replace(/\.0$/, '');
  }, [timeBlocks, days]);

  const blocksByDate = useMemo(() => {
    const map = new Map<string, TimeBlockItem[]>();
    for (const d of days) map.set(d, []);
    for (const b of timeBlocks) {
      if (map.has(b.date)) map.get(b.date)!.push(b);
    }
    return map;
  }, [timeBlocks, days]);

  const gcalAllDayByDate = useMemo(() => {
    const map = new Map<string, GoogleCalendarEvent[]>();
    for (const d of days) map.set(d, []);
    if (!showGcalOverlay) return map;
    for (const ev of gcalEvents) {
      if (ev.isAllDay && map.has(ev.date)) map.get(ev.date)!.push(ev);
    }
    return map;
  }, [gcalEvents, days, showGcalOverlay]);

  const gcalTimedByDate = useMemo(() => {
    const map = new Map<string, GoogleCalendarEvent[]>();
    for (const d of days) map.set(d, []);
    if (!showGcalOverlay) return map;
    for (const ev of gcalEvents) {
      if (!ev.isAllDay && ev.startTime && ev.durationMinutes && map.has(ev.date)) {
        map.get(ev.date)!.push(ev);
      }
    }
    return map;
  }, [gcalEvents, days, showGcalOverlay]);

  const hasAnyAllDay = useMemo(() => {
    for (const list of gcalAllDayByDate.values()) {
      if (list.length > 0) return true;
    }
    return false;
  }, [gcalAllDayByDate]);

  return (
    <div className="space-y-4">
      {/* Top Planner Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setTrayOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            title={trayOpen ? 'Hide task tray' : 'Show task tray'}
          >
            {trayOpen ? <PanelLeftClose className="h-3.5 w-3.5" /> : <PanelLeftOpen className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{trayOpen ? 'Hide Tray' : 'Tasks Tray'}</span>
          </button>

          {/* Today Focus vs Week vs Custom Range toggle */}
          <div className="flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70">
            <button
              onClick={() => {
                if (rangeMode === 'today' && focusedDate === today) {
                  setRangeMode('week');
                } else {
                  setFocusedDate(today);
                  setRangeMode('today');
                }
              }}
              aria-pressed={rangeMode === 'today'}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                rangeMode === 'today'
                  ? 'bg-teal-700 text-white dark:bg-teal-600 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
              title={rangeMode === 'today' ? 'Exit Today focus view' : 'Focus on today only'}
            >
              Today
            </button>
            <button
              onClick={() => setRangeMode('week')}
              aria-pressed={rangeMode === 'week'}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                rangeMode === 'week'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Mon–Sun
            </button>
            <button
              onClick={() => {
                setCustomStart(weekStart);
                setCustomEnd(addDaysISO(weekStart, 6));
                setRangeMode('custom');
              }}
              aria-pressed={rangeMode === 'custom'}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                rangeMode === 'custom'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <CalendarRange className="h-3 w-3" />
              Custom
            </button>
          </div>

          {rangeMode === 'today' ? (
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setFocusedDate((d) => addDaysISO(d, -1))}
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                aria-label="Previous day"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              {focusedDate !== today && (
                <button
                  onClick={() => setFocusedDate(today)}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Jump to Today
                </button>
              )}
              <button
                onClick={() => setFocusedDate((d) => addDaysISO(d, 1))}
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                aria-label="Next day"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <span className="ml-1 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">
                {rangeLabel}
              </span>
            </div>
          ) : rangeMode === 'week' ? (
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setWeekStart((s) => addDaysISO(s, -7))}
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                aria-label="Previous week"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => setWeekStart(getMondayISO())}
                className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                This Week
              </button>
              <button
                onClick={() => setWeekStart((s) => addDaysISO(s, 7))}
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                aria-label="Next week"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <span className="ml-1 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">
                {rangeLabel}
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                aria-label="Start date"
                className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono text-[11px]"
              />
              <span className="text-slate-400">to</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                aria-label="End date"
                className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono text-[11px]"
              />
              <span className="text-[11px] text-slate-400">({days.length}d, max 14d)</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <GoogleCalendarControls
            connected={Boolean(gcalToken)}
            userEmail={gcalUser?.email ?? ''}
            signingIn={gcalSigningIn}
            loading={gcalLoading}
            calendars={gcalCalendars}
            selectedCalendarIds={selectedCalendarIds}
            showOverlay={showGcalOverlay}
            onSignIn={() => void handleGcalSignIn()}
            onSignOut={() => void handleGcalSignOut()}
            onRefresh={() => setGcalRefreshTick((n) => n + 1)}
            onToggleCalendar={handleToggleCalendar}
            onToggleOverlay={() => setShowGcalOverlay((v) => !v)}
          />
          <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
            <span className="font-semibold font-mono text-slate-800 dark:text-slate-200">
              {totalHoursInView}h
            </span>{' '}
            scheduled
          </span>
          <button
            onClick={() =>
              setModalState({
                open: true,
                editing: null,
                date: days.includes(today) ? today : days[0],
                startTime: '09:00',
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 rounded-md transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            New Block
          </button>
        </div>
      </div>

      {/* Inline Google Calendar error / reconnect prompt */}
      {gcalError && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-md border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/35 text-xs text-amber-900 dark:text-amber-200">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            {gcalError}
          </span>
          <div className="flex items-center gap-2">
            {gcalNeedsReconnect && (
              <button
                type="button"
                onClick={() => void handleGcalSignIn()}
                className="font-medium underline hover:no-underline"
              >
                Reconnect
              </button>
            )}
            <button
              type="button"
              onClick={() => setGcalError('')}
              className="p-0.5 rounded hover:bg-amber-100 dark:hover:bg-amber-900/50"
              aria-label="Dismiss notice"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Layout: Task Tray + 7 AM–8 PM Grid */}
      <div className="flex flex-col lg:flex-row gap-4 items-start">
        {/* Draggable Tasks Tray */}
        {trayOpen && (
          <aside className="w-full lg:w-64 shrink-0 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col max-h-[420px] lg:max-h-[calc(100vh-170px)]">
            <div className="p-3 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Drag Tasks to Schedule
                </h2>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {trayTasks.length}
                </span>
              </div>

              <div className="relative">
                <Search className="h-3 w-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={traySearch}
                  onChange={(e) => setTraySearch(e.target.value)}
                  placeholder="Filter tasks..."
                  className="w-full pl-7 pr-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-teal-600"
                />
              </div>

              <select
                value={trayFilter}
                onChange={(e) => setTrayFilter(e.target.value as TrayFilter)}
                className="w-full px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                aria-label="Filter tray tasks"
              >
                <option value="all-open">All open tasks</option>
                <option value="unscheduled">All unscheduled</option>
                <option value="inbox">Inbox</option>
                <option value="overdue">Overdue</option>
                <option value="due-today">Due Today</option>
                <option value="todo-today">To Do Today</option>
                <option value="ta-tasks">TA Tasks</option>
                <option value="chair">Chair</option>
                <option value="advising">Advising</option>
              </select>

              <label className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncDoDate}
                  onChange={(e) => setSyncDoDate(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 accent-teal-700"
                />
                Sync task DoDate when scheduled
              </label>
            </div>

            <div className="flex-1 overflow-y-auto thin-scrollbar p-2 space-y-1.5">
              {trayTasks.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-8 px-3">
                  No open tasks in this filter.
                </p>
              ) : (
                trayTasks.map((task) => {
                  const pMeta = getPriorityMeta(task.priority, settings);
                  const alreadyScheduled = scheduledTaskIds.has(task.id);
                  return (
                    <div
                      key={task.id}
                      draggable
                      onDragStart={(e) => handleDragStartTask(e, task)}
                      className="group rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2.5 cursor-grab active:cursor-grabbing hover:border-teal-500/60 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-medium text-slate-800 dark:text-slate-100 leading-snug">
                          {task.task}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            const targetDate = days.includes(today) ? today : days[0];
                            void onCreateBlock(
                              {
                                date: targetDate,
                                startTime: '09:00',
                                durationMinutes: 15,
                                title: task.task,
                                taskId: task.id,
                                category: 'Task',
                                notes: task.notes,
                                completed: false,
                              },
                              syncDoDate
                            );
                          }}
                          className="p-1 rounded text-slate-400 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 shrink-0"
                          title="Quick schedule at 9:00 AM"
                          aria-label={`Schedule ${task.task}`}
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-1.5 mt-1 text-[10.5px] text-slate-500 dark:text-slate-400">
                        {task.priority && <span className={`font-mono ${pMeta.textClass}`}>P{task.priority}</span>}
                        {task.area && <span>{task.area}</span>}
                        {task.dueDate && (
                          <span className="font-mono tabular-nums">Due {task.dueDate.slice(5)}</span>
                        )}
                        {alreadyScheduled && (
                          <span className="text-teal-700 dark:text-teal-400 font-medium">· Scheduled</span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        )}

        {/* Calendar Grid */}
        <div className="flex-1 min-w-0 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto thin-scrollbar">
            <div style={{ minWidth: `${Math.max(360, 64 + days.length * 145)}px` }}>
              {/* Day Headers */}
              <div
                className="grid border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/95 sticky top-0 z-10"
                style={{ gridTemplateColumns: `64px repeat(${days.length}, minmax(145px, 1fr))` }}
              >
                <div className="p-2 text-[10px] font-mono text-slate-400 flex items-end justify-end pr-2.5 border-r border-slate-200 dark:border-slate-800">
                  7a–8p
                </div>
                {days.map((dateISO) => {
                  const d = parseLocalDate(dateISO);
                  const isToday = dateISO === today;
                  const dayName = d.toLocaleDateString('en-US', { weekday: 'short' });
                  const dayNum = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
                  const dayMinutes = (blocksByDate.get(dateISO) || []).reduce((s, b) => s + b.durationMinutes, 0);
                  const dayHours = dayMinutes > 0 ? `${(dayMinutes / 60).toFixed(1).replace(/\.0$/, '')}h` : '—';

                  return (
                    <div
                      key={dateISO}
                      className={`px-2.5 py-2 border-r last:border-r-0 border-slate-200/80 dark:border-slate-800 ${
                        isToday ? 'bg-teal-50/70 dark:bg-teal-950/35' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`text-xs font-semibold ${
                            isToday ? 'text-teal-700 dark:text-teal-400' : 'text-slate-800 dark:text-slate-100'
                          }`}
                        >
                          {dayName}
                        </span>
                        <span className="font-mono text-[10.5px] tabular-nums text-slate-400 dark:text-slate-500">
                          {dayHours}
                        </span>
                      </div>
                      <div
                        className={`text-[11px] font-mono tabular-nums ${
                          isToday ? 'text-teal-700 dark:text-teal-400 font-medium' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {dayNum}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* All-day Google Calendar Events Strip */}
              {hasAnyAllDay && (
                <div
                  className="grid border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/70"
                  style={{ gridTemplateColumns: `64px repeat(${days.length}, minmax(145px, 1fr))` }}
                >
                  <div className="px-2 py-1.5 text-[10px] font-mono text-slate-400 text-right border-r border-slate-200 dark:border-slate-800">
                    All day
                  </div>
                  {days.map((dateISO) => {
                    const list = gcalAllDayByDate.get(dateISO) || [];
                    return (
                      <div
                        key={dateISO}
                        className="p-1 border-r last:border-r-0 border-slate-200/80 dark:border-slate-800 space-y-1"
                      >
                        {list.map((ev) => (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => setSelectedGcalEvent(ev)}
                            className="w-full text-left px-1.5 py-0.5 rounded border border-dashed text-[10.5px] font-medium truncate hover:brightness-95 transition-all text-slate-800 dark:text-slate-100"
                            style={{
                              borderColor: `${ev.color}88`,
                              backgroundColor: `${ev.color}1a`,
                            }}
                            title={`${ev.title} (${ev.calendarName})`}
                          >
                            {ev.title}
                          </button>
                        ))}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Time Grid Body */}
              <div
                className="grid relative"
                style={{
                  gridTemplateColumns: `64px repeat(${days.length}, minmax(145px, 1fr))`,
                  height: `${GRID_HEIGHT}px`,
                }}
              >
                {/* Left Time Axis */}
                <div className="relative border-r border-slate-200 dark:border-slate-800 select-none">
                  {SLOTS.map((slot) => (
                    <div
                      key={slot.time}
                      style={{ height: `${SLOT_HEIGHT}px` }}
                      className={`pr-2 text-right font-mono text-[10px] tabular-nums ${
                        slot.isHour
                          ? 'text-slate-500 dark:text-slate-400 -mt-1.5'
                          : 'text-transparent'
                      }`}
                    >
                      {slot.isHour ? formatTime12h(slot.time) : ''}
                    </div>
                  ))}
                </div>

                {/* Day Columns */}
                {days.map((dateISO) => {
                  const isToday = dateISO === today;
                  const dayBlocks = blocksByDate.get(dateISO) || [];
                  const dayGcalEvents = gcalTimedByDate.get(dateISO) || [];

                  return (
                    <div
                      key={dateISO}
                      className={`relative border-r last:border-r-0 border-slate-200/80 dark:border-slate-800 ${
                        isToday ? 'bg-teal-50/20 dark:bg-teal-950/10' : ''
                      }`}
                    >
                      {/* 15-min drop slots */}
                      {SLOTS.map((slot) => {
                        const isOver = dropTarget?.date === dateISO && dropTarget?.time === slot.time;
                        return (
                          <div
                            key={slot.time}
                            style={{ height: `${SLOT_HEIGHT}px` }}
                            onClick={() =>
                              setModalState({
                                open: true,
                                editing: null,
                                date: dateISO,
                                startTime: slot.time,
                              })
                            }
                            onDragOver={(e) => {
                              e.preventDefault();
                              if (!isOver) setDropTarget({ date: dateISO, time: slot.time });
                            }}
                            onDragLeave={() => {
                              if (isOver) setDropTarget(null);
                            }}
                            onDrop={(e) => void handleSlotDrop(e, dateISO, slot.time)}
                            className={`border-b transition-colors cursor-pointer ${
                              slot.isHour
                                ? 'border-slate-200 dark:border-slate-700/80'
                                : slot.isHalfHour
                                  ? 'border-dashed border-slate-200/80 dark:border-slate-800/65'
                                  : 'border-dotted border-slate-100 dark:border-slate-800/35'
                            } ${
                              isOver
                                ? 'bg-teal-200/60 dark:bg-teal-800/50'
                                : 'hover:bg-slate-50/90 dark:hover:bg-slate-800/35'
                            }`}
                          />
                        );
                      })}

                      {/* Read-only Google Calendar Events Overlay */}
                      {dayGcalEvents.map((ev) => {
                        const topPx = timeToOffsetPx(ev.startTime!);
                        const heightPx = Math.max(
                          SLOT_HEIGHT * 0.75,
                          (ev.durationMinutes! / SLOT_MINUTES) * SLOT_HEIGHT - 2
                        );
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedGcalEvent(ev);
                            }}
                            style={{
                              top: `${topPx + 1}px`,
                              height: `${heightPx}px`,
                              borderColor: `${ev.color}88`,
                              backgroundColor: `${ev.color}18`,
                            }}
                            title={`${ev.title} · ${ev.timeLabel} (${ev.calendarName})`}
                            className="absolute left-1 right-1 rounded-md border border-dashed px-2 py-0.5 text-left overflow-hidden z-[1] hover:brightness-95 transition-all cursor-pointer"
                          >
                            <div className="flex items-center gap-1 min-w-0">
                              <span
                                className="h-1.5 w-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: ev.color }}
                              />
                              <span className="text-[10.5px] font-medium text-slate-800 dark:text-slate-100 truncate">
                                {ev.title}
                              </span>
                            </div>
                            {ev.durationMinutes! >= 45 && (
                              <p className="text-[9.5px] font-mono tabular-nums text-slate-600 dark:text-slate-300 truncate mt-0.5">
                                {ev.timeLabel}
                                {ev.location ? ` · ${ev.location}` : ''}
                              </p>
                            )}
                          </button>
                        );
                      })}

                      {/* Scheduled Time Blocks Overlay */}
                      {dayBlocks.map((block) => {
                        const topPx = timeToOffsetPx(block.startTime);
                        const activeDuration =
                          resizing?.id === block.id ? resizing.previewDuration : block.durationMinutes;
                        const heightPx = Math.max(SLOT_HEIGHT - 2, (activeDuration / SLOT_MINUTES) * SLOT_HEIGHT - 2);
                        const [sh, sm] = block.startTime.split(':').map(Number);
                        const maxMinutes = Math.max(15, END_HOUR * 60 - (sh * 60 + sm));
                        const endStr = addMinutesToTime(block.startTime, activeDuration);
                        const isCompact = activeDuration <= 15;

                        return (
                          <div
                            key={block.id}
                            draggable
                            onDragStart={(e) => handleDragStartBlock(e, block)}
                            onClick={(e) => {
                              e.stopPropagation();
                              setModalState({
                                open: true,
                                editing: block,
                                date: block.date,
                                startTime: block.startTime,
                              });
                            }}
                            style={{ top: `${topPx + 1}px`, height: `${heightPx}px` }}
                            className={`group absolute left-1 right-1 rounded-md border px-2 ${
                              isCompact ? 'py-0 flex items-center' : 'py-1'
                            } overflow-hidden cursor-grab active:cursor-grabbing select-none transition-shadow hover:shadow-md z-[2] ${getCategoryClasses(
                              block.category,
                              block.completed
                            )}`}
                          >
                            <div className="flex items-start justify-between gap-1 w-full">
                              <div className="min-w-0 flex-1">
                                <p
                                  className={`${isCompact ? 'text-[10.5px] leading-none' : 'text-[11px] leading-tight'} font-medium truncate ${
                                    block.completed ? 'line-through' : ''
                                  }`}
                                >
                                  {block.title}
                                </p>
                                {activeDuration >= 30 && (
                                  <p className="text-[10px] font-mono tabular-nums opacity-75 truncate mt-0.5">
                                    {formatTime12h(block.startTime)}–{formatTime12h(endStr)}
                                  </p>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const nextCompleted = !block.completed;
                                  void onUpdateBlock(block.id, { completed: nextCompleted });
                                  if (block.taskId && nextCompleted) {
                                    const linked = tasks.find((t) => t.id === block.taskId);
                                    if (linked && !isDone(linked)) {
                                      void onToggleTaskDone(linked);
                                    }
                                  }
                                }}
                                aria-label={block.completed ? 'Mark block incomplete' : 'Mark block complete'}
                                className={`${isCompact ? 'h-3 w-3' : 'mt-0.5 h-3.5 w-3.5'} rounded flex items-center justify-center border shrink-0 transition-colors ${
                                  block.completed
                                    ? 'bg-teal-600 border-teal-600 text-white'
                                    : 'border-current/35 hover:border-teal-600'
                                }`}
                              >
                                {block.completed && <Check className="h-2.5 w-2.5" />}
                              </button>
                            </div>

                            {activeDuration >= 75 && block.category !== 'Task' && (
                              <span className="inline-block text-[10px] opacity-70 mt-1">
                                {block.category}
                              </span>
                            )}

                            {rangeMode === 'today' && activeDuration >= 45 && block.notes && (
                              <p className="text-[11px] opacity-75 truncate mt-0.5">
                                {block.notes}
                              </p>
                            )}

                            {/* Bottom 15-min resize handle */}
                            <div
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                setResizing({
                                  id: block.id,
                                  startY: e.clientY,
                                  origDuration: block.durationMinutes,
                                  previewDuration: block.durationMinutes,
                                  maxMinutes,
                                });
                              }}
                              onClick={(e) => e.stopPropagation()}
                              title="Drag to resize (15 min increments)"
                              className={`absolute bottom-0 left-0 right-0 ${isCompact ? 'h-1.5' : 'h-2'} cursor-ns-resize flex items-center justify-center opacity-0 group-hover:opacity-100`}
                            >
                              <span className="w-8 h-0.5 rounded-full bg-current/40" />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Create / Edit Time Block Modal */}
      {modalState.open && (
        <TimeBlockModal
          editing={modalState.editing}
          initialDate={modalState.date}
          initialStartTime={modalState.startTime}
          tasks={tasks}
          onClose={() => setModalState((s) => ({ ...s, open: false }))}
          onSave={async (payload, editingId) => {
            if (editingId) {
              await onUpdateBlock(editingId, payload, syncDoDate);
            } else {
              await onCreateBlock(payload, syncDoDate);
            }
          }}
          onDelete={onDeleteBlock}
        />
      )}
      {/* Read-only Google Calendar Event Details Modal */}
      {selectedGcalEvent && (
        <CalendarEventModal
          event={selectedGcalEvent}
          onClose={() => setSelectedGcalEvent(null)}
        />
      )}
    </div>
  );
}

function CalendarEventModal({
  event,
  onClose,
}: {
  event: GoogleCalendarEvent;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const dateLabel = parseLocalDate(event.date).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        className="relative z-10 w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden"
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: event.color }}
              />
              <span className="truncate">{event.calendarName}</span>
              <span className="text-slate-300 dark:text-slate-600">·</span>
              <span className="shrink-0">Read-only</span>
            </div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {event.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            aria-label="Close event details"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs text-slate-700 dark:text-slate-300">
          <div className="flex items-center gap-2">
            <CalendarIcon className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <span>
              {dateLabel} · <span className="font-mono tabular-nums">{event.timeLabel}</span>
            </span>
          </div>
          {event.location && (
            <div className="flex items-start gap-2">
              <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
              <span>{event.location}</span>
            </div>
          )}
          {event.description && (
            <p className="text-slate-500 dark:text-slate-400 leading-relaxed pt-1 border-t border-slate-100 dark:border-slate-800">
              {event.description}
            </p>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 flex items-center justify-between gap-2">
          {event.htmlLink ? (
            <a
              href={event.htmlLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-400 hover:underline"
            >
              Open in Google Calendar
              <ExternalLink className="h-3 w-3" />
            </a>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

interface TimeBlockModalProps {
  editing: TimeBlockItem | null;
  initialDate: string;
  initialStartTime: string;
  tasks: TaskItem[];
  onClose: () => void;
  onSave: (payload: Partial<TimeBlockItem>, editingId?: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const DURATION_OPTIONS = [15, 30, 45, 60, 75, 90, 105, 120, 150, 180, 240, 300, 360];

function formatDurationOption(mins: number): string {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem === 0 ? `${h}h` : `${h}h ${rem}m`;
}

function TimeBlockModal({
  editing,
  initialDate,
  initialStartTime,
  tasks,
  onClose,
  onSave,
  onDelete,
}: TimeBlockModalProps) {
  const [title, setTitle] = useState(editing?.title ?? '');
  const [taskId, setTaskId] = useState(editing?.taskId ?? '');
  const [date, setDate] = useState(editing?.date ?? initialDate);
  const [startTime, setStartTime] = useState(editing?.startTime ?? initialStartTime);
  const [durationMinutes, setDurationMinutes] = useState(editing?.durationMinutes ?? 15);
  const [category, setCategory] = useState<TimeBlockCategory>(editing?.category ?? 'Focus');
  const [notes, setNotes] = useState(editing?.notes ?? '');
  const [completed, setCompleted] = useState(editing?.completed ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Please enter a title for this time block.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(
        {
          title: title.trim(),
          taskId,
          date,
          startTime,
          durationMinutes,
          category,
          notes: notes.trim(),
          completed,
        },
        editing?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save time block.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full px-3 py-2 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/35';
  const labelClass = 'block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]" onClick={onClose} />
      <form
        onSubmit={(e) => void handleSubmit(e)}
        role="dialog"
        aria-modal="true"
        className="relative z-10 w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {editing ? 'Edit Time Block' : 'New Time Block'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
          )}

          <div>
            <label htmlFor="tb-title" className={labelClass}>
              Title
            </label>
            <input
              id="tb-title"
              type="text"
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Office Hours, Deep Focus, Grading..."
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="tb-task" className={labelClass}>
              Link to Task (optional)
            </label>
            <select
              id="tb-task"
              value={taskId}
              onChange={(e) => {
                const nextId = e.target.value;
                setTaskId(nextId);
                if (nextId) {
                  const found = tasks.find((t) => t.id === nextId);
                  if (found && !title.trim()) setTitle(found.task);
                  if (found) setCategory('Task');
                }
              }}
              className={inputClass}
            >
              <option value="">Standalone block (no linked task)</option>
              {tasks
                .filter((t) => !isDone(t) || t.id === taskId)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.task}
                  </option>
                ))}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label htmlFor="tb-date" className={labelClass}>
                Date
              </label>
              <input
                id="tb-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={`${inputClass} font-mono px-2`}
              />
            </div>
            <div>
              <label htmlFor="tb-start" className={labelClass}>
                Start
              </label>
              <select
                id="tb-start"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className={`${inputClass} font-mono px-2`}
              >
                {SLOTS.map((s) => (
                  <option key={s.time} value={s.time}>
                    {formatTime12h(s.time)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="tb-duration" className={labelClass}>
                Duration
              </label>
              <select
                id="tb-duration"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className={`${inputClass} font-mono px-2`}
              >
                {DURATION_OPTIONS.map((mins) => (
                  <option key={mins} value={mins}>
                    {formatDurationOption(mins)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 items-end">
            <div>
              <label htmlFor="tb-category" className={labelClass}>
                Category
              </label>
              <select
                id="tb-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as TimeBlockCategory)}
                className={inputClass}
              >
                {TIMEBLOCK_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2 pb-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={completed}
                onChange={(e) => setCompleted(e.target.checked)}
                className="rounded border-slate-300 accent-teal-700"
              />
              Completed
            </label>
          </div>

          <div>
            <label htmlFor="tb-notes" className={labelClass}>
              Notes
            </label>
            <textarea
              id="tb-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional preparation notes..."
              className={`${inputClass} resize-y`}
            />
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 flex items-center justify-between">
          <div>
            {editing && (
              <button
                type="button"
                onClick={async () => {
                  await onDelete(editing.id);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 rounded-md disabled:opacity-60"
            >
              {saving ? 'Saving...' : editing ? 'Save' : 'Add Block'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
