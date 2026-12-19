import { ArrowRight, CheckCircle2, Circle, Plus } from 'lucide-react';
import { useMemo } from 'react';
import type { SidebarFilterId, TaskItem, WorkspaceSettings } from '../types/task.ts';
import {
  formatShortDate,
  getPriorityMeta,
  getTodayISO,
  isDone,
  isDueToday,
  isInbox,
  isOverdue,
  isTATask,
  isToDoToday,
  isWaitingOn,
} from '../utils/taskFilters.ts';

interface DashboardViewProps {
  tasks: TaskItem[];
  settings: WorkspaceSettings;
  onEditTask: (task: TaskItem) => void;
  onQuickToggleDone: (task: TaskItem) => Promise<void>;
  onNavigateFilter: (filterId: SidebarFilterId, projectValue?: string) => void;
  onCreateTask: () => void;
}

export function DashboardView({
  tasks,
  settings,
  onEditTask,
  onQuickToggleDone,
  onNavigateFilter,
  onCreateTask,
}: DashboardViewProps) {
  const today = useMemo(() => getTodayISO(), []);

  const stats = useMemo(() => {
    const overdue = tasks.filter((t) => isOverdue(t, today));
    const dueToday = tasks.filter((t) => isDueToday(t, today));
    const todoToday = tasks.filter((t) => isToDoToday(t, today));
    const inbox = tasks.filter(isInbox);
    const waiting = tasks.filter(isWaitingOn);
    const ta = tasks.filter(isTATask);
    const completed = tasks.filter(isDone);
    return { overdue, dueToday, todoToday, inbox, waiting, ta, completed };
  }, [tasks, today]);

  const todayQueue = useMemo(() => {
    const seen = new Set<string>();
    const combined: TaskItem[] = [];
    for (const t of [...stats.overdue, ...stats.dueToday, ...stats.todoToday]) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        combined.push(t);
      }
    }
    return combined
      .sort((a, b) => {
        const pa = a.priority ? Number(a.priority) : 9;
        const pb = b.priority ? Number(b.priority) : 9;
        if (pa !== pb) return pa - pb;
        return (a.dueDate || '9999').localeCompare(b.dueDate || '9999');
      })
      .slice(0, 8);
  }, [stats]);

  const projectSummary = useMemo(() => {
    const map = new Map<string, { total: number; done: number }>();
    for (const t of tasks) {
      const p = t.project.trim();
      if (!p) continue;
      const entry = map.get(p) ?? { total: 0, done: 0 };
      entry.total += 1;
      if (isDone(t)) entry.done += 1;
      map.set(p, entry);
    }
    return Array.from(map.entries())
      .map(([name, counts]) => ({ name, ...counts, pct: Math.round((counts.done / counts.total) * 100) }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 6);
  }, [tasks]);

  const kpis: Array<{
    label: string;
    value: number;
    filter: SidebarFilterId;
    tone: string;
  }> = [
    {
      label: 'Overdue',
      value: stats.overdue.length,
      filter: 'overdue',
      tone: stats.overdue.length > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100',
    },
    {
      label: 'Due Today',
      value: stats.dueToday.length,
      filter: 'due-today',
      tone: stats.dueToday.length > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100',
    },
    {
      label: 'To Do Today',
      value: stats.todoToday.length,
      filter: 'todo-today',
      tone: 'text-teal-700 dark:text-teal-400',
    },
    {
      label: 'Inbox',
      value: stats.inbox.length,
      filter: 'inbox',
      tone: 'text-slate-900 dark:text-slate-100',
    },
    {
      label: 'Waiting On',
      value: stats.waiting.length,
      filter: 'waiting-on',
      tone: 'text-slate-900 dark:text-slate-100',
    },
    {
      label: 'Completed',
      value: stats.completed.length,
      filter: 'completed',
      tone: 'text-teal-700 dark:text-teal-400',
    },
  ];

  return (
    <div className="space-y-6 max-w-6xl">
      {/* KPI strip — flat single-level grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {kpis.map((item) => (
          <button
            key={item.label}
            onClick={() => onNavigateFilter(item.filter)}
            className="text-left rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3.5 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
          >
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-1.5">{item.label}</p>
            <p className={`text-2xl font-semibold font-mono tabular-nums tracking-tight ${item.tone}`}>
              {item.value}
            </p>
          </button>
        ))}
      </div>

      {/* Main 2-column split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Today's Focus Queue (2 cols) */}
        <section className="lg:col-span-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Focus Queue
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Overdue, due today, and scheduled to do today
              </p>
            </div>
            <button
              onClick={onCreateTask}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 rounded-md transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Add task
            </button>
          </div>

          {todayQueue.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                You are all caught up for today
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Review your Inbox or pull an item forward from Backlog.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {todayQueue.map((task) => {
                const done = isDone(task);
                const overdue = isOverdue(task, today);
                const priorityMeta = getPriorityMeta(task.priority, settings);
                return (
                  <li
                    key={task.id}
                    className="flex items-start gap-3 px-5 py-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <button
                      onClick={() => void onQuickToggleDone(task)}
                      className="mt-0.5 text-slate-300 dark:text-slate-600 hover:text-teal-600 dark:hover:text-teal-400 transition-colors shrink-0"
                      aria-label={done ? 'Mark as not done' : 'Mark as done'}
                    >
                      {done ? (
                        <CheckCircle2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                      ) : (
                        <Circle className="h-4 w-4" />
                      )}
                    </button>
                    <button
                      onClick={() => onEditTask(task)}
                      className="flex-1 min-w-0 text-left"
                    >
                      <p
                        className={`text-[13.5px] font-medium leading-snug ${
                          done
                            ? 'line-through text-slate-400 dark:text-slate-500'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {task.task}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {task.priority && (
                          <span className={`font-mono ${priorityMeta.textClass}`}>
                            P{task.priority} {priorityMeta.label}
                          </span>
                        )}
                        {task.area && <span>{task.area}</span>}
                        {task.project && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{task.project}</span>
                          </>
                        )}
                        {task.assignedTo && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{task.assignedTo}</span>
                          </>
                        )}
                      </div>
                    </button>
                    <div className="text-right shrink-0 font-mono text-[11px] tabular-nums">
                      {task.dueDate && (
                        <span className={overdue ? 'text-rose-600 dark:text-rose-400 font-medium' : 'text-slate-500 dark:text-slate-400'}>
                          {overdue ? 'Overdue · ' : 'Due '}
                          {formatShortDate(task.dueDate)}
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Right column: Projects & Quick Views */}
        <div className="space-y-6">
          <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Active Projects
              </h2>
              <button
                onClick={() => onNavigateFilter('projects')}
                className="text-xs text-teal-700 dark:text-teal-400 hover:underline inline-flex items-center gap-1"
              >
                View all
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>
            {projectSummary.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">No projects assigned yet.</p>
            ) : (
              <div className="space-y-3.5">
                {projectSummary.map((proj) => (
                  <button
                    key={proj.name}
                    onClick={() => onNavigateFilter('projects', proj.name)}
                    className="w-full text-left group"
                  >
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium text-slate-800 dark:text-slate-200 group-hover:text-teal-700 dark:group-hover:text-teal-400 truncate pr-2">
                        {proj.name}
                      </span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                        {proj.done}/{proj.total}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-teal-600 dark:bg-teal-500 transition-all"
                        style={{ width: `${proj.pct}%` }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Key Queues
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              <button
                onClick={() => onNavigateFilter('ta-tasks')}
                className="w-full flex items-center justify-between py-2.5 text-slate-700 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400"
              >
                <span>TA Tasks (Assigned to TA)</span>
                <span className="font-mono tabular-nums text-slate-500">{stats.ta.length}</span>
              </button>
              <button
                onClick={() => onNavigateFilter('chair')}
                className="w-full flex items-center justify-between py-2.5 text-slate-700 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400"
              >
                <span>Chair Area</span>
                <span className="font-mono tabular-nums text-slate-500">
                  {tasks.filter((t) => t.area.toLowerCase() === 'chair').length}
                </span>
              </button>
              <button
                onClick={() => onNavigateFilter('advising')}
                className="w-full flex items-center justify-between py-2.5 text-slate-700 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400"
              >
                <span>Advising Area</span>
                <span className="font-mono tabular-nums text-slate-500">
                  {tasks.filter((t) => t.area.toLowerCase() === 'advising').length}
                </span>
              </button>
              <button
                onClick={() => onNavigateFilter('someday-maybe')}
                className="w-full flex items-center justify-between py-2.5 text-slate-700 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400"
              >
                <span>Someday/Maybe</span>
                <span className="font-mono tabular-nums text-slate-500">
                  {tasks.filter((t) => !isDone(t) && t.somedayMaybe === 'yes').length}
                </span>
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
