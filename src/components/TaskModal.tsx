import { ExternalLink, Repeat, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  RECURRENCE_OPTIONS,
  WEEKDAY_OPTIONS,
  type PriorityCode,
  type RecurrenceFrequency,
  type SomedayValue,
  type TaskItem,
  type WorkspaceSettings,
} from '../types/task.ts';
import { AutoGrowTextarea } from './AutoGrowTextarea.tsx';
import { computeNextOccurrenceDates, formatRecurrenceLabel } from '../utils/recurrence.ts';
import { formatShortDate, getSafeHref, getTodayISO } from '../utils/taskFilters.ts';

interface TaskModalProps {
  open: boolean;
  editingTask: TaskItem | null;
  defaultValues?: Partial<TaskItem>;
  settings: WorkspaceSettings;
  projects: string[];
  onClose: () => void;
  onSave: (payload: Partial<TaskItem>, editingId?: string) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}

export function TaskModal({
  open,
  editingTask,
  defaultValues,
  settings,
  projects,
  onClose,
  onSave,
  onDelete,
}: TaskModalProps) {
  const titleRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const [task, setTask] = useState('');
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState('To Do');
  const [priority, setPriority] = useState<PriorityCode>('');
  const [doDate, setDoDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [area, setArea] = useState('');
  const [project, setProject] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [assignedEmail, setAssignedEmail] = useState('');
  const [waitingOn, setWaitingOn] = useState('');
  const [context, setContext] = useState('');
  const [url, setUrl] = useState('');
  const [somedayMaybe, setSomedayMaybe] = useState<SomedayValue>('no');
  const [createdDate, setCreatedDate] = useState(getTodayISO());
  const [doneDate, setDoneDate] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [customTagInput, setCustomTagInput] = useState('');
  const [recurrence, setRecurrence] = useState<RecurrenceFrequency>('none');
  const [recurrenceInterval, setRecurrenceInterval] = useState(1);
  const [recurrenceEndDate, setRecurrenceEndDate] = useState('');
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>([]);

  useEffect(() => {
    if (!open) return;
    setError('');
    setCustomTagInput('');
    if (editingTask) {
      setTask(editingTask.task);
      setNotes(editingTask.notes);
      setStatus(editingTask.status);
      setPriority(editingTask.priority);
      setDoDate(editingTask.doDate);
      setDueDate(editingTask.dueDate);
      setArea(editingTask.area);
      setProject(editingTask.project);
      setAssignedTo(editingTask.assignedTo);
      setAssignedEmail(editingTask.assignedEmail);
      setWaitingOn(editingTask.waitingOn);
      setContext(editingTask.context);
      setUrl(editingTask.url);
      setSomedayMaybe(editingTask.somedayMaybe);
      setCreatedDate(editingTask.createdDate || getTodayISO());
      setDoneDate(editingTask.doneDate);
      setTags(editingTask.tags);
      setRecurrence(editingTask.recurrence ?? 'none');
      setRecurrenceInterval(editingTask.recurrenceInterval ?? 1);
      setRecurrenceEndDate(editingTask.recurrenceEndDate ?? '');
      setRecurrenceDays(editingTask.recurrenceDays ?? []);
    } else {
      setTask(defaultValues?.task ?? '');
      setNotes(defaultValues?.notes ?? '');
      const defaultTodoStatus =
        settings.statuses.find((s) => s.toLowerCase() === 'to do') ?? settings.statuses[0] ?? 'To Do';
      setStatus(defaultValues?.status ?? defaultTodoStatus);
      setPriority(defaultValues?.priority ?? '');
      setDoDate(defaultValues?.doDate ?? '');
      setDueDate(defaultValues?.dueDate ?? '');
      setArea(defaultValues?.area ?? '');
      setProject(defaultValues?.project ?? '');
      setAssignedTo(defaultValues?.assignedTo ?? settings.defaultAssignee);
      setAssignedEmail(defaultValues?.assignedEmail ?? settings.defaultEmail);
      setWaitingOn(defaultValues?.waitingOn ?? '');
      setContext(defaultValues?.context ?? '');
      setUrl(defaultValues?.url ?? '');
      setSomedayMaybe(defaultValues?.somedayMaybe ?? 'no');
      setCreatedDate(getTodayISO());
      setDoneDate('');
      setTags(defaultValues?.tags ?? []);
      setRecurrence(defaultValues?.recurrence ?? 'none');
      setRecurrenceInterval(defaultValues?.recurrenceInterval ?? 1);
      setRecurrenceEndDate(defaultValues?.recurrenceEndDate ?? '');
      setRecurrenceDays(defaultValues?.recurrenceDays ?? []);
    }
    requestAnimationFrame(() => titleRef.current?.focus());
  }, [open, editingTask, defaultValues, settings]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        void handleSubmit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!open) return null;

  const toggleTag = (name: string) => {
    setTags((prev) => (prev.includes(name) ? prev.filter((t) => t !== name) : [...prev, name]));
  };

  const handleAddCustomTag = () => {
    const clean = customTagInput.trim();
    if (!clean) return;
    if (!tags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      setTags((prev) => [...prev, clean]);
    }
    setCustomTagInput('');
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!task.trim()) {
      setError('Please enter a task title.');
      titleRef.current?.focus();
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(
        {
          task: task.trim(),
          notes: notes.trim(),
          status,
          priority,
          doDate,
          dueDate,
          area: area.trim(),
          project: project.trim(),
          assignedTo: assignedTo.trim(),
          assignedEmail: assignedEmail.trim(),
          waitingOn: waitingOn.trim(),
          context: context.trim(),
          url: url.trim(),
          somedayMaybe,
          createdDate,
          doneDate,
          tags,
          recurrence,
          recurrenceInterval: recurrence === 'none' ? 1 : Math.max(1, recurrenceInterval),
          recurrenceEndDate: recurrence === 'none' ? '' : recurrenceEndDate,
          recurrenceDays:
            recurrence === 'weekly' || recurrence === 'biweekly' ? recurrenceDays : [],
        },
        editingTask?.id
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save task.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingTask || !onDelete) return;
    setDeleting(true);
    try {
      await onDelete(editingTask.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete task.');
      setDeleting(false);
    }
  };

  const safeExternalUrl = getSafeHref(url);
  const inputClass =
    'w-full px-3 py-2 text-sm rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/40 focus:border-teal-600 transition-colors';
  const labelClass = 'block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1';

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={editingTask ? 'Edit task' : 'Create new task'}
        className="relative z-10 w-full max-w-xl bg-white dark:bg-slate-900 h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
              {editingTask ? 'Edit Task' : 'New Task'}
            </h2>
            {editingTask && (
              <span className="font-mono text-xs text-slate-400 dark:text-slate-500">
                {editingTask.id}
              </span>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto thin-scrollbar px-6 py-5 space-y-5">
          {error && (
            <div className="px-3 py-2 rounded-md border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Task title */}
          <div>
            <label htmlFor="task-title" className={labelClass}>
              Task <span className="text-rose-600">*</span>
            </label>
            <input
              ref={titleRef}
              id="task-title"
              type="text"
              value={task}
              onChange={(e) => setTask(e.target.value)}
              placeholder="What needs to be done?"
              className={`${inputClass} font-medium`}
            />
          </div>

          {/* Notes */}
          <div>
            <label htmlFor="task-notes" className={labelClass}>
              Notes
            </label>
            <AutoGrowTextarea
              id="task-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Context, agenda points, or links..."
              className={`${inputClass} leading-relaxed`}
            />
          </div>

          {/* Status, Priority (123), Someday/Maybe */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 items-end">
            <div>
              <label htmlFor="task-status" className={labelClass}>
                Status
              </label>
              <select
                id="task-status"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className={inputClass}
              >
                {settings.statuses.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <span className={labelClass}>123 (Priority)</span>
              <div className="grid grid-cols-4 gap-1" role="group" aria-label="123 Priority">
                <button
                  type="button"
                  aria-pressed={priority === ''}
                  onClick={() => setPriority('')}
                  className={`py-2 text-xs font-medium rounded-md border transition-colors ${
                    priority === ''
                      ? 'bg-slate-800 text-white border-slate-800 dark:bg-slate-200 dark:text-slate-900 dark:border-slate-200'
                      : 'bg-white dark:bg-slate-950 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                  }`}
                  title="None"
                >
                  —
                </button>
                {settings.priorityLabels.map((p) => {
                  const active = priority === p.code;
                  return (
                    <button
                      key={p.code}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setPriority(active ? '' : (p.code as PriorityCode))}
                      title={p.label}
                      className={`py-2 text-xs font-mono font-semibold rounded-md border transition-colors ${
                        active
                          ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-600 dark:border-teal-600'
                          : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-teal-500/60'
                      }`}
                    >
                      {p.code}
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="flex items-center gap-2.5 h-[38px] px-3 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 cursor-pointer hover:border-slate-300 dark:hover:border-slate-600 transition-colors">
              <input
                id="task-someday"
                type="checkbox"
                checked={somedayMaybe === 'yes'}
                onChange={(e) => setSomedayMaybe(e.target.checked ? 'yes' : 'no')}
                className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-teal-700 focus:ring-teal-600 accent-teal-700"
              />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                Someday/Maybe
              </span>
            </label>
          </div>

          {/* DoDate & DueDate */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="task-dodate" className={labelClass}>
                DoDate
              </label>
              <input
                id="task-dodate"
                type="date"
                value={doDate}
                onChange={(e) => setDoDate(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="task-duedate" className={labelClass}>
                DueDate
              </label>
              <input
                id="task-duedate"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>

          {/* Recurring Task Schedule */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="task-recurrence" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                <Repeat className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                Repeat
              </label>
              {recurrence !== 'none' && (
                <span className="text-[11px] font-medium text-teal-700 dark:text-teal-400">
                  {formatRecurrenceLabel(recurrence, recurrenceInterval, recurrenceDays)}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className={recurrence === 'none' ? 'sm:col-span-3' : recurrence === 'weekdays' || recurrence === 'biweekly' ? 'sm:col-span-2' : ''}>
                <select
                  id="task-recurrence"
                  value={recurrence}
                  onChange={(e) => {
                    const next = e.target.value as RecurrenceFrequency;
                    setRecurrence(next);
                    if (next === 'biweekly' || next === 'weekdays') setRecurrenceInterval(1);
                    if (next !== 'weekly' && next !== 'biweekly') setRecurrenceDays([]);
                  }}
                  className={`${inputClass} py-1.5 text-xs`}
                >
                  {RECURRENCE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {recurrence !== 'none' && recurrence !== 'weekdays' && recurrence !== 'biweekly' && (
                <div>
                  <input
                    id="task-recurrence-interval"
                    type="number"
                    min={1}
                    max={365}
                    value={recurrenceInterval}
                    onChange={(e) => setRecurrenceInterval(Math.max(1, Math.min(365, Number(e.target.value) || 1)))}
                    aria-label="Repeat every N"
                    title={`Every N ${RECURRENCE_OPTIONS.find((o) => o.value === recurrence)?.unit ?? 'period'}(s)`}
                    className={`${inputClass} py-1.5 text-xs font-mono`}
                  />
                </div>
              )}

              {recurrence !== 'none' && (
                <div>
                  <input
                    id="task-recurrence-end"
                    type="date"
                    value={recurrenceEndDate}
                    onChange={(e) => setRecurrenceEndDate(e.target.value)}
                    aria-label="End repeat date"
                    title="Optional end date"
                    placeholder="End date"
                    className={`${inputClass} py-1.5 text-xs font-mono`}
                  />
                </div>
              )}
            </div>

            {(recurrence === 'weekly' || recurrence === 'biweekly') && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">
                    Repeat on day(s) of the week
                  </span>
                  {recurrenceDays.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setRecurrenceDays([])}
                      className="text-[10.5px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      Clear (by date)
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-7 gap-1.5" role="group" aria-label="Days of the week">
                  {WEEKDAY_OPTIONS.map((day) => {
                    const active = recurrenceDays.includes(day.value);
                    return (
                      <button
                        key={day.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setRecurrenceDays((prev) =>
                            prev.includes(day.value)
                              ? prev.filter((d) => d !== day.value)
                              : [...prev, day.value].sort((a, b) => a - b)
                          )
                        }
                        className={`py-1.5 text-[11px] font-medium rounded-md border transition-colors ${
                          active
                            ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-600 dark:border-teal-600'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-teal-500/60'
                        }`}
                      >
                        {day.label}
                      </button>
                    );
                  })}
                </div>
                {recurrenceDays.length === 0 && (
                  <p className="text-[10.5px] text-slate-400">
                    Optional — leave unselected to repeat by calendar date.
                  </p>
                )}
              </div>
            )}

            {recurrence !== 'none' && (() => {
              const preview = computeNextOccurrenceDates(
                { doDate, dueDate, recurrence, recurrenceInterval, recurrenceEndDate, recurrenceDays },
                getTodayISO()
              );
              const targetISO = preview?.dueDate || preview?.doDate || '';
              const weekdayStr = targetISO
                ? (() => {
                    const [y, m, d] = targetISO.split('-').map(Number);
                    const dt = new Date(y, (m || 1) - 1, d || 1);
                    return Number.isNaN(dt.getTime())
                      ? ''
                      : dt.toLocaleDateString('en-US', { weekday: 'short' }) + ', ';
                  })()
                : '';
              return (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {preview
                    ? `Completing this task automatically creates the next copy${
                        preview.dueDate
                          ? ` (due ${weekdayStr}${formatShortDate(preview.dueDate)})`
                          : preview.doDate
                            ? ` (scheduled ${weekdayStr}${formatShortDate(preview.doDate)})`
                            : ''
                      }${recurrenceEndDate ? ` until ${formatShortDate(recurrenceEndDate)}` : ''}.`
                    : 'Next occurrence would be after the selected end date, so no new task will be created.'}
                </p>
              );
            })()}
          </div>

          {/* Area, Project, Context */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label htmlFor="task-area" className={labelClass}>
                Area
              </label>
              <input
                id="task-area"
                list="area-options"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="Chair, Advising..."
                className={inputClass}
              />
              <datalist id="area-options">
                {settings.areas.map((a) => (
                  <option key={a} value={a} />
                ))}
              </datalist>
            </div>
            <div>
              <label htmlFor="task-project" className={labelClass}>
                Project
              </label>
              <input
                id="task-project"
                list="project-options"
                value={project}
                onChange={(e) => setProject(e.target.value)}
                placeholder="Spring Scheduling"
                className={inputClass}
              />
              <datalist id="project-options">
                {projects.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>
            <div>
              <label htmlFor="task-context" className={labelClass}>
                Context
              </label>
              <input
                id="task-context"
                list="context-options"
                value={context}
                onChange={(e) => setContext(e.target.value)}
                placeholder="@Office"
                className={inputClass}
              />
              <datalist id="context-options">
                {settings.contexts.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
          </div>

          {/* AssignedTo, AssignedEmail */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="task-assigned" className={labelClass}>
                AssignedTo
              </label>
              <input
                id="task-assigned"
                type="text"
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                placeholder="Dr. Stross or TA"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="task-email" className={labelClass}>
                AssignedEmail
              </label>
              <input
                id="task-email"
                type="email"
                value={assignedEmail}
                onChange={(e) => setAssignedEmail(e.target.value)}
                placeholder="name@seu.edu"
                className={inputClass}
              />
            </div>
          </div>

          {/* WaitingOn & URL */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="task-waiting" className={labelClass}>
                WaitingOn
              </label>
              <input
                id="task-waiting"
                type="text"
                value={waitingOn}
                onChange={(e) => setWaitingOn(e.target.value)}
                placeholder="Person or department"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="task-url" className={labelClass}>
                URL
              </label>
              <div className="flex gap-1.5">
                <input
                  id="task-url"
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://..."
                  className={inputClass}
                />
                {safeExternalUrl && (
                  <a
                    href={safeExternalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    title="Open URL"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                )}
              </div>
            </div>
          </div>

          {/* Tags */}
          <div>
            <label className={labelClass}>Tags</label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {Array.from(new Set([...settings.tags.map((t) => t.name), ...tags])).map((tagName) => {
                const active = tags.includes(tagName);
                return (
                  <button
                    type="button"
                    key={tagName}
                    onClick={() => toggleTag(tagName)}
                    className={`px-2.5 py-1 text-xs rounded-md border transition-colors ${
                      active
                        ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-600 dark:border-teal-600'
                        : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    {tagName}
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={customTagInput}
                onChange={(e) => setCustomTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomTag();
                  }
                }}
                placeholder="Add custom tag..."
                className={`${inputClass} py-1.5 text-xs`}
              />
              <button
                type="button"
                onClick={handleAddCustomTag}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Add Tag
              </button>
            </div>
          </div>

          {/* Created date & Done Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div>
              <label htmlFor="task-created" className={labelClass}>
                Created date
              </label>
              <input
                id="task-created"
                type="date"
                value={createdDate}
                onChange={(e) => setCreatedDate(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="task-done" className={labelClass}>
                Done Date
              </label>
              <input
                id="task-done"
                type="date"
                value={doneDate}
                onChange={(e) => setDoneDate(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>
        </form>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 flex items-center justify-between gap-3 shrink-0">
          <div>
            {editingTask && onDelete && (
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md transition-colors disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <span className="hidden sm:inline font-mono text-[11px] text-slate-400">
              Ctrl/⌘+Enter
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={saving}
              className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-700 rounded-md transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {saving ? 'Saving...' : editingTask ? 'Save Changes' : 'Create Task'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
