import {
  ArrowLeft,
  CalendarCheck,
  ExternalLink,
  Link2,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  PROJECT_STATUSES,
  type ProjectItem,
  type ProjectStatus,
  type TaskItem,
  type WorkspaceSettings,
} from '../types/task.ts';
import { addDaysISO, formatShortDate, getSafeHref, getTodayISO, isDone } from '../utils/taskFilters.ts';
import { AutoGrowTextarea } from './AutoGrowTextarea.tsx';
import { TableView } from './TableView.tsx';

interface ProjectsViewProps {
  projects: ProjectItem[];
  tasks: TaskItem[];
  settings: WorkspaceSettings;
  selectedProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  onCreateProject: (payload: Partial<ProjectItem>) => Promise<ProjectItem>;
  onUpdateProject: (id: string, patch: Partial<ProjectItem>) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onEditTask: (task: TaskItem) => void;
  onQuickUpdateTask: (id: string, patch: Partial<TaskItem>) => Promise<void>;
  onAddTaskToProject: (projectName: string) => void;
}

function getProjectStatusTextClass(status: ProjectStatus): string {
  switch (status) {
    case 'Completed':
      return 'text-teal-700 dark:text-teal-400';
    case 'On Hold':
      return 'text-amber-700 dark:text-amber-400';
    case 'Archived':
      return 'text-slate-400 dark:text-slate-500';
    default:
      return 'text-slate-800 dark:text-slate-200';
  }
}

