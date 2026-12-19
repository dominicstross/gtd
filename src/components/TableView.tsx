import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Columns3,
  ExternalLink,
  Plus,
  Repeat,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  RECURRENCE_OPTIONS,
  type PriorityCode,
  type RecurrenceFrequency,
  type SortDirection,
  type TaskItem,
  type TaskSortField,
  type WorkspaceSettings,
} from '../types/task.ts';
import { formatRecurrenceLabel } from '../utils/recurrence.ts';
import {
  getPriorityMeta,
  getSafeHref,
  getTagTextColor,
  getTodayISO,
  isDone,
  isOverdue,
  sortTasks,
} from '../utils/taskFilters.ts';

interface TableViewProps {
  tasks: TaskItem[];
  settings: WorkspaceSettings;
  onEditTask: (task: TaskItem) => void;
  onQuickUpdate: (id: string, patch: Partial<TaskItem>) => Promise<void>;
  onCreateTask: () => void;
}

type ColumnKey =
  | 'done'
  | 'doDate'
  | 'dueDate'
  | 'priority'
  | 'area'
  | 'task'
  | 'notes'
  | 'project'
  | 'assignedTo'
  | 'assignedEmail'
  | 'waitingOn'
  | 'context'
  | 'url'
  | 'somedayMaybe'
  | 'status'
  | 'createdDate'
  | 'doneDate'
  | 'recurrence'
  | 'tags';

interface ColumnDef {
  key: ColumnKey;
  label: string;
  sortField?: TaskSortField;
  defaultVisible: boolean;
  width: string;
}

const COLUMNS: ColumnDef[] = [
  { key: 'done', label: 'Done', sortField: 'done', defaultVisible: true, width: 'w-[58px]' },
  { key: 'doDate', label: 'DoDate', sortField: 'doDate', defaultVisible: true, width: 'w-[120px]' },
  { key: 'dueDate', label: 'DueDate', sortField: 'dueDate', defaultVisible: true, width: 'w-[120px]' },
  { key: 'priority', label: '123', sortField: 'priority', defaultVisible: true, width: 'w-[100px]' },
  { key: 'area', label: 'Area', sortField: 'area', defaultVisible: true, width: 'w-[110px]' },
  { key: 'task', label: 'Task', sortField: 'task', defaultVisible: true, width: 'min-w-[260px]' },
  { key: 'notes', label: 'Notes', sortField: 'notes', defaultVisible: true, width: 'min-w-[220px]' },
  { key: 'project', label: 'Project', sortField: 'project', defaultVisible: true, width: 'w-[150px]' },
  { key: 'assignedTo', label: 'AssignedTo', sortField: 'assignedTo', defaultVisible: true, width: 'w-[130px]' },
  { key: 'assignedEmail', label: 'AssignedEmail', sortField: 'assignedEmail', defaultVisible: false, width: 'w-[180px]' },
  { key: 'waitingOn', label: 'WaitingOn', sortField: 'waitingOn', defaultVisible: true, width: 'w-[150px]' },
  { key: 'context', label: 'Context', sortField: 'context', defaultVisible: true, width: 'w-[105px]' },
  { key: 'url', label: 'URL', defaultVisible: true, width: 'w-[80px]' },
  { key: 'somedayMaybe', label: 'Someday/Maybe', sortField: 'somedayMaybe', defaultVisible: true, width: 'w-[115px]' },
  { key: 'status', label: 'Status', sortField: 'status', defaultVisible: true, width: 'w-[135px]' },
  { key: 'createdDate', label: 'Created date', sortField: 'createdDate', defaultVisible: true, width: 'w-[120px]' },
  { key: 'doneDate', label: 'Done Date', sortField: 'doneDate', defaultVisible: true, width: 'w-[120px]' },
  { key: 'recurrence', label: 'Repeat', sortField: 'recurrence', defaultVisible: true, width: 'w-[125px]' },
  { key: 'tags', label: 'Tags', defaultVisible: true, width: 'min-w-[140px]' },
];

