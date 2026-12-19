import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ExternalLink, GripVertical, Plus, Repeat } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { TaskItem, WorkspaceSettings } from '../types/task.ts';
import { formatRecurrenceLabel } from '../utils/recurrence.ts';
import {
  formatShortDate,
  getPriorityMeta,
  getSafeHref,
  getTagTextColor,
  getTodayISO,
  isOverdue,
} from '../utils/taskFilters.ts';

interface KanbanViewProps {
  tasks: TaskItem[];
  allTasks: TaskItem[];
  settings: WorkspaceSettings;
  onEditTask: (task: TaskItem) => void;
  onQuickAddInStatus: (status: string) => void;
  onReorderTasks: (updates: Array<{ id: string; status: string; order: number }>) => Promise<void>;
}

interface TaskCardContentProps {
  task: TaskItem;
  settings: WorkspaceSettings;
  today: string;
  isDragging?: boolean;
  onEdit?: () => void;
}

function TaskCardContent({ task, settings, today, isDragging, onEdit }: TaskCardContentProps) {
  const priorityMeta = getPriorityMeta(task.priority, settings);
  const overdue = isOverdue(task, today);
  const safeUrl = getSafeHref(task.url);

  return (
    <div
      onClick={onEdit}
      className={`group rounded-lg border bg-white dark:bg-slate-900 p-3.5 transition-all cursor-pointer ${
        isDragging
          ? 'border-teal-600 shadow-lg opacity-95 rotate-[0.5deg]'
          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
      }`}
    >
      {/* Quiet 1-line metadata kicker (zero pill clutter) */}
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-1.5 text-[11px] font-medium min-w-0 truncate">
          {task.priority && (
            <span className={`font-mono ${priorityMeta.textClass} shrink-0`}>
              P{task.priority} {priorityMeta.label}
            </span>
          )}
          {task.priority && task.area && (
            <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
              ·
            </span>
          )}
          {task.area && (
            <span className="text-slate-500 dark:text-slate-400 truncate">{task.area}</span>
          )}
        </div>
        <GripVertical className="h-3.5 w-3.5 text-slate-300 dark:text-slate-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
      </div>

      {/* Primary Task title */}
      <h3 className="text-[13.5px] font-medium leading-snug text-slate-900 dark:text-slate-100 mb-2">
        {task.task}
      </h3>

      {/* Optional compact note preview */}
      {task.notes && (
        <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mb-2.5 leading-relaxed">
          {task.notes}
        </p>
      )}

      {/* Unboxed project / context / tag line */}
      {(task.project || task.waitingOn || task.tags.length > 0) && (
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 mb-2.5">
          {task.project && <span className="font-medium text-slate-700 dark:text-slate-300">{task.project}</span>}
          {task.project && task.waitingOn && <span aria-hidden="true">·</span>}
          {task.waitingOn && (
            <span className="text-amber-700 dark:text-amber-400">Waiting: {task.waitingOn}</span>
          )}
          {task.tags.map((tag) => (
            <span key={tag} className={`${getTagTextColor(tag, settings)}`}>
              #{tag}
            </span>
          ))}
        </div>
      )}

      {/* Bottom meta row: dates, assignee, url */}
      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-[11px] text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-2 min-w-0 font-mono tabular-nums">
          {task.dueDate ? (
            <span className={overdue ? 'text-rose-600 dark:text-rose-400 font-medium' : ''}>
              Due {formatShortDate(task.dueDate)}
            </span>
          ) : task.doDate ? (
            <span>Do {formatShortDate(task.doDate)}</span>
          ) : (
            <span className="text-slate-400 dark:text-slate-500">
              {task.somedayMaybe === 'yes' ? 'Someday' : 'Unscheduled'}
            </span>
          )}
          {task.recurrence && task.recurrence !== 'none' && (
            <span
              className="inline-flex items-center gap-0.5 text-teal-700 dark:text-teal-400 font-sans shrink-0"
              title={`Repeats ${formatRecurrenceLabel(task.recurrence, task.recurrenceInterval, task.recurrenceDays)}`}
            >
              <Repeat className="h-3 w-3" />
              {formatRecurrenceLabel(task.recurrence, task.recurrenceInterval, task.recurrenceDays)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {task.assignedTo && (
            <span className="truncate max-w-[100px] text-slate-600 dark:text-slate-300">
              {task.assignedTo}
            </span>
          )}
          {safeUrl && (
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="text-slate-400 hover:text-teal-700 dark:hover:text-teal-400 transition-colors"
              title={safeUrl}
              aria-label="Open task link"
            >
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

interface SortableTaskCardProps {
  task: TaskItem;
  settings: WorkspaceSettings;
  today: string;
  onEdit: (task: TaskItem) => void;
}

function SortableTaskCard({ task, settings, today, onEdit }: SortableTaskCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    data: { type: 'task', task },
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.35 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners} className="touch-manipulation">
      <TaskCardContent
        task={task}
        settings={settings}
        today={today}
        onEdit={() => onEdit(task)}
      />
    </div>
  );
}

interface KanbanColumnProps {
  status: string;
  tasks: TaskItem[];
  settings: WorkspaceSettings;
  today: string;
  onEditTask: (task: TaskItem) => void;
  onQuickAdd: () => void;
}

function KanbanColumn({ status, tasks, settings, today, onEditTask, onQuickAdd }: KanbanColumnProps) {
  const { setNodeRef, isOver } = useDroppable({
    id: `column:${status}`,
    data: { type: 'column', status },
  });

  return (
    <section
      ref={setNodeRef}
      aria-label={`${status} column`}
      className={`flex flex-col w-[288px] sm:w-[300px] shrink-0 rounded-lg transition-colors max-h-[calc(100vh-148px)] ${
        isOver
          ? 'bg-teal-50/70 dark:bg-teal-950/30 ring-1 ring-teal-500/50'
          : 'bg-slate-100/70 dark:bg-slate-900/50'
      }`}
    >
      {/* Column header */}
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-200/70 dark:border-slate-800/80 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-[13px] font-semibold text-slate-800 dark:text-slate-100 truncate">
            {status}
          </h2>
          <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            {tasks.length}
          </span>
        </div>
        <button
          onClick={onQuickAdd}
          className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
          aria-label={`Add task to ${status}`}
          title={`Add task to ${status}`}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Cards list */}
      <div className="flex-1 overflow-y-auto thin-scrollbar p-2.5 space-y-2.5 min-h-[120px]">
        <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          {tasks.length === 0 ? (
            <div className="flex items-center justify-center h-24 rounded-md border border-dashed border-slate-300/80 dark:border-slate-700/70 text-xs text-slate-400 dark:text-slate-500">
              Drop tasks here
            </div>
          ) : (
            tasks.map((task) => (
              <SortableTaskCard
                key={task.id}
                task={task}
                settings={settings}
                today={today}
                onEdit={onEditTask}
              />
            ))
          )}
        </SortableContext>
      </div>

      {/* Bottom add button */}
      <div className="p-2 pt-0 shrink-0">
        <button
          onClick={onQuickAdd}
          className="w-full flex items-center gap-1.5 px-2.5 py-2 rounded-md text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800/70 transition-colors"
        >
          <Plus className="h-3.5 w-3.5" />
          Add task
        </button>
      </div>
    </section>
  );
}

export function KanbanView({
  tasks,
  allTasks,
  settings,
  onEditTask,
  onQuickAddInStatus,
  onReorderTasks,
}: KanbanViewProps) {
  const today = useMemo(() => getTodayISO(), []);
  const [activeTask, setActiveTask] = useState<TaskItem | null>(null);
  const [tempColumns, setTempColumns] = useState<Record<string, TaskItem[]> | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  // Build ordered columns from filtered tasks
  const columns = useMemo(() => {
    if (tempColumns) return tempColumns;
    const map: Record<string, TaskItem[]> = {};
    for (const status of settings.statuses) map[status] = [];
    for (const t of tasks) {
      if (!map[t.status]) map[t.status] = [];
      map[t.status].push(t);
    }
    for (const status of Object.keys(map)) {
      map[status].sort((a, b) => a.order - b.order);
    }
    return map;
  }, [tasks, settings.statuses, tempColumns]);

  const allStatuses = useMemo(() => {
    const extra = Object.keys(columns).filter((s) => !settings.statuses.includes(s));
    return [...settings.statuses, ...extra];
  }, [settings.statuses, columns]);

  const findColumnForId = (id: string, cols: Record<string, TaskItem[]>): string | null => {
    if (id.startsWith('column:')) return id.slice('column:'.length);
    for (const [status, list] of Object.entries(cols)) {
      if (list.some((t) => t.id === id)) return status;
    }
    return null;
  };

  const handleDragStart = (event: DragStartEvent) => {
    const taskId = String(event.active.id);
    const found = tasks.find((t) => t.id === taskId) || allTasks.find((t) => t.id === taskId) || null;
    setActiveTask(found);
    // Snapshot mutable copy of columns during active drag
    const copy: Record<string, TaskItem[]> = {};
    for (const [k, v] of Object.entries(columns)) {
      copy[k] = [...v];
    }
    setTempColumns(copy);
  };

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event;
    if (!over || !tempColumns) return;
    const activeId = String(active.id);
    const overId = String(over.id);

    const sourceCol = findColumnForId(activeId, tempColumns);
    const targetCol = findColumnForId(overId, tempColumns);
    if (!sourceCol || !targetCol || sourceCol === targetCol) return;

    setTempColumns((prev) => {
      if (!prev) return prev;
      const sourceItems = [...(prev[sourceCol] || [])];
      const targetItems = [...(prev[targetCol] || [])];
      const activeIdx = sourceItems.findIndex((t) => t.id === activeId);
      if (activeIdx === -1) return prev;

      const [moved] = sourceItems.splice(activeIdx, 1);
      const updated = { ...moved, status: targetCol };
      const overIdx = overId.startsWith('column:')
        ? targetItems.length
        : targetItems.findIndex((t) => t.id === overId);

      const insertAt = overIdx === -1 ? targetItems.length : overIdx;
      targetItems.splice(insertAt, 0, updated);

      return {
        ...prev,
        [sourceCol]: sourceItems,
        [targetCol]: targetItems,
      };
    });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    const activeId = String(active.id);
    const currentCols = tempColumns;

    setActiveTask(null);
    setTempColumns(null);

    if (!over || !currentCols) return;
    const overId = String(over.id);
    const col = findColumnForId(activeId, currentCols);
    const targetCol = findColumnForId(overId, currentCols) ?? col;
    if (!col || !targetCol) return;

    const finalList = [...(currentCols[targetCol] || [])];
    if (col === targetCol && !overId.startsWith('column:') && activeId !== overId) {
      const oldIdx = finalList.findIndex((t) => t.id === activeId);
      const newIdx = finalList.findIndex((t) => t.id === overId);
      if (oldIdx !== -1 && newIdx !== -1) {
        const reordered = arrayMove(finalList, oldIdx, newIdx);
        const updates = reordered.map((t, i) => ({ id: t.id, status: targetCol, order: i }));
        void onReorderTasks(updates);
        return;
      }
    }

    const updates: Array<{ id: string; status: string; order: number }> = [];
    for (const [status, list] of Object.entries(currentCols)) {
      list.forEach((t, i) => {
        updates.push({ id: t.id, status, order: i });
      });
    }
    if (updates.length > 0) {
      void onReorderTasks(updates);
    }
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={() => {
        setActiveTask(null);
        setTempColumns(null);
      }}
    >
      <div className="flex gap-4 overflow-x-auto thin-scrollbar pb-4 items-start">
        {allStatuses.map((status) => (
          <KanbanColumn
            key={status}
            status={status}
            tasks={columns[status] || []}
            settings={settings}
            today={today}
            onEditTask={onEditTask}
            onQuickAdd={() => onQuickAddInStatus(status)}
          />
        ))}
      </div>

      <DragOverlay>
        {activeTask ? (
          <div className="w-[292px] rotate-1">
            <TaskCardContent task={activeTask} settings={settings} today={today} isDragging />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
