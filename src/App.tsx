import {
  Calendar,
  Inbox,
  Kanban,
  Keyboard,
  LayoutDashboard,
  Menu,
  Plus,
  Search,
  Table2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnalyticsView } from './components/AnalyticsView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { KanbanView } from './components/KanbanView.tsx';
import { ProjectsView } from './components/ProjectsView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { ShortcutsModal } from './components/ShortcutsModal.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { TableView } from './components/TableView.tsx';
import { TaskModal } from './components/TaskModal.tsx';
import { TimeBlocksView } from './components/TimeBlocksView.tsx';
import {
  DEFAULT_FILTER_AREAS,
  DEFAULT_SETTINGS,
  type ActiveFilter,
  type AppView,
  type ProjectItem,
  type SidebarFilterId,
  type TaskItem,
  type TimeBlockItem,
  type WorkbookMeta,
  type WorkbookPayload,
  type WorkspaceSettings,
} from './types/task.ts';
import {
  FILTER_LABELS,
  addDaysISO,
  computeAreaCounts,
  computeFilterCounts,
  filterTasks,
  formatShortDate,
  getTodayISO,
  getTomorrowISO,
  isDone,
} from './utils/taskFilters.ts';

function isTypingElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}

export default function App() {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [projectItems, setProjectItems] = useState<ProjectItem[]>([]);
  const [timeBlocks, setTimeBlocks] = useState<TimeBlockItem[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [settings, setSettings] = useState<WorkspaceSettings>(DEFAULT_SETTINGS);
  const [meta, setMeta] = useState<WorkbookMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [activeView, setActiveView] = useState<AppView>('dashboard');
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>({
    id: 'inbox',
    search: '',
    tagFilter: '',
    dateFilterByDo: true,
    dateFilterByDue: true,
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('sheetboard-theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
    } catch {
      // Ignore storage errors
    }
    return false;
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [modalDefaults, setModalDefaults] = useState<Partial<TaskItem> | undefined>(undefined);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [toast, setToast] = useState<string>('');
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(''), 2800);
  }, []);

  // Sync Tailwind v4 .dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('sheetboard-theme', isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [isDark]);

  // Initial workbook fetch
  const fetchWorkbook = useCallback(async () => {
    try {
      const res = await fetch('/api/workbook');
      if (!res.ok) throw new Error('Unable to load Excel workbook.');
      const data = (await res.json()) as WorkbookPayload;
      setTasks(data.tasks);
      setProjectItems(data.projects ?? []);
      setTimeBlocks(data.timeBlocks ?? []);
      setSettings(data.settings);
      setMeta(data.meta);
      setLoadError('');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to connect to Excel backend.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchWorkbook();
  }, [fetchWorkbook]);

  // Real-time Server-Sent Events subscription with idempotent updates
  useEffect(() => {
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      es = new EventSource('/api/events');

      es.addEventListener('task:created', (e) => {
        const payload = JSON.parse((e as MessageEvent).data) as { task: TaskItem; meta: WorkbookMeta };
        setTasks((prev) => {
          if (prev.some((t) => t.id === payload.task.id)) return prev;
          return [...prev, payload.task];
        });
        setMeta(payload.meta);
      });

      es.addEventListener('task:updated', (e) => {
        const payload = JSON.parse((e as MessageEvent).data) as { task: TaskItem; meta: WorkbookMeta };
        setTasks((prev) => prev.map((t) => (t.id === payload.task.id ? payload.task : t)));
        setMeta(payload.meta);
      });

      es.addEventListener('task:deleted', (e) => {
        const payload = JSON.parse((e as MessageEvent).data) as { id: string; meta: WorkbookMeta };
        setTasks((prev) => prev.filter((t) => t.id !== payload.id));
        setMeta(payload.meta);
      });

      es.addEventListener('tasks:reordered', (e) => {
        const payload = JSON.parse((e as MessageEvent).data) as { tasks: TaskItem[]; meta: WorkbookMeta };
        const map = new Map(payload.tasks.map((t) => [t.id, t]));
        setTasks((prev) => prev.map((t) => map.get(t.id) ?? t));
        setMeta(payload.meta);
      });

      es.addEventListener('settings:updated', (e) => {
        const payload = JSON.parse((e as MessageEvent).data) as { settings: WorkspaceSettings; meta: WorkbookMeta };
        setSettings(payload.settings);
        setMeta(payload.meta);
      });

      es.addEventListener('project:created', (e) => {
        const payload = JSON.parse((e as MessageEvent).data) as { project: ProjectItem; meta: WorkbookMeta };
        setProjectItems((prev) => (prev.some((p) => p.id === payload.project.id) ? prev : [...prev, payload.project]));
        setMeta(payload.meta);
      });

      es.addEventListener('project:updated', (e) => {
        const payload = JSON.parse((e as MessageEvent).data) as {
          project: ProjectItem;
          renamedFrom?: string;
          meta: WorkbookMeta;
        };
        setProjectItems((prev) => prev.map((p) => (p.id === payload.project.id ? payload.project : p)));
        if (payload.renamedFrom) {
          const oldLower = payload.renamedFrom.trim().toLowerCase();
          setTasks((prev) =>
            prev.map((t) => (t.project.trim().toLowerCase() === oldLower ? { ...t, project: payload.project.name } : t))
          );
        }
        setMeta(payload.meta);
      });

      es.addEventListener('project:deleted', (e) => {
        const payload = JSON.parse((e as MessageEvent).data) as {
          id: string;
          projectName?: string;
          meta: WorkbookMeta;
        };
        setProjectItems((prev) => prev.filter((p) => p.id !== payload.id));
        if (payload.projectName) {
          const oldLower = payload.projectName.trim().toLowerCase();
          setTasks((prev) =>
            prev.map((t) => (t.project.trim().toLowerCase() === oldLower ? { ...t, project: '' } : t))
          );
        }
        setMeta(payload.meta);
      });

      es.addEventListener('timeblock:created', (e) => {
        const payload = JSON.parse((e as MessageEvent).data) as { timeBlock: TimeBlockItem; meta: WorkbookMeta };
        setTimeBlocks((prev) =>
          prev.some((b) => b.id === payload.timeBlock.id) ? prev : [...prev, payload.timeBlock]
        );
        setMeta(payload.meta);
      });

      es.addEventListener('timeblock:updated', (e) => {
        const payload = JSON.parse((e as MessageEvent).data) as { timeBlock: TimeBlockItem; meta: WorkbookMeta };
        setTimeBlocks((prev) => prev.map((b) => (b.id === payload.timeBlock.id ? payload.timeBlock : b)));
        setMeta(payload.meta);
      });

      es.addEventListener('timeblock:deleted', (e) => {
        const payload = JSON.parse((e as MessageEvent).data) as { id: string; meta: WorkbookMeta };
        setTimeBlocks((prev) => prev.filter((b) => b.id !== payload.id));
        setMeta(payload.meta);
      });

      es.addEventListener('workbook:synced', (e) => {
        const payload = JSON.parse((e as MessageEvent).data) as WorkbookPayload;
        setTasks(payload.tasks);
        setProjectItems(payload.projects ?? []);
        setTimeBlocks(payload.timeBlocks ?? []);
        setSettings(payload.settings);
        setMeta(payload.meta);
        showToast('Synced external updates from tasks.xlsx');
      });

      es.addEventListener('workbook:replaced', (e) => {
        const payload = JSON.parse((e as MessageEvent).data) as WorkbookPayload;
        setTasks(payload.tasks);
        setProjectItems(payload.projects ?? []);
        setTimeBlocks(payload.timeBlocks ?? []);
        setSettings(payload.settings);
        setMeta(payload.meta);
      });

      es.addEventListener('presence', (e) => {
        const payload = JSON.parse((e as MessageEvent).data) as { connectedClients: number };
        setMeta((prev) => (prev ? { ...prev, connectedClients: payload.connectedClients } : prev));
      });

      es.onerror = () => {
        es?.close();
        if (!unmounted) {
          reconnectTimer = setTimeout(() => {
            connect();
            void fetchWorkbook();
          }, 3000);
        }
      };
    };

    connect();
    return () => {
      unmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      es?.close();
    };
  }, [fetchWorkbook, showToast]);

  // Derived collections
  const projects = useMemo(() => {
    const set = new Set<string>();
    for (const p of projectItems) {
      if (p.name.trim()) set.add(p.name.trim());
    }
    for (const t of tasks) {
      if (t.project.trim()) set.add(t.project.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [projectItems, tasks]);

  const filterCounts = useMemo(() => computeFilterCounts(tasks), [tasks]);
  const areaCounts = useMemo(() => computeAreaCounts(tasks, DEFAULT_FILTER_AREAS), [tasks]);
  const filteredTasks = useMemo(() => filterTasks(tasks, activeFilter), [tasks, activeFilter]);

  const allTagNames = useMemo(() => {
    const set = new Set(settings.tags.map((t) => t.name));
    for (const t of tasks) {
      for (const tag of t.tags) set.add(tag);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [settings.tags, tasks]);

  // Smart default values when creating a task inside an active filter
  const openCreateModal = useCallback(
    (statusOverride?: string) => {
      const defaults: Partial<TaskItem> = {};
      if (statusOverride) defaults.status = statusOverride;

      const today = getTodayISO();
      const tomorrow = getTomorrowISO();

      if (activeFilter.id === 'due-today') defaults.dueDate = today;
      if (activeFilter.id === 'todo-today') defaults.doDate = today;
      if (activeFilter.id === 'due-tomorrow') defaults.dueDate = tomorrow;
      if (activeFilter.id === 'chair') defaults.area = 'Chair';
      if (activeFilter.id === 'advising') defaults.area = 'Advising';
      if (activeFilter.id === 'area' && activeFilter.areaValue) {
        defaults.area = activeFilter.areaValue;
      }
      if (activeFilter.id === 'ta-tasks') {
        defaults.assignedTo = 'TA';
        defaults.assignedEmail = 'ta-science@seu.edu';
      }
      if (activeFilter.id === 'someday-maybe') defaults.somedayMaybe = 'yes';
      if (activeFilter.id === 'projects' && activeFilter.projectValue) {
        defaults.project = activeFilter.projectValue;
      }
      if (activeFilter.id === 'priority' && activeFilter.priorityValue && activeFilter.priorityValue !== 'all') {
        defaults.priority = activeFilter.priorityValue;
      }
      if (activeFilter.id === 'waiting-on' && !statusOverride) defaults.status = 'Waiting';

      setEditingTask(null);
      setModalDefaults(defaults);
      setModalOpen(true);
    },
    [activeFilter]
  );

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Ctrl/Cmd + K always focuses search
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (activeView !== 'kanban' && activeView !== 'table') setActiveView('table');
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return;
      }

      if (modalOpen || shortcutsOpen) return;
      if (isTypingElement(e.target)) return;

      const key = e.key.toLowerCase();
      if (key === 'n' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        openCreateModal();
      } else if (e.key === '/') {
        e.preventDefault();
        if (activeView !== 'kanban' && activeView !== 'table') setActiveView('table');
        requestAnimationFrame(() => searchInputRef.current?.focus());
      } else if (key === 'd' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setIsDark((prev) => !prev);
      } else if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen(true);
      } else if (key === '1') {
        setActiveView('dashboard');
      } else if (key === '2') {
        setActiveView('kanban');
      } else if (key === '3') {
        setActiveView('table');
      } else if (key === '4') {
        setActiveView('timeblocks');
      } else if (key === '5') {
        setActiveView('projects');
      } else if (key === '6') {
        setActiveView('analytics');
      } else if (key === '7') {
        setActiveView('settings');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeView, modalOpen, shortcutsOpen, openCreateModal]);

  // API Mutations
  const handleSaveTask = async (payload: Partial<TaskItem>, editingId?: string) => {
    if (editingId) {
      const res = await fetch(`/api/tasks/${encodeURIComponent(editingId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to update task.');
      }
      const data = (await res.json()) as { task: TaskItem; nextTask?: TaskItem | null; meta: WorkbookMeta };
      setTasks((prev) => {
        const updated = prev.map((t) => (t.id === data.task.id ? data.task : t));
        if (data.nextTask && !updated.some((t) => t.id === data.nextTask!.id)) {
          return [...updated, data.nextTask];
        }
        return updated;
      });
      setMeta(data.meta);
      if (data.nextTask) {
        const nextDate = data.nextTask.dueDate || data.nextTask.doDate;
        showToast(
          nextDate
            ? `Completed · next occurrence scheduled for ${formatShortDate(nextDate)}`
            : 'Completed · next recurring task created'
        );
      } else {
        showToast('Task saved to Excel');
      }
    } else {
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to create task.');
      }
      const data = (await res.json()) as { task: TaskItem; meta: WorkbookMeta };
      setTasks((prev) => (prev.some((t) => t.id === data.task.id) ? prev : [...prev, data.task]));
      if (data.task.project.trim()) {
        const lower = data.task.project.trim().toLowerCase();
        setProjectItems((prev) => {
          if (prev.some((p) => p.name.trim().toLowerCase() === lower)) return prev;
          void fetchWorkbook();
          return prev;
        });
      }
      setMeta(data.meta);
      showToast('Task added to Excel');
    }
  };

  const handleQuickUpdate = async (id: string, patch: Partial<TaskItem>) => {
    const prevTasks = tasks;
    const today = getTodayISO();
    setTasks((curr) =>
      curr.map((t) => {
        if (t.id !== id) return t;
        const nextStatus = patch.status ?? t.status;
        let nextDoneDate = patch.doneDate ?? t.doneDate;
        if (nextStatus.toLowerCase() === 'done' && !isDone(t) && !nextDoneDate) nextDoneDate = today;
        else if (nextStatus.toLowerCase() !== 'done' && isDone(t) && patch.doneDate === undefined) nextDoneDate = '';
        return { ...t, ...patch, doneDate: nextDoneDate };
      })
    );

    const res = await fetch(`/api/tasks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      setTasks(prevTasks);
      showToast('Could not save change — reverted');
      return;
    }
    const data = (await res.json()) as { task: TaskItem; nextTask?: TaskItem | null; meta: WorkbookMeta };
    setTasks((curr) => {
      const updated = curr.map((t) => (t.id === data.task.id ? data.task : t));
      if (data.nextTask && !updated.some((t) => t.id === data.nextTask!.id)) {
        return [...updated, data.nextTask];
      }
      return updated;
    });
    setMeta(data.meta);
    if (data.nextTask) {
      const nextDate = data.nextTask.dueDate || data.nextTask.doDate;
      showToast(
        nextDate
          ? `Completed · next occurrence scheduled for ${formatShortDate(nextDate)}`
          : 'Completed · next recurring task created'
      );
    }
  };

  const handleDeleteTask = async (id: string) => {
    const res = await fetch(`/api/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to delete task.');
    }
    const data = (await res.json()) as { deletedId: string; meta: WorkbookMeta };
    setTasks((prev) => prev.filter((t) => t.id !== data.deletedId));
    setMeta(data.meta);
    showToast('Task removed from Excel');
  };

  const handleReorderTasks = async (updates: Array<{ id: string; status: string; order: number }>) => {
    const prevTasks = tasks;
    const today = getTodayISO();
    const map = new Map(updates.map((u) => [u.id, u]));

    setTasks((curr) =>
      curr.map((t) => {
        const u = map.get(t.id);
        if (!u) return t;
        let doneDate = t.doneDate;
        if (u.status.toLowerCase() === 'done' && !isDone(t) && !doneDate) doneDate = today;
        else if (u.status.toLowerCase() !== 'done' && isDone(t)) doneDate = '';
        return { ...t, status: u.status, order: u.order, doneDate };
      })
    );

    const res = await fetch('/api/tasks/reorder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ updates }),
    });
    if (!res.ok) {
      setTasks(prevTasks);
      showToast('Failed to update board order');
      return;
    }
    const data = (await res.json()) as { tasks: TaskItem[]; spawnedTasks?: TaskItem[]; meta: WorkbookMeta };
    const updatedMap = new Map(data.tasks.map((t) => [t.id, t]));
    setTasks((curr) => {
      const next = curr.map((t) => updatedMap.get(t.id) ?? t);
      if (data.spawnedTasks && data.spawnedTasks.length > 0) {
        const existingIds = new Set(next.map((t) => t.id));
        for (const spawned of data.spawnedTasks) {
          if (!existingIds.has(spawned.id)) {
            next.push(spawned);
            existingIds.add(spawned.id);
          }
        }
      }
      return next;
    });
    setMeta(data.meta);
    if (data.spawnedTasks && data.spawnedTasks.length > 0) {
      const first = data.spawnedTasks[0];
      const nextDate = first.dueDate || first.doDate;
      showToast(
        nextDate
          ? `Completed · next occurrence scheduled for ${formatShortDate(nextDate)}`
          : 'Completed · next recurring task created'
      );
    }
  };

  const handleSaveSettings = async (next: WorkspaceSettings) => {
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to save settings.');
    }
    const data = (await res.json()) as { settings: WorkspaceSettings; meta: WorkbookMeta };
    setSettings(data.settings);
    setMeta(data.meta);
  };

  const handleExportWorkbook = () => {
    const link = document.createElement('a');
    link.href = '/api/workbook/export';
    link.download = 'sheetboard-tasks.xlsx';
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast('Downloading sheetboard-tasks.xlsx');
  };

  const handleCreateProject = async (payload: Partial<ProjectItem>): Promise<ProjectItem> => {
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to create project.');
    }
    const data = (await res.json()) as { project: ProjectItem; meta: WorkbookMeta };
    setProjectItems((prev) => (prev.some((p) => p.id === data.project.id) ? prev : [...prev, data.project]));
    setMeta(data.meta);
    showToast('Project saved to Excel');
    return data.project;
  };

  const handleUpdateProject = async (id: string, patch: Partial<ProjectItem>) => {
    const prevProjects = projectItems;
    const prevTasks = tasks;
    const existing = projectItems.find((p) => p.id === id);
    const today = getTodayISO();

    setProjectItems((curr) =>
      curr.map((p) => {
        if (p.id !== id) return p;
        const nextStatus = patch.status ?? p.status;
        let nextCompleted = patch.completedDate ?? p.completedDate;
        if (nextStatus === 'Completed' && p.status !== 'Completed' && !nextCompleted) nextCompleted = today;
        else if (nextStatus !== 'Completed' && p.status === 'Completed' && patch.completedDate === undefined) nextCompleted = '';
        let nextReview = patch.nextReview ?? p.nextReview;
        if (patch.lastReviewed !== undefined && patch.nextReview === undefined) {
          nextReview = patch.lastReviewed ? addDaysISO(patch.lastReviewed, 7) : '';
        }
        return { ...p, ...patch, completedDate: nextCompleted, nextReview };
      })
    );

    const res = await fetch(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      setProjectItems(prevProjects);
      setTasks(prevTasks);
      showToast('Could not save project — reverted');
      return;
    }
    const data = (await res.json()) as { project: ProjectItem; renamedFrom?: string; meta: WorkbookMeta };
    setProjectItems((curr) => curr.map((p) => (p.id === data.project.id ? data.project : p)));
    if (data.renamedFrom && existing) {
      const oldLower = data.renamedFrom.trim().toLowerCase();
      setTasks((curr) =>
        curr.map((t) => (t.project.trim().toLowerCase() === oldLower ? { ...t, project: data.project.name } : t))
      );
    }
    setMeta(data.meta);
  };

  const handleDeleteProject = async (id: string) => {
    const res = await fetch(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to delete project.');
    }
    const data = (await res.json()) as { deletedId: string; projectName?: string; meta: WorkbookMeta };
    setProjectItems((prev) => prev.filter((p) => p.id !== data.deletedId));
    if (data.projectName) {
      const oldLower = data.projectName.trim().toLowerCase();
      setTasks((prev) =>
        prev.map((t) => (t.project.trim().toLowerCase() === oldLower ? { ...t, project: '' } : t))
      );
    }
    setMeta(data.meta);
    showToast('Project removed from Excel');
  };

  const handleCreateTimeBlock = async (payload: Partial<TimeBlockItem>, syncTaskDoDate = false) => {
    const res = await fetch('/api/timeblocks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to create time block.');
    }
    const data = (await res.json()) as { timeBlock: TimeBlockItem; meta: WorkbookMeta };
    setTimeBlocks((prev) => (prev.some((b) => b.id === data.timeBlock.id) ? prev : [...prev, data.timeBlock]));
    setMeta(data.meta);

    if (syncTaskDoDate && data.timeBlock.taskId && data.timeBlock.date) {
      const linked = tasks.find((t) => t.id === data.timeBlock.taskId);
      if (linked && linked.doDate !== data.timeBlock.date) {
        await handleQuickUpdate(linked.id, { doDate: data.timeBlock.date });
      }
    }
  };

  const handleUpdateTimeBlock = async (id: string, patch: Partial<TimeBlockItem>, syncTaskDoDate = false) => {
    const prevBlocks = timeBlocks;
    setTimeBlocks((curr) => curr.map((b) => (b.id === id ? { ...b, ...patch } : b)));

    const res = await fetch(`/api/timeblocks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      setTimeBlocks(prevBlocks);
      showToast('Could not save time block — reverted');
      return;
    }
    const data = (await res.json()) as { timeBlock: TimeBlockItem; meta: WorkbookMeta };
    setTimeBlocks((curr) => curr.map((b) => (b.id === data.timeBlock.id ? data.timeBlock : b)));
    setMeta(data.meta);

    if (syncTaskDoDate && patch.date && data.timeBlock.taskId) {
      const linked = tasks.find((t) => t.id === data.timeBlock.taskId);
      if (linked && linked.doDate !== data.timeBlock.date) {
        await handleQuickUpdate(linked.id, { doDate: data.timeBlock.date });
      }
    }
  };

  const handleDeleteTimeBlock = async (id: string) => {
    const prevBlocks = timeBlocks;
    setTimeBlocks((curr) => curr.filter((b) => b.id !== id));

    const res = await fetch(`/api/timeblocks/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok) {
      setTimeBlocks(prevBlocks);
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to delete time block.');
    }
    const data = (await res.json()) as { deletedId: string; meta: WorkbookMeta };
    setTimeBlocks((prev) => prev.filter((b) => b.id !== data.deletedId));
    setMeta(data.meta);
    showToast('Time block removed from Excel');
  };

  const handleImportWorkbook = async (file: File, mode: 'replace' | 'merge') => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`/api/workbook/import?mode=${mode}`, {
      method: 'POST',
      body: formData,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to import Excel file.');
    }
    const data = (await res.json()) as WorkbookPayload;
    setTasks(data.tasks);
    setProjectItems(data.projects ?? []);
    setTimeBlocks(data.timeBlocks ?? []);
    setSettings(data.settings);
    setMeta(data.meta);
  };

  const handleResetWorkbook = async () => {
    const res = await fetch('/api/workbook/reset', { method: 'POST' });
    if (!res.ok) throw new Error('Failed to reset workbook.');
    const data = (await res.json()) as WorkbookPayload;
    setTasks(data.tasks);
    setProjectItems(data.projects ?? []);
    setTimeBlocks(data.timeBlocks ?? []);
    setSettings(data.settings);
    setMeta(data.meta);
    setSelectedProjectId(null);
  };

  const handleSelectFilter = (patch: Partial<ActiveFilter>) => {
    setActiveFilter((prev) => ({ ...prev, ...patch }));
  };

  const handleDashboardNavigateFilter = (id: SidebarFilterId, projectValue?: string) => {
    if (id === 'projects') {
      if (projectValue) {
        const match = projectItems.find((p) => p.name.trim().toLowerCase() === projectValue.trim().toLowerCase());
        setSelectedProjectId(match?.id ?? null);
      } else {
        setSelectedProjectId(null);
      }
      setActiveView('projects');
      return;
    }
    setActiveFilter((prev) => ({
      ...prev,
      id,
      projectValue,
      areaValue: undefined,
      priorityValue: undefined,
    }));
    setActiveView('table');
  };

  const handleQuickToggleDone = async (task: TaskItem) => {
    const targetStatus = isDone(task) ? (settings.statuses[1] || settings.statuses[0] || 'To Do') : 'Done';
    await handleQuickUpdate(task.id, { status: targetStatus });
  };

  const viewTitle = useMemo(() => {
    if (activeView === 'dashboard') return 'Dashboard';
    if (activeView === 'timeblocks') return 'Time Blocks';
    if (activeView === 'projects') {
      if (selectedProjectId) {
        const found = projectItems.find((p) => p.id === selectedProjectId);
        return found?.name || 'Project Details';
      }
      return 'Projects';
    }
    if (activeView === 'analytics') return 'Analytics';
    if (activeView === 'settings') return 'Settings';
    let filterLabel = FILTER_LABELS[activeFilter.id];
    if (activeFilter.id === 'projects' && activeFilter.projectValue) {
      filterLabel = activeFilter.projectValue;
    } else if (activeFilter.id === 'area' && activeFilter.areaValue) {
      filterLabel = `Area · ${activeFilter.areaValue}`;
    } else if (activeFilter.id === 'priority' && activeFilter.priorityValue && activeFilter.priorityValue !== 'all') {
      const p = settings.priorityLabels.find((x) => x.code === activeFilter.priorityValue);
      filterLabel = `Priority ${activeFilter.priorityValue}${p ? ` · ${p.label}` : ''}`;
    }
    return filterLabel;
  }, [activeView, activeFilter, settings.priorityLabels, selectedProjectId, projectItems]);

  const showTaskToolbar = activeView === 'kanban' || activeView === 'table';

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        activeFilter={activeFilter}
        onSelectFilter={handleSelectFilter}
        counts={filterCounts}
        areaCounts={areaCounts}
        projects={projects}
        settings={settings}
        isDark={isDark}
        onToggleTheme={() => setIsDark((v) => !v)}
        onExportWorkbook={handleExportWorkbook}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean single-row top header */}
        <header className="sticky top-0 z-10 h-14 px-4 sm:px-6 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 -ml-1 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="text-[15px] sm:text-base font-semibold tracking-tight text-slate-900 dark:text-slate-50 truncate whitespace-nowrap">
              {viewTitle}
            </h1>
            {showTaskToolbar && (
              <span className="hidden sm:inline font-mono text-xs tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                {filteredTasks.length}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Quick Access buttons */}
            <nav
              aria-label="Quick access"
              className="hidden md:flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70"
            >
              <button
                onClick={() => setActiveView('dashboard')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  activeView === 'dashboard'
                    ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <LayoutDashboard className="h-3.5 w-3.5" />
                Dashboard
              </button>
              <button
                onClick={() => {
                  setActiveFilter((prev) => ({
                    ...prev,
                    id: 'inbox',
                    areaValue: undefined,
                    projectValue: undefined,
                    priorityValue: undefined,
                  }));
                  setActiveView('table');
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  showTaskToolbar && activeFilter.id === 'inbox'
                    ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Inbox className="h-3.5 w-3.5" />
                Inbox
              </button>
              <button
                onClick={() => setActiveView('timeblocks')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  activeView === 'timeblocks'
                    ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Calendar className="h-3.5 w-3.5" />
                Time Blocks
              </button>
            </nav>

            {showTaskToolbar && (
              <div className="hidden sm:flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70">
                <button
                  onClick={() => setActiveView('kanban')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    activeView === 'kanban'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Kanban className="h-3.5 w-3.5" />
                  Board
                </button>
                <button
                  onClick={() => setActiveView('table')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    activeView === 'table'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Table2 className="h-3.5 w-3.5" />
                  Table
                </button>
              </div>
            )}

            <button
              onClick={() => setShortcutsOpen(true)}
              className="hidden md:inline-flex p-2 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
            >
              <Keyboard className="h-4 w-4" />
            </button>

            <button
              onClick={() => openCreateModal()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Task</span>
              <kbd className="hidden sm:inline-block ml-1 px-1 py-0.2 rounded bg-teal-800/60 dark:bg-teal-800/80 font-mono text-[10px]">
                N
              </kbd>
            </button>
          </div>
        </header>

        {/* Secondary filter/search bar for Kanban & Table */}
        {showTaskToolbar && (
          <div className="px-4 sm:px-6 py-2.5 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="relative flex-1 min-w-[180px] max-w-md">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                value={activeFilter.search}
                onChange={(e) => handleSelectFilter({ search: e.target.value })}
                placeholder="Search tasks, projects, notes, assignee… (/)"
                className="w-full pl-8 pr-8 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/35 focus:border-teal-600"
              />
              {activeFilter.search && (
                <button
                  onClick={() => handleSelectFilter({ search: '' })}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              value={activeFilter.tagFilter}
              onChange={(e) => handleSelectFilter({ tagFilter: e.target.value })}
              aria-label="Filter by tag"
              className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-600/35"
            >
              <option value="">All tags</option>
              {allTagNames.map((t) => (
                <option key={t} value={t}>
                  #{t}
                </option>
              ))}
            </select>

            <div className="flex flex-wrap items-center gap-2 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs">
              <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <label className="inline-flex items-center gap-1 cursor-pointer select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={activeFilter.dateFilterByDo !== false}
                    onChange={(e) => handleSelectFilter({ dateFilterByDo: e.target.checked })}
                    className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-600 accent-teal-700 dark:accent-teal-500"
                  />
                  <span>DoDate</span>
                </label>
                <label className="inline-flex items-center gap-1 cursor-pointer select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={activeFilter.dateFilterByDue !== false}
                    onChange={(e) => handleSelectFilter({ dateFilterByDue: e.target.checked })}
                    className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-600 accent-teal-700 dark:accent-teal-500"
                  />
                  <span>DueDate</span>
                </label>
              </div>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700" aria-hidden="true">|</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={activeFilter.dateStart || ''}
                  onChange={(e) => handleSelectFilter({ dateStart: e.target.value })}
                  aria-label="Filter start date"
                  className="bg-transparent font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-200 focus:outline-none"
                />
                <span className="text-slate-400">–</span>
                <input
                  type="date"
                  value={activeFilter.dateEnd || ''}
                  onChange={(e) => handleSelectFilter({ dateEnd: e.target.value })}
                  aria-label="Filter end date"
                  className="bg-transparent font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-200 focus:outline-none"
                />
              </div>
              {(activeFilter.dateStart || activeFilter.dateEnd) && (
                <button
                  onClick={() => handleSelectFilter({ dateStart: '', dateEnd: '' })}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  aria-label="Clear date range"
                  title="Clear date range"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {(activeFilter.tagFilter ||
              activeFilter.search ||
              activeFilter.dateStart ||
              activeFilter.dateEnd ||
              activeFilter.id !== 'all') && (
              <button
                onClick={() =>
                  setActiveFilter({
                    id: 'all',
                    search: '',
                    tagFilter: '',
                    priorityValue: undefined,
                    projectValue: undefined,
                    areaValue: undefined,
                    dateStart: '',
                    dateEnd: '',
                    dateFilterByDo: true,
                    dateFilterByDue: true,
                  })
                }
                className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 px-2 py-1 whitespace-nowrap"
              >
                Clear filters
              </button>
            )}

            {/* Mobile Board / Table toggle */}
            <div className="flex sm:hidden items-center p-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 ml-auto">
              <button
                onClick={() => setActiveView('kanban')}
                className={`p-1.5 rounded ${activeView === 'kanban' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500'}`}
                aria-label="Board view"
              >
                <Kanban className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => setActiveView('table')}
                className={`p-1.5 rounded ${activeView === 'table' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500'}`}
                aria-label="Table view"
              >
                <Table2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Main Workspace Canvas */}
        <main className="flex-1 p-4 sm:p-6 min-w-0">
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-72 rounded-lg bg-slate-200/60 dark:bg-slate-800/50" />
              ))}
            </div>
          ) : loadError ? (
            <div className="max-w-lg rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-5 text-sm text-rose-800 dark:text-rose-200">
              <p className="font-semibold mb-1">Could not open Excel backend</p>
              <p className="text-xs mb-3">{loadError}</p>
              <button
                onClick={() => void fetchWorkbook()}
                className="px-3 py-1.5 text-xs font-medium bg-rose-700 text-white rounded-md hover:bg-rose-800"
              >
                Retry
              </button>
            </div>
          ) : activeView === 'dashboard' ? (
            <DashboardView
              tasks={tasks}
              settings={settings}
              onEditTask={(t) => {
                setEditingTask(t);
                setModalDefaults(undefined);
                setModalOpen(true);
              }}
              onQuickToggleDone={handleQuickToggleDone}
              onNavigateFilter={handleDashboardNavigateFilter}
              onCreateTask={() => openCreateModal()}
            />
          ) : activeView === 'kanban' ? (
            <KanbanView
              tasks={filteredTasks}
              allTasks={tasks}
              settings={settings}
              onEditTask={(t) => {
                setEditingTask(t);
                setModalDefaults(undefined);
                setModalOpen(true);
              }}
              onQuickAddInStatus={(status) => openCreateModal(status)}
              onReorderTasks={handleReorderTasks}
            />
          ) : activeView === 'table' ? (
            <TableView
              tasks={filteredTasks}
              settings={settings}
              onEditTask={(t) => {
                setEditingTask(t);
                setModalDefaults(undefined);
                setModalOpen(true);
              }}
              onQuickUpdate={handleQuickUpdate}
              onCreateTask={() => openCreateModal()}
            />
          ) : activeView === 'timeblocks' ? (
            <TimeBlocksView
              timeBlocks={timeBlocks}
              tasks={tasks}
              settings={settings}
              onCreateBlock={handleCreateTimeBlock}
              onUpdateBlock={handleUpdateTimeBlock}
              onDeleteBlock={handleDeleteTimeBlock}
              onToggleTaskDone={handleQuickToggleDone}
            />
          ) : activeView === 'projects' ? (
            <ProjectsView
              projects={projectItems}
              tasks={tasks}
              settings={settings}
              selectedProjectId={selectedProjectId}
              onSelectProject={setSelectedProjectId}
              onCreateProject={handleCreateProject}
              onUpdateProject={handleUpdateProject}
              onDeleteProject={handleDeleteProject}
              onEditTask={(t) => {
                setEditingTask(t);
                setModalDefaults(undefined);
                setModalOpen(true);
              }}
              onQuickUpdateTask={handleQuickUpdate}
              onAddTaskToProject={(projectName) => {
                setEditingTask(null);
                setModalDefaults({ project: projectName });
                setModalOpen(true);
              }}
            />
          ) : activeView === 'analytics' ? (
            <AnalyticsView tasks={tasks} settings={settings} isDark={isDark} />
          ) : (
            <SettingsView
              settings={settings}
              meta={meta}
              isDark={isDark}
              onToggleTheme={() => setIsDark((v) => !v)}
              onSaveSettings={handleSaveSettings}
              onExportWorkbook={handleExportWorkbook}
              onImportWorkbook={handleImportWorkbook}
              onResetWorkbook={handleResetWorkbook}
            />
          )}
        </main>
      </div>

      {/* Create / Edit Task Drawer */}
      <TaskModal
        open={modalOpen}
        editingTask={editingTask}
        defaultValues={modalDefaults}
        settings={settings}
        projects={projects}
        onClose={() => setModalOpen(false)}
        onSave={handleSaveTask}
        onDelete={handleDeleteTask}
      />

      {/* Keyboard Shortcuts Dialog */}
      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {/* Transient notification toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