export function TableView({
  tasks,
  settings,
  onEditTask,
  onQuickUpdate,
  onCreateTask,
}: TableViewProps) {
  const today = useMemo(() => getTodayISO(), []);
  const [sortField, setSortField] = useState<TaskSortField>('default');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [colMenuOpen, setColMenuOpen] = useState(false);
  const [visibleCols, setVisibleCols] = useState<Set<ColumnKey>>(
    () => new Set(COLUMNS.filter((c) => c.defaultVisible).map((c) => c.key))
  );

  const sortedTasks = useMemo(
    () => sortTasks(tasks, sortField, sortDirection),
    [tasks, sortField, sortDirection]
  );

  const handleSort = (field: TaskSortField) => {
    if (sortField === field) {
      setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  const toggleColumn = (key: ColumnKey) => {
    if (key === 'task') return; // Always keep Task title visible
    setVisibleCols((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const activeColumns = COLUMNS.filter((c) => visibleCols.has(c.key));

  return (
    <div className="space-y-3">
      {/* Table sub-toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          <span>
            Showing <span className="font-medium text-slate-900 dark:text-slate-100">{sortedTasks.length}</span> rows ·
            Sorted by{' '}
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {sortField === 'default'
                ? 'DueDate → DoDate → Area → 123 → Project'
                : `${COLUMNS.find((c) => c.sortField === sortField)?.label ?? sortField} (${sortDirection})`}
            </span>
          </span>
          {sortField !== 'default' && (
            <button
              type="button"
              onClick={() => {
                setSortField('default');
                setSortDirection('asc');
              }}
              className="text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline"
            >
              Reset order
            </button>
          )}
        </div>

        <div className="relative flex items-center gap-2">
          <button
            onClick={() => setColMenuOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <Columns3 className="h-3.5 w-3.5" />
            Columns ({activeColumns.length}/{COLUMNS.length})
          </button>

          {colMenuOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setColMenuOpen(false)} />
              <div className="absolute right-0 top-9 z-30 w-56 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-2 max-h-80 overflow-y-auto thin-scrollbar">
                <div className="flex items-center justify-between px-2 py-1 mb-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Visible Columns
                  </span>
                  <button
                    onClick={() => setVisibleCols(new Set(COLUMNS.map((c) => c.key)))}
                    className="text-[11px] text-teal-700 dark:text-teal-400 hover:underline"
                  >
                    Show all
                  </button>
                </div>
                {COLUMNS.map((col) => (
                  <label
                    key={col.key}
                    className="flex items-center gap-2 px-2 py-1.5 rounded text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={visibleCols.has(col.key)}
                      disabled={col.key === 'task'}
                      onChange={() => toggleColumn(col.key)}
                      className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    <span>{col.label}</span>
                  </label>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Scrollable spreadsheet grid */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto thin-scrollbar">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/90">
                {activeColumns.map((col) => {
                  const isSorted = col.sortField === sortField;
                  const isStickyDone = col.key === 'done';
                  const isStickyTask = col.key === 'task';
                  const stickyLeftClass = isStickyDone
                    ? 'sticky left-0 z-10 bg-slate-50 dark:bg-slate-900 border-r border-slate-200/80 dark:border-slate-800 text-center'
                    : isStickyTask
                      ? `sticky ${visibleCols.has('done') ? 'left-[58px]' : 'left-0'} z-10 bg-slate-50 dark:bg-slate-900 border-r border-slate-200/80 dark:border-slate-800`
                      : '';
                  return (
                    <th
                      key={col.key}
                      className={`px-3 py-2.5 font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap select-none ${col.width} ${stickyLeftClass}`}
                    >
                      {col.sortField ? (
                        <button
                          onClick={() => handleSort(col.sortField!)}
                          className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white transition-colors"
                        >
                          <span>{col.label}</span>
                          {isSorted ? (
                            sortDirection === 'asc' ? (
                              <ArrowUp className="h-3 w-3 text-teal-700 dark:text-teal-400" />
                            ) : (
                              <ArrowDown className="h-3 w-3 text-teal-700 dark:text-teal-400" />
                            )
                          ) : (
                            <ArrowUpDown className="h-3 w-3 text-slate-300 dark:text-slate-600" />
                          )}
                        </button>
                      ) : (
                        col.label
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {sortedTasks.length === 0 ? (
                <tr>
                  <td colSpan={activeColumns.length} className="px-6 py-14 text-center">
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                      No matching tasks
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
                      Try adjusting your sidebar filter or search query, or add a new task row.
                    </p>
                    <button
                      onClick={onCreateTask}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 rounded-md transition-colors"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      New Task
                    </button>
                  </td>
                </tr>
              ) : (
                sortedTasks.map((task) => {
                  const overdue = isOverdue(task, today);
                  const completed = isDone(task);
                  const priorityMeta = getPriorityMeta(task.priority, settings);
                  const safeUrl = getSafeHref(task.url);
                  const reopenStatus =
                    settings.statuses.find((s) => s.toLowerCase() === 'to do') ??
                    settings.statuses.find((s) => s.toLowerCase() !== 'done') ??
                    'To Do';

                  return (
                    <tr
                      key={task.id}
                      className="group hover:bg-slate-50/90 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      {activeColumns.map((col) => {
                        switch (col.key) {
                          case 'done':
                            return (
                              <td
                                key={col.key}
                                className="px-3 py-2 text-center sticky left-0 z-[1] bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800 border-r border-slate-100 dark:border-slate-800 transition-colors"
                              >
                                <input
                                  type="checkbox"
                                  checked={completed}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      void onQuickUpdate(task.id, {
                                        status: 'Done',
                                        doneDate: today,
                                      });
                                    } else {
                                      void onQuickUpdate(task.id, {
                                        status: reopenStatus,
                                        doneDate: '',
                                      });
                                    }
                                  }}
                                  aria-label={`Mark "${task.task}" as done`}
                                  className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-teal-700 focus:ring-teal-600 cursor-pointer accent-teal-700"
                                />
                              </td>
                            );
                          case 'doDate':
                            return (
                              <td key={col.key} className="px-3 py-2 whitespace-nowrap font-mono tabular-nums">
                                <input
                                  type="date"
                                  value={task.doDate}
                                  onChange={(e) => void onQuickUpdate(task.id, { doDate: e.target.value })}
                                  className="bg-transparent text-[11px] text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-teal-600 rounded px-1 py-0.5 cursor-pointer"
                                />
                              </td>
                            );
                          case 'dueDate':
                            return (
                              <td key={col.key} className="px-3 py-2 whitespace-nowrap font-mono tabular-nums">
                                <input
                                  type="date"
                                  value={task.dueDate}
                                  onChange={(e) => void onQuickUpdate(task.id, { dueDate: e.target.value })}
                                  className={`bg-transparent text-[11px] focus:outline-none focus:ring-1 focus:ring-teal-600 rounded px-1 py-0.5 cursor-pointer ${
                                    overdue
                                      ? 'text-rose-600 dark:text-rose-400 font-medium'
                                      : 'text-slate-700 dark:text-slate-300'
                                  }`}
                                />
                              </td>
                            );
                          case 'priority':
                            return (
                              <td key={col.key} className="px-3 py-2 whitespace-nowrap">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  maxLength={1}
                                  defaultValue={task.priority}
                                  key={`${task.id}-pri-${task.priority}`}
                                  placeholder="—"
                                  aria-label={`Priority (1, 2, or 3) for ${task.task}`}
                                  title={task.priority ? `${task.priority} — ${priorityMeta.label}` : 'Enter 1, 2, or 3'}
                                  onChange={(e) => {
                                    const raw = e.target.value.replace(/[^1-3]/g, '').slice(0, 1);
                                    e.target.value = raw;
                                  }}
                                  onBlur={(e) => {
                                    const raw = e.target.value.trim();
                                    const nextPri = (raw === '1' || raw === '2' || raw === '3' ? raw : '') as PriorityCode;
                                    if (nextPri !== task.priority) {
                                      void onQuickUpdate(task.id, { priority: nextPri });
                                    }
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') e.currentTarget.blur();
                                    else if (e.key === 'Escape') {
                                      e.currentTarget.value = task.priority;
                                      e.currentTarget.blur();
                                    }
                                  }}
                                  className={`w-9 text-center bg-transparent font-mono text-[11px] font-medium placeholder:text-slate-300 dark:placeholder:text-slate-600 focus:outline-none focus:ring-1 focus:ring-teal-600 focus:bg-white dark:focus:bg-slate-950 rounded px-1 py-0.5 ${priorityMeta.textClass}`}
                                />
                              </td>
                            );
                          case 'area':
                            return (
                              <td key={col.key} className="px-3 py-2 whitespace-nowrap text-slate-700 dark:text-slate-300">
                                {task.area || '—'}
                              </td>
                            );
                          case 'task':
                            return (
                              <td
                                key={col.key}
                                className={`px-3 py-2 sticky ${visibleCols.has('done') ? 'left-[58px]' : 'left-0'} z-[1] bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800 border-r border-slate-100 dark:border-slate-800 transition-colors`}
                              >
                                <button
                                  onClick={() => onEditTask(task)}
                                  className={`text-left font-medium hover:text-teal-700 dark:hover:text-teal-400 transition-colors leading-snug inline-flex items-center gap-1.5 ${
                                    completed
                                      ? 'line-through text-slate-400 dark:text-slate-500'
                                      : 'text-slate-900 dark:text-slate-100'
                                  }`}
                                >
                                  <span>{task.task}</span>
                                  {task.recurrence && task.recurrence !== 'none' && (
                                    <Repeat
                                      className="h-3 w-3 text-teal-600 dark:text-teal-400 shrink-0"
                                      aria-label={`Repeats ${formatRecurrenceLabel(task.recurrence, task.recurrenceInterval, task.recurrenceDays)}`}
                                    />
                                  )}
                                </button>
                              </td>
                            );
                          case 'notes':
                            return (
                              <td key={col.key} className="px-3 py-2 max-w-[280px]">
                                <input
                                  type="text"
                                  defaultValue={task.notes}
                                  key={`${task.id}-${task.notes}`}
                                  placeholder="Add note..."
                                  onBlur={(e) => {
                                    const nextVal = e.target.value.trim();
                                    if (nextVal !== task.notes) {
                                      void onQuickUpdate(task.id, { notes: nextVal });
                                    }
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.currentTarget.blur();
                                    } else if (e.key === 'Escape') {
                                      e.currentTarget.value = task.notes;
                                      e.currentTarget.blur();
                                    }
                                  }}
                                  title={task.notes}
                                  className="w-full bg-transparent text-xs text-slate-600 dark:text-slate-300 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-teal-600 rounded px-1.5 py-0.5 truncate focus:bg-white dark:focus:bg-slate-950"
                                />
                              </td>
                            );
                          case 'project':
                            return (
                              <td key={col.key} className="px-3 py-2 whitespace-nowrap text-slate-700 dark:text-slate-300">
                                {task.project || '—'}
                              </td>
                            );
                          case 'assignedTo':
                            return (
                              <td key={col.key} className="px-3 py-2 whitespace-nowrap text-slate-700 dark:text-slate-300">
                                {task.assignedTo || '—'}
                              </td>
                            );
                          case 'assignedEmail':
                            return (
                              <td key={col.key} className="px-3 py-2 whitespace-nowrap text-slate-500 dark:text-slate-400">
                                {task.assignedEmail || '—'}
                              </td>
                            );
                          case 'waitingOn':
                            return (
                              <td
                                key={col.key}
                                className={`px-3 py-2 whitespace-nowrap ${
                                  task.waitingOn
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-slate-400 dark:text-slate-500'
                                }`}
                              >
                                {task.waitingOn || '—'}
                              </td>
                            );
                          case 'context':
                            return (
                              <td key={col.key} className="px-3 py-2 whitespace-nowrap text-slate-600 dark:text-slate-400">
                                {task.context || '—'}
                              </td>
                            );
                          case 'url':
                            return (
                              <td key={col.key} className="px-3 py-2 whitespace-nowrap">
                                {safeUrl ? (
                                  <a
                                    href={safeUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline"
                                  >
                                    Link
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                            );
                          case 'somedayMaybe':
                            return (
                              <td key={col.key} className="px-3 py-2 text-center whitespace-nowrap">
                                <input
                                  type="checkbox"
                                  checked={task.somedayMaybe === 'yes'}
                                  onChange={(e) =>
                                    void onQuickUpdate(task.id, {
                                      somedayMaybe: e.target.checked ? 'yes' : 'no',
                                    })
                                  }
                                  aria-label={`Someday/Maybe for "${task.task}"`}
                                  className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-teal-700 focus:ring-teal-600 cursor-pointer accent-teal-700"
                                />
                              </td>
                            );
                          case 'status':
                            return (
                              <td key={col.key} className="px-3 py-2 whitespace-nowrap">
                                <select
                                  value={task.status}
                                  onChange={(e) => void onQuickUpdate(task.id, { status: e.target.value })}
                                  className="bg-transparent text-[11px] font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-teal-600 rounded px-1 py-0.5 cursor-pointer"
                                >
                                  {settings.statuses.map((s) => (
                                    <option key={s} value={s}>
                                      {s}
                                    </option>
                                  ))}
                                </select>
                              </td>
                            );
                          case 'createdDate':
                            return (
                              <td key={col.key} className="px-3 py-2 whitespace-nowrap font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                                {task.createdDate || '—'}
                              </td>
                            );
                          case 'doneDate':
                            return (
                              <td key={col.key} className="px-3 py-2 whitespace-nowrap font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                                {task.doneDate || '—'}
                              </td>
                            );
                          case 'recurrence':
                            return (
                              <td key={col.key} className="px-3 py-2 whitespace-nowrap">
                                <select
                                  value={task.recurrence || 'none'}
                                  onChange={(e) => {
                                    const next = e.target.value as RecurrenceFrequency;
                                    void onQuickUpdate(task.id, {
                                      recurrence: next,
                                      recurrenceInterval: next === 'none' ? 1 : (task.recurrenceInterval || 1),
                                      recurrenceEndDate: next === 'none' ? '' : (task.recurrenceEndDate || ''),
                                      recurrenceDays:
                                        next === 'weekly' || next === 'biweekly' ? (task.recurrenceDays || []) : [],
                                    });
                                  }}
                                  aria-label={`Repeat schedule for ${task.task}`}
                                  className={`bg-transparent text-[11px] focus:outline-none focus:ring-1 focus:ring-teal-600 rounded px-1 py-0.5 cursor-pointer ${
                                    task.recurrence && task.recurrence !== 'none'
                                      ? 'text-teal-700 dark:text-teal-400 font-medium'
                                      : 'text-slate-400 dark:text-slate-500'
                                  }`}
                                >
                                  {RECURRENCE_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.value === 'none'
                                        ? '—'
                                        : formatRecurrenceLabel(
                                            opt.value,
                                            opt.value === task.recurrence ? task.recurrenceInterval : 1,
                                            opt.value === task.recurrence ? task.recurrenceDays : []
                                          )}
                                    </option>
                                  ))}
                                </select>
                              </td>
                            );
                          case 'tags':
                            return (
                              <td key={col.key} className="px-3 py-2 whitespace-nowrap">
                                {task.tags.length > 0 ? (
                                  <span className="inline-flex items-center gap-1.5 text-[11px]">
                                    {task.tags.map((tag) => (
                                      <span key={tag} className={getTagTextColor(tag, settings)}>
                                        #{tag}
                                      </span>
                                    ))}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                            );
                          default:
                            return null;
                        }
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
