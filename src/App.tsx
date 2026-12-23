import {
  Calendar,
  Inbox,
  Kanban,
  Keyboard,
  LayoutDashboard,
  Menu,
  Moon,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Sun,
  Table2,
  Timer,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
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
  getTodayISO,
  getTomorrowISO,
  isDone,
} from './utils/taskFilters.ts';

const STORAGE_KEY = 'sheetboard-data-v1';
const POMODORO_STORAGE_KEY = 'gtd-pomodoro-settings';

type PomodoroMode = 'work' | 'shortBreak' | 'longBreak';

interface PomodoroConfig {
  work: number;
  shortBreak: number;
  longBreak: number;
}

const DEFAULT_POMODORO_CONFIG: PomodoroConfig = {
  work: 25,
  shortBreak: 5,
  longBreak: 15,
};

function loadPomodoroConfig(): PomodoroConfig {
  try {
    const raw = localStorage.getItem(POMODORO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PomodoroConfig>;
      return {
        work: Math.max(1, Number(parsed.work) || DEFAULT_POMODORO_CONFIG.work),
        shortBreak: Math.max(1, Number(parsed.shortBreak) || DEFAULT_POMODORO_CONFIG.shortBreak),
        longBreak: Math.max(1, Number(parsed.longBreak) || DEFAULT_POMODORO_CONFIG.longBreak),
      };
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_POMODORO_CONFIG;
}

function formatTimer(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function isTypingElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function makeMeta(taskCount: number): WorkbookMeta {
  return {
    fileName: 'Browser localStorage',
    filePath: 'localStorage (browser)',
    lastModified: new Date().toISOString(),
    rowCount: taskCount,
    sheetNames: ['Tasks', 'Projects', 'TimeBlocks', 'Settings'],
    taskCount,
    connectedClients: 1,
  } as WorkbookMeta;
}

function loadLocalData(): WorkbookPayload {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WorkbookPayload>;
      const tasks = Array.isArray(parsed.tasks) ? parsed.tasks : [];
      return {
        tasks,
        projects: Array.isArray(parsed.projects) ? parsed.projects : [],
        timeBlocks: Array.isArray(parsed.timeBlocks) ? parsed.timeBlocks : [],
        settings: parsed.settings ? { ...DEFAULT_SETTINGS, ...parsed.settings } : DEFAULT_SETTINGS,
        meta: makeMeta(tasks.length),
      };
    }
  } catch {
    // Ignore storage errors and fall back to empty workspace
  }
  return {
    tasks: [],
    projects: [],
    timeBlocks: [],
    settings: DEFAULT_SETTINGS,
    meta: makeMeta(0),
  };
}

function saveLocalData(data: {
  tasks: TaskItem[];
  projects: ProjectItem[];
  timeBlocks: TimeBlockItem[];
  settings: WorkspaceSettings;
}): WorkbookMeta {
  const meta = makeMeta(data.tasks.length);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...data, meta }));
  } catch {
    // Ignore storage quota errors
  }
  return meta;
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

  // Pomodoro state
  const [pomodoroOpen, setPomodoroOpen] = useState(false);
  const [pomodoroSettingsOpen, setPomodoroSettingsOpen] = useState(false);
  const [pomodoroConfig, setPomodoroConfig] = useState<PomodoroConfig>(() => loadPomodoroConfig());
  const [pomodoroMode, setPomodoroMode] = useState<PomodoroMode>('work');
  const [pomodoroSeconds, setPomodoroSeconds] = useState<number>(() => loadPomodoroConfig().work * 60);
  const [pomodoroRunning, setPomodoroRunning] = useState(false);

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

  // Save Pomodoro preferences
  useEffect(() => {
    try {
      localStorage.setItem(POMODORO_STORAGE_KEY, JSON.stringify(pomodoroConfig));
    } catch {
      // Ignore storage errors
    }
  }, [pomodoroConfig]);

  // Pomodoro countdown effect
  useEffect(() => {
    if (!pomodoroRunning) return;
    const interval = setInterval(() => {
      setPomodoroSeconds((prev) => {
        if (prev <= 1) {
          setPomodoroRunning(false);
          const nextMode: PomodoroMode = pomodoroMode === 'work' ? 'shortBreak' : 'work';
          showToast(
            pomodoroMode === 'work'
              ? 'Work session complete! Time for a break.'
              : 'Break is over! Ready to focus?'
          );
          setPomodoroMode(nextMode);
          return pomodoroConfig[nextMode] * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [pomodoroRunning, pomodoroMode, pomodoroConfig, showToast]);

  const handleSelectPomodoroMode = (mode: PomodoroMode) => {
    setPomodoroRunning(false);
    setPomodoroMode(mode);
    setPomodoroSeconds(pomodoroConfig[mode] * 60);
  };

  const handleUpdatePomodoroDuration = (mode: PomodoroMode, minutesValue: string) => {
    const parsed = Math.max(1, Math.min(180, Number(minutesValue) || 1));
    setPomodoroConfig((prev) => ({ ...prev, [mode]: parsed }));
    if (pomodoroMode === mode && !pomodoroRunning) {
      setPomodoroSeconds(parsed * 60);
    }
  };

  const handleResetPomodoro = () => {
    setPomodoroRunning(false);
    setPomodoroSeconds(pomodoroConfig[pomodoroMode] * 60);
  };

  // Initial load from browser localStorage
  const fetchWorkbook = useCallback(async () => {
    try {
      const data = loadLocalData();
      setTasks(data.tasks);
      setProjectItems(data.projects ?? []);
      setTimeBlocks(data.timeBlocks ?? []);
      setSettings(data.settings);
      setMeta(data.meta);
      setLoadError('');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load local workspace.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchWorkbook();
  }, [fetchWorkbook]);

  // Persist changes to browser localStorage automatically
  useEffect(() => {
    if (loading) return;
    const nextMeta = saveLocalData({
      tasks,
      projects: projectItems,
      timeBlocks,
      settings,
    });
    setMeta(nextMeta);
  }, [loading, tasks, projectItems, timeBlocks, settings]);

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

  // Local Mutations
  const handleSaveTask = async (payload: Partial<TaskItem>, editingId?: string) => {
    const today = getTodayISO();
    if (editingId) {
      setTasks((prev) =>
        prev.map((t) => {
          if (t.id !== editingId) return t;
          const nextStatus = payload.status ?? t.status;
          let nextDoneDate = payload.doneDate ?? t.doneDate;
          if (nextStatus.toLowerCase() === 'done' && !isDone(t) && !nextDoneDate) nextDoneDate = today;
          else if (nextStatus.toLowerCase() !== 'done' && isDone(t) && payload.doneDate === undefined) nextDoneDate = '';
          return { ...t, ...payload, doneDate: nextDoneDate };
        })
      );
      showToast('Task saved');
    } else {
      const newTask: TaskItem = {
        id: makeId('task'),
        title: payload.title ?? 'Untitled Task',
        status: payload.status ?? (settings.statuses[0] || 'To Do'),
        priority: payload.priority ?? 'P2',
        area: payload.area ?? '',
        project: payload.project ?? '',
        dueDate: payload.dueDate ?? '',
        doDate: payload.doDate ?? '',
        doneDate: payload.status?.toLowerCase() === 'done' ? today : '',
        notes: payload.notes ?? '',
        tags: payload.tags ?? [],
        assignedTo: payload.assignedTo ?? '',
        assignedEmail: payload.assignedEmail ?? '',
        somedayMaybe: payload.somedayMaybe ?? '',
        order: tasks.length,
        ...(payload as object),
      } as TaskItem;
      setTasks((prev) => [...prev, newTask]);
      if (newTask.project?.trim()) {
        const lower = newTask.project.trim().toLowerCase();
        setProjectItems((prev) => {
          if (prev.some((p) => p.name.trim().toLowerCase() === lower)) return prev;
          return [
            ...prev,
            {
              id: makeId('proj'),
              name: newTask.project.trim(),
              status: 'Active',
              area: newTask.area || '',
              description: '',
              outcome: '',
              createdDate: today,
              completedDate: '',
              lastReviewed: today,
              nextReview: addDaysISO(today, 7),
            } as ProjectItem,
          ];
        });
      }
      showToast('Task added');
    }
  };

  const handleQuickUpdate = async (id: string, patch: Partial<TaskItem>) => {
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
  };

  const handleDeleteTask = async (id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    showToast('Task removed');
  };

  const handleReorderTasks = async (updates: Array<{ id: string; status: string; order: number }>) => {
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
  };

  const handleSaveSettings = async (next: WorkspaceSettings) => {
    setSettings(next);
    showToast('Settings saved');
  };

  const handleExportWorkbook = () => {
    const wb = XLSX.utils.book_new();

    const taskRows = tasks.map((t) => ({
      ...t,
      tags: Array.isArray(t.tags) ? t.tags.join(', ') : '',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(taskRows), 'Tasks');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(projectItems), 'Projects');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(timeBlocks), 'TimeBlocks');

    const settingsRows = [{ key: 'workspace', value: JSON.stringify(settings) }];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(settingsRows), 'Settings');

    XLSX.writeFile(wb, 'gtd-tasks.xlsx');
    showToast('Downloaded gtd-tasks.xlsx');
  };

  const handleCreateProject = async (payload: Partial<ProjectItem>): Promise<ProjectItem> => {
    const today = getTodayISO();
    const newProject: ProjectItem = {
      id: makeId('proj'),
      name: payload.name ?? 'Untitled Project',
      status: payload.status ?? 'Active',
      area: payload.area ?? '',
      description: payload.description ?? '',
      outcome: payload.outcome ?? '',
      createdDate: today,
      completedDate: '',
      lastReviewed: today,
      nextReview: addDaysISO(today, 7),
      ...(payload as object),
    } as ProjectItem;
    setProjectItems((prev) => [...prev, newProject]);
    showToast('Project saved');
    return newProject;
  };

  const handleUpdateProject = async (id: string, patch: Partial<ProjectItem>) => {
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
    if (patch.name && existing && patch.name !== existing.name) {
      const oldLower = existing.name.trim().toLowerCase();
      setTasks((curr) =>
        curr.map((t) => (t.project.trim().toLowerCase() === oldLower ? { ...t, project: patch.name! } : t))
      );
    }
  };

  const handleDeleteProject = async (id: string) => {
    const existing = projectItems.find((p) => p.id === id);
    setProjectItems((prev) => prev.filter((p) => p.id !== id));
    if (existing?.name) {
      const oldLower = existing.name.trim().toLowerCase();
      setTasks((prev) =>
        prev.map((t) => (t.project.trim().toLowerCase() === oldLower ? { ...t, project: '' } : t))
      );
    }
    showToast('Project removed');
  };

  const handleCreateTimeBlock = async (payload: Partial<TimeBlockItem>, syncTaskDoDate = false) => {
    const newBlock: TimeBlockItem = {
      id: makeId('tb'),
      ...payload,
    } as TimeBlockItem;
    setTimeBlocks((prev) => [...prev, newBlock]);

    if (syncTaskDoDate && newBlock.taskId && newBlock.date) {
      const linked = tasks.find((t) => t.id === newBlock.taskId);
      if (linked && linked.doDate !== newBlock.date) {
        await handleQuickUpdate(linked.id, { doDate: newBlock.date });
      }
    }
  };

  const handleUpdateTimeBlock = async (id: string, patch: Partial<TimeBlockItem>, syncTaskDoDate = false) => {
    setTimeBlocks((curr) => curr.map((b) => (b.id === id ? { ...b, ...patch } : b)));
    if (syncTaskDoDate && patch.date) {
      const existing = timeBlocks.find((b) => b.id === id);
      const taskId = patch.taskId ?? existing?.taskId;
      if (taskId) {
        const linked = tasks.find((t) => t.id === taskId);
        if (linked && linked.doDate !== patch.date) {
          await handleQuickUpdate(linked.id, { doDate: patch.date });
        }
      }
    }
  };

  const handleDeleteTimeBlock = async (id: string) => {
    setTimeBlocks((curr) => curr.filter((b) => b.id !== id));
    showToast('Time block removed');
  };

  const handleImportWorkbook = async (file: File, mode: 'replace' | 'merge') => {
    const name = file.name.toLowerCase();
    const str = (v: unknown) => (v === undefined || v === null ? '' : String(v));

    if (name.endsWith('.json')) {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<WorkbookPayload>;
      if (!Array.isArray(parsed.tasks)) {
        throw new Error('Invalid JSON backup file.');
      }
      if (mode === 'replace') {
        setTasks(parsed.tasks);
        setProjectItems(Array.isArray(parsed.projects) ? parsed.projects : []);
        setTimeBlocks(Array.isArray(parsed.timeBlocks) ? parsed.timeBlocks : []);
        if (parsed.settings) setSettings({ ...DEFAULT_SETTINGS, ...parsed.settings });
      } else {
        setTasks((prev) => {
          const existingIds = new Set(prev.map((t) => t.id));
          return [...prev, ...parsed.tasks!.filter((t) => !existingIds.has(t.id))];
        });
      }
      showToast('Backup imported');
      return;
    }

    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: 'array' });

    const taskSheet = wb.Sheets['Tasks'] ?? wb.Sheets[wb.SheetNames[0]];
    if (!taskSheet) {
      throw new Error('No task sheet found in workbook.');
    }

    const rawTasks = XLSX.utils.sheet_to_json<Record<string, unknown>>(taskSheet, { defval: '' });
    const parsedTasks: TaskItem[] = rawTasks.map((row, index) => {
      const rawTags = row.tags;
      const tags = Array.isArray(rawTags)
        ? rawTags.map(String)
        : typeof rawTags === 'string' && rawTags.trim()
          ? rawTags.split(',').map((s) => s.trim()).filter(Boolean)
          : [];
      return {
        ...row,
        id: str(row.id) || makeId('task'),
        title: str(row.title) || 'Untitled Task',
        status: str(row.status) || settings.statuses[0] || 'To Do',
        priority: str(row.priority) || 'P2',
        area: str(row.area),
        project: str(row.project),
        context: str(row.context),
        dueDate: str(row.dueDate),
        doDate: str(row.doDate),
        doneDate: str(row.doneDate),
        notes: str(row.notes),
        tags,
        assignedTo: str(row.assignedTo),
        assignedEmail: str(row.assignedEmail),
        somedayMaybe: str(row.somedayMaybe),
        repeat: str(row.repeat),
        duration: str(row.duration),
        order: Number.isFinite(Number(row.order)) ? Number(row.order) : index,
      } as TaskItem;
    });

    const parsedProjects = wb.Sheets['Projects']
      ? XLSX.utils.sheet_to_json<ProjectItem>(wb.Sheets['Projects'], { defval: '' })
      : null;
    const parsedBlocks = wb.Sheets['TimeBlocks']
      ? XLSX.utils.sheet_to_json<TimeBlockItem>(wb.Sheets['TimeBlocks'], { defval: '' })
      : null;

    let parsedSettings: WorkspaceSettings | null = null;
    if (wb.Sheets['Settings']) {
      const rows = XLSX.utils.sheet_to_json<{ key: string; value: string }>(wb.Sheets['Settings']);
      const wsRow = rows.find((r) => r.key === 'workspace');
      if (wsRow?.value) {
        try {
          parsedSettings = { ...DEFAULT_SETTINGS, ...JSON.parse(wsRow.value) };
        } catch {
          // Ignore malformed settings JSON
        }
      }
    }

    if (mode === 'replace') {
      setTasks(parsedTasks);
      if (parsedProjects) setProjectItems(parsedProjects);
      if (parsedBlocks) setTimeBlocks(parsedBlocks);
      if (parsedSettings) setSettings(parsedSettings);
    } else {
      setTasks((prev) => {
        const existingIds = new Set(prev.map((t) => t.id));
        return [...prev, ...parsedTasks.filter((t) => !existingIds.has(t.id))];
      });
      if (parsedProjects) {
        setProjectItems((prev) => {
          const existingIds = new Set(prev.map((p) => p.id));
          return [...prev, ...parsedProjects.filter((p) => !existingIds.has(p.id))];
        });
      }
      if (parsedBlocks) {
        setTimeBlocks((prev) => {
          const existingIds = new Set(prev.map((b) => b.id));
          return [...prev, ...parsedBlocks.filter((b) => !existingIds.has(b.id))];
        });
      }
    }

    showToast(`Imported ${parsedTasks.length} tasks from ${file.name}`);
  };

  const handleResetWorkbook = async () => {
    setTasks([]);
    setProjectItems([]);
    setTimeBlocks([]);
    setSettings(DEFAULT_SETTINGS);
    setSelectedProjectId(null);
    showToast('Workspace reset');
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
        onImportWorkbook={(file) => void handleImportWorkbook(file, 'replace')}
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
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${activeView === 'dashboard'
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
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${showTaskToolbar && activeFilter.id === 'inbox'
                    ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
              >
                <Inbox className="h-3.5 w-3.5" />
                Inbox
              </button>
              <button
                onClick={() => setActiveView('timeblocks')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${activeView === 'timeblocks'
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
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${activeView === 'kanban'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                >
                  <Kanban className="h-3.5 w-3.5" />
                  Board
                </button>
                <button
                  onClick={() => setActiveView('table')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${activeView === 'table'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                >
                  <Table2 className="h-3.5 w-3.5" />
                  Table
                </button>
              </div>
            )}

            {/* Pomodoro Timer Toggle Button */}
            <button
              onClick={() => setPomodoroOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${pomodoroRunning
                  ? pomodoroMode === 'work'
                    ? 'bg-teal-100 dark:bg-teal-900/50 text-teal-800 dark:text-teal-300'
                    : 'bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              aria-label="Toggle Pomodoro timer"
              title="Pomodoro Timer"
            >
              <Timer className="h-4 w-4" />
              <span className="font-mono tabular-nums">
                {formatTimer(pomodoroSeconds)}
              </span>
            </button>

            {/* Dark Mode Toggle Button */}
            <button
              onClick={() => setIsDark((prev) => !prev)}
              className="inline-flex p-2 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Light mode (D)' : 'Dark mode (D)'}
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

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
              <p className="font-semibold mb-1">Could not open local workspace</p>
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

      {/* Floating Pomodoro Timer Panel */}
      {pomodoroOpen && (
        <div
          role="dialog"
          aria-label="Pomodoro timer"
          className="fixed top-16 right-4 sm:right-6 z-40 w-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl p-4"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <Timer className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              <span>Pomodoro Timer</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setPomodoroSettingsOpen((v) => !v)}
                className={`p-1 rounded-md transition-colors ${pomodoroSettingsOpen
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                  }`}
                aria-label="Customize timer intervals"
                title="Customize intervals"
              >
                <Settings2 className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => setPomodoroOpen(false)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label="Close timer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Mode Tabs */}
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 mb-4">
            {(
              [
                ['work', 'Work'],
                ['shortBreak', 'Short'],
                ['longBreak', 'Long'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                onClick={() => handleSelectPomodoroMode(mode)}
                className={`py-1 text-[11px] font-medium rounded-md transition-colors ${pomodoroMode === mode
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Countdown Display */}
          <div className="text-center py-3">
            <div className="font-mono text-4xl font-semibold tracking-tight tabular-nums text-slate-900 dark:text-slate-50">
              {formatTimer(pomodoroSeconds)}
            </div>
            <p className="mt-1 text-[11px] uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {pomodoroMode === 'work'
                ? 'Focus session'
                : pomodoroMode === 'shortBreak'
                  ? 'Short break'
                  : 'Long break'}
            </p>
          </div>

          {/* Controls */}
          <div className="flex items-center justify-center gap-2 mt-2">
            <button
              onClick={() => setPomodoroRunning((r) => !r)}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-700 rounded-md transition-colors"
            >
              {pomodoroRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {pomodoroRunning ? 'Pause' : 'Start'}
            </button>
            <button
              onClick={handleResetPomodoro}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="Reset timer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>

          {/* Customizable Interval Settings */}
          {pomodoroSettingsOpen && (
            <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Interval durations (minutes)
              </p>
              <div className="grid grid-cols-3 gap-2">
                <label className="block text-[11px] text-slate-600 dark:text-slate-300">
                  <span className="block mb-1">Work</span>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={pomodoroConfig.work}
                    onChange={(e) => handleUpdatePomodoroDuration('work', e.target.value)}
                    className="w-full px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/35"
                  />
                </label>
                <label className="block text-[11px] text-slate-600 dark:text-slate-300">
                  <span className="block mb-1">Short</span>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={pomodoroConfig.shortBreak}
                    onChange={(e) => handleUpdatePomodoroDuration('shortBreak', e.target.value)}
                    className="w-full px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/35"
                  />
                </label>
                <label className="block text-[11px] text-slate-600 dark:text-slate-300">
                  <span className="block mb-1">Long</span>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={pomodoroConfig.longBreak}
                    onChange={(e) => handleUpdatePomodoroDuration('longBreak', e.target.value)}
                    className="w-full px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/35"
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      )}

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