export function ProjectsView({
  projects,
  tasks,
  settings,
  selectedProjectId,
  onSelectProject,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onEditTask,
  onQuickUpdateTask,
  onAddTaskToProject,
}: ProjectsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ProjectStatus | 'All'>('All');
  const [creatingOpen, setCreatingOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDueDate, setNewDueDate] = useState('');
  const [newStatus, setNewStatus] = useState<ProjectStatus>('Active');
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  const selectedProject = useMemo(
    () => (selectedProjectId ? projects.find((p) => p.id === selectedProjectId) ?? null : null),
    [projects, selectedProjectId]
  );

  // Compute task counts per project name (case-insensitive)
  const taskStatsByProject = useMemo(() => {
    const map = new Map<string, { total: number; done: number; open: number }>();
    for (const t of tasks) {
      const key = t.project.trim().toLowerCase();
      if (!key) continue;
      const entry = map.get(key) ?? { total: 0, done: 0, open: 0 };
      entry.total += 1;
      if (isDone(t)) entry.done += 1;
      else entry.open += 1;
      map.set(key, entry);
    }
    return map;
  }, [tasks]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects
      .filter((p) => {
        if (statusFilter !== 'All' && p.status !== statusFilter) return false;
        if (q) {
          const hay = `${p.name} ${p.notes} ${p.status}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const doneA = a.status === 'Completed' || a.status === 'Archived' ? 1 : 0;
        const doneB = b.status === 'Completed' || b.status === 'Archived' ? 1 : 0;
        if (doneA !== doneB) return doneA - doneB;
        return a.name.localeCompare(b.name);
      });
  }, [projects, search, statusFilter]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      setCreateError('Please enter a project name.');
      return;
    }
    setCreating(true);
    setCreateError('');
    try {
      const created = await onCreateProject({
        name: newName.trim(),
        status: newStatus,
        dueDate: newDueDate,
      });
      setNewName('');
      setNewDueDate('');
      setNewStatus('Active');
      setCreatingOpen(false);
      onSelectProject(created.id);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create project.');
    } finally {
      setCreating(false);
    }
  };

  if (selectedProject) {
    const projectTasks = tasks.filter(
      (t) => t.project.trim().toLowerCase() === selectedProject.name.trim().toLowerCase()
    );
    return (
      <ProjectDetailView
        project={selectedProject}
        projectTasks={projectTasks}
        settings={settings}
        onBack={() => onSelectProject(null)}
        onUpdate={onUpdateProject}
        onDelete={async (id) => {
          await onDeleteProject(id);
          onSelectProject(null);
        }}
        onEditTask={onEditTask}
        onQuickUpdateTask={onQuickUpdateTask}
        onAddTask={() => onAddTaskToProject(selectedProject.name)}
      />
    );
  }

  const today = getTodayISO();

  return (
    <div className="space-y-5 max-w-6xl">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[220px]">
          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search projects..."
              className="w-full pl-8 pr-7 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/35"
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                aria-label="Clear project search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70">
            {(['All', ...PROJECT_STATUSES] as const).map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-50 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <button
          onClick={() => {
            setCreatingOpen((v) => !v);
            setCreateError('');
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          New Project
        </button>
      </div>

      {/* Inline New Project form */}
      {creatingOpen && (
        <form
          onSubmit={(e) => void handleCreateSubmit(e)}
          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
        >
          {createError && (
            <p className="text-xs text-rose-600 dark:text-rose-400">{createError}</p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Project name"
              autoFocus
              className="sm:col-span-2 px-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/40"
            />
            <select
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value as ProjectStatus)}
              className="px-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {PROJECT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={newDueDate}
              onChange={(e) => setNewDueDate(e.target.value)}
              aria-label="Project due date"
              className="px-3 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreatingOpen(false)}
              className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 rounded-md disabled:opacity-60"
            >
              {creating ? 'Creating...' : 'Create Project'}
            </button>
          </div>
        </form>
      )}

      {/* Projects list table */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto thin-scrollbar">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/90 text-slate-600 dark:text-slate-300">
                <th className="px-4 py-2.5 font-semibold min-w-[220px]">Project</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Status</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap min-w-[140px]">Progress</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Due Date</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Last Reviewed</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Next Review</th>
                <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Completed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredProjects.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-slate-500 dark:text-slate-400">
                    No matching projects found.
                  </td>
                </tr>
              ) : (
                filteredProjects.map((project) => {
                  const st = taskStatsByProject.get(project.name.trim().toLowerCase()) ?? {
                    total: 0,
                    done: 0,
                    open: 0,
                  };
                  const pct = st.total > 0 ? Math.round((st.done / st.total) * 100) : 0;
                  const reviewDue = project.nextReview && project.nextReview <= today && project.status === 'Active';

                  return (
                    <tr
                      key={project.id}
                      onClick={() => onSelectProject(project.id)}
                      className="cursor-pointer hover:bg-slate-50/90 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {project.name}
                        </div>
                        {project.notes && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-md mt-0.5">
                            {project.notes}
                          </div>
                        )}
                      </td>
                      <td className={`px-4 py-3 whitespace-nowrap font-medium ${getProjectStatusTextClass(project.status)}`}>
                        {project.status}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          <div className="w-20 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-teal-600 dark:bg-teal-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                            {st.done}/{st.total}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
                        {project.dueDate ? formatShortDate(project.dueDate) : '—'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                        {project.lastReviewed || '—'}
                      </td>
                      <td
                        className={`px-4 py-3 whitespace-nowrap font-mono tabular-nums text-[11px] ${
                          reviewDue
                            ? 'text-amber-700 dark:text-amber-400 font-medium'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {project.nextReview || '—'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                        {project.completedDate || '—'}
                      </td>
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

interface ProjectDetailViewProps {
  project: ProjectItem;
  projectTasks: TaskItem[];
  settings: WorkspaceSettings;
  onBack: () => void;
  onUpdate: (id: string, patch: Partial<ProjectItem>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onEditTask: (task: TaskItem) => void;
  onQuickUpdateTask: (id: string, patch: Partial<TaskItem>) => Promise<void>;
  onAddTask: () => void;
}

function ProjectDetailView({
  project,
  projectTasks,
  settings,
  onBack,
  onUpdate,
  onDelete,
  onEditTask,
  onQuickUpdateTask,
  onAddTask,
}: ProjectDetailViewProps) {
  const today = getTodayISO();
  const [name, setName] = useState(project.name);
  const [notes, setNotes] = useState(project.notes);
  const [urlLabel, setUrlLabel] = useState('');
  const [urlHref, setUrlHref] = useState('');
  const [urlError, setUrlError] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setName(project.name);
    setNotes(project.notes);
  }, [project.id, project.name, project.notes]);

  const doneCount = projectTasks.filter(isDone).length;
  const pct = projectTasks.length > 0 ? Math.round((doneCount / projectTasks.length) * 100) : 0;

  const handleSaveName = () => {
    const clean = name.trim();
    if (clean && clean !== project.name) {
      void onUpdate(project.id, { name: clean });
    } else if (!clean) {
      setName(project.name);
    }
  };

  const handleSaveNotes = () => {
    if (notes !== project.notes) {
      void onUpdate(project.id, { notes });
    }
  };

  const handleAddUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = urlHref.trim();
    if (!raw) return;
    const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const safe = getSafeHref(normalized);
    if (!safe) {
      setUrlError('Please enter a valid http:// or https:// URL.');
      return;
    }
    setUrlError('');
    let label = urlLabel.trim();
    if (!label) {
      try {
        label = new URL(safe).hostname.replace(/^www\./, '');
      } catch {
        label = safe;
      }
    }
    await onUpdate(project.id, { urls: [...project.urls, { label, url: safe }] });
    setUrlLabel('');
    setUrlHref('');
  };

  const handleRemoveUrl = async (index: number) => {
    const nextUrls = project.urls.filter((_, idx) => idx !== index);
    await onUpdate(project.id, { urls: nextUrls });
  };

  const inputClass =
    'w-full px-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/35';
  const labelClass = 'block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1';

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Back breadcrumb & header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          All Projects
        </button>

        <div className="flex items-center gap-2">
          <button
            onClick={() => void onUpdate(project.id, { lastReviewed: today, nextReview: addDaysISO(today, 7) })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <CalendarCheck className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
            Mark reviewed today
          </button>
          <button
            disabled={deleting}
            onClick={async () => {
              setDeleting(true);
              try {
                await onDelete(project.id);
              } finally {
                setDeleting(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md transition-colors disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete Project
          </button>
        </div>
      </div>

      {/* Project Overview Card */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
        {/* Editable Title + Status */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex-1 min-w-[240px]">
            <label htmlFor="project-detail-name" className="sr-only">
              Project Name
            </label>
            <input
              id="project-detail-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={handleSaveName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
              className="w-full text-xl font-semibold tracking-tight bg-transparent text-slate-900 dark:text-slate-50 border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-teal-600 focus:bg-white dark:focus:bg-slate-950 focus:outline-none rounded-md px-2 -ml-2 py-1"
            />
            <div className="flex items-center gap-3 mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span className="font-mono">{project.id}</span>
              <span aria-hidden="true">·</span>
              <span>
                {doneCount} of {projectTasks.length} tasks done ({pct}%)
              </span>
            </div>
          </div>

          <div className="w-40 shrink-0">
            <label htmlFor="project-detail-status" className={labelClass}>
              Project Status
            </label>
            <select
              id="project-detail-status"
              value={project.status}
              onChange={(e) => {
                const nextStatus = e.target.value as ProjectStatus;
                const patch: Partial<ProjectItem> = { status: nextStatus };
                if (nextStatus === 'Completed' && !project.completedDate) {
                  patch.completedDate = today;
                } else if (nextStatus !== 'Completed' && project.status === 'Completed') {
                  patch.completedDate = '';
                }
                void onUpdate(project.id, patch);
              }}
              className={`${inputClass} font-medium`}
            >
              {PROJECT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Date fields grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <label htmlFor="project-due-date" className={labelClass}>
              Project Due Date
            </label>
            <input
              id="project-due-date"
              type="date"
              value={project.dueDate}
              onChange={(e) => void onUpdate(project.id, { dueDate: e.target.value })}
              className={`${inputClass} font-mono`}
            />
          </div>
          <div>
            <label htmlFor="project-last-reviewed" className={labelClass}>
              Last Reviewed
            </label>
            <input
              id="project-last-reviewed"
              type="date"
              value={project.lastReviewed}
              onChange={(e) => {
                const val = e.target.value;
                void onUpdate(project.id, {
                  lastReviewed: val,
                  nextReview: val ? addDaysISO(val, 7) : '',
                });
              }}
              className={`${inputClass} font-mono`}
            />
          </div>
          <div>
            <label htmlFor="project-next-review" className={labelClass}>
              Next Review
            </label>
            <input
              id="project-next-review"
              type="date"
              value={project.nextReview}
              onChange={(e) => void onUpdate(project.id, { nextReview: e.target.value })}
              className={`${inputClass} font-mono`}
            />
          </div>
          <div>
            <label htmlFor="project-completed-date" className={labelClass}>
              Project Completed Date
            </label>
            <input
              id="project-completed-date"
              type="date"
              value={project.completedDate}
              onChange={(e) => void onUpdate(project.id, { completedDate: e.target.value })}
              className={`${inputClass} font-mono`}
            />
          </div>
        </div>

        {/* Notes & URLs split */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="lg:col-span-2">
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="project-notes" className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Project Notes
              </label>
              {notes !== project.notes && (
                <button
                  onClick={handleSaveNotes}
                  className="text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline"
                >
                  Save notes
                </button>
              )}
            </div>
            <AutoGrowTextarea
              id="project-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={handleSaveNotes}
              placeholder="Document project scope, decisions, stakeholders, and review notes..."
              className={`${inputClass} leading-relaxed`}
            />
          </div>

          <div className="space-y-3">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Project URLs ({project.urls.length})
            </div>

            {project.urls.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500">No links attached yet.</p>
            ) : (
              <ul className="space-y-1.5">
                {project.urls.map((item, idx) => {
                  const safe = getSafeHref(item.url);
                  if (!safe) return null;
                  return (
                    <li
                      key={`${item.url}-${idx}`}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border border-slate-200/80 dark:border-slate-800 text-xs"
                    >
                      <a
                        href={safe}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 text-teal-700 dark:text-teal-400 hover:underline truncate min-w-0"
                        title={safe}
                      >
                        <Link2 className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{item.label}</span>
                        <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
                      </a>
                      <button
                        onClick={() => void handleRemoveUrl(idx)}
                        className="text-slate-400 hover:text-rose-600 shrink-0"
                        aria-label={`Remove ${item.label}`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            <form onSubmit={(e) => void handleAddUrl(e)} className="space-y-2 pt-1">
              <input
                type="text"
                value={urlLabel}
                onChange={(e) => setUrlLabel(e.target.value)}
                placeholder="Label (optional)"
                className={inputClass}
              />
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={urlHref}
                  onChange={(e) => setUrlHref(e.target.value)}
                  placeholder="https://..."
                  className={inputClass}
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 rounded-md whitespace-nowrap"
                >
                  Add
                </button>
              </div>
              {urlError && <p className="text-[11px] text-rose-600 dark:text-rose-400">{urlError}</p>}
            </form>
          </div>
        </div>
      </section>

      {/* Tasks Table for this Project */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Tasks in {project.name}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Check Done to mark complete with today&apos;s date, or click any task to edit full details.
            </p>
          </div>
          <button
            onClick={onAddTask}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 rounded-md transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Task
          </button>
        </div>

        <TableView
          tasks={projectTasks}
          settings={settings}
          onEditTask={onEditTask}
          onQuickUpdate={onQuickUpdateTask}
          onCreateTask={onAddTask}
        />
      </section>
    </div>
  );
}
