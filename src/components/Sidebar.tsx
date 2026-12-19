import {
  AlertCircle,
  BarChart3,
  Briefcase,
  Calendar,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  Flag,
  FolderKanban,
  GraduationCap,
  Hourglass,
  Inbox,
  Kanban,
  LayoutDashboard,
  Layers,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Bookmark,
  Sun,
  Table2,
  Tag,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  DEFAULT_FILTER_AREAS,
  type ActiveFilter,
  type AppView,
  type PriorityCode,
  type SidebarFilterId,
  type WorkspaceSettings,
} from '../types/task.ts';

interface SidebarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  activeFilter: ActiveFilter;
  onSelectFilter: (patch: Partial<ActiveFilter>) => void;
  counts: Record<SidebarFilterId, number>;
  areaCounts: Record<string, number>;
  projects: string[];
  settings: WorkspaceSettings;
  isDark: boolean;
  onToggleTheme: () => void;
  onExportWorkbook: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeView,
  onSelectView,
  activeFilter,
  onSelectFilter,
  counts,
  areaCounts,
  projects,
  settings,
  isDark,
  onToggleTheme,
  onExportWorkbook,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const [priorityOpen, setPriorityOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [areasOpen, setAreasOpen] = useState(true);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sheetboard-sidebar-collapsed') === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('sheetboard-sidebar-collapsed', collapsed ? 'true' : 'false');
    } catch {
      // Ignore storage errors
    }
  }, [collapsed]);

  const handleFilterClick = (id: SidebarFilterId, isCollapsed: boolean) => {
    const patch: Partial<ActiveFilter> = { id };
    if (id !== 'priority') patch.priorityValue = undefined;
    if (id !== 'projects') patch.projectValue = undefined;
    if (id !== 'area') patch.areaValue = undefined;
    onSelectFilter(patch);

    onSelectView('table');
    if (!isCollapsed) {
      if (id === 'priority') setPriorityOpen((v) => !v);
      if (id === 'projects') setProjectsOpen((v) => !v);
      if (id === 'area') setAreasOpen((v) => !v);
    }
    onCloseMobile();
  };

  const navItems: Array<{ id: AppView; label: string; icon: typeof LayoutDashboard; keyHint: string }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, keyHint: '1' },
    { id: 'kanban', label: 'Kanban Board', icon: Kanban, keyHint: '2' },
    { id: 'table', label: 'Table View', icon: Table2, keyHint: '3' },
    { id: 'timeblocks', label: 'Time Blocks', icon: Calendar, keyHint: '4' },
    { id: 'projects', label: 'Projects', icon: FolderKanban, keyHint: '5' },
    { id: 'analytics', label: 'Analytics', icon: BarChart3, keyHint: '6' },
    { id: 'settings', label: 'Settings', icon: Settings, keyHint: '7' },
  ];

  const primaryFilters: Array<{
    id: SidebarFilterId;
    label: string;
    icon: typeof Inbox;
    urgent?: boolean;
    expandable?: boolean;
  }> = [
    { id: 'all', label: 'All Tasks', icon: Layers },
    { id: 'inbox', label: 'Inbox', icon: Inbox },
    { id: 'overdue', label: 'Overdue', icon: AlertCircle, urgent: true },
    { id: 'due-today', label: 'Due Today', icon: CalendarClock },
    { id: 'todo-today', label: 'To Do Today', icon: CalendarDays },
    { id: 'due-tomorrow', label: 'Due Tomorrow', icon: Clock },
    { id: 'priority', label: 'Priority', icon: Flag, expandable: true },
    { id: 'projects', label: 'Projects', icon: FolderKanban, expandable: true },
    { id: 'area', label: 'Area', icon: Tag, expandable: true },
    { id: 'ta-tasks', label: 'TA Tasks', icon: Users },
    { id: 'someday-maybe', label: 'Someday/Maybe', icon: Bookmark },
    { id: 'advising', label: 'Advising', icon: GraduationCap },
    { id: 'chair', label: 'Chair', icon: Briefcase },
    { id: 'waiting-on', label: 'Waiting On', icon: Hourglass },
    { id: 'completed', label: 'Completed', icon: CheckCircle2 },
  ];

  const renderContent = (isCollapsed: boolean) => (
    <div className="flex h-full flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 select-none">
      {/* Brand Header */}
      <div
        className={`flex items-center h-14 border-b border-slate-200 dark:border-slate-800 shrink-0 ${
          isCollapsed ? 'justify-center px-2' : 'justify-between px-4'
        }`}
      >
        <button
          onClick={() => {
            onSelectView('dashboard');
            onCloseMobile();
          }}
          title="SheetBoard Dashboard"
          className="flex items-center gap-2.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-teal-700 text-white font-semibold text-sm shrink-0">
            S
          </span>
          {!isCollapsed && (
            <span className="font-semibold text-[15px] tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
              SheetBoard
            </span>
          )}
        </button>

        {!isCollapsed && (
          <button
            onClick={() => setCollapsed(true)}
            className="hidden lg:inline-flex p-1.5 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Minimize sidebar"
            title="Minimize sidebar"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}

        <button
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Expand button when collapsed */}
      {isCollapsed && (
        <div className="hidden lg:flex justify-center py-2 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <button
            onClick={() => setCollapsed(false)}
            className="p-2 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Expand sidebar"
            title="Expand sidebar"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Scrollable nav & filters */}
      <div className={`flex-1 overflow-y-auto thin-scrollbar py-3 ${isCollapsed ? 'px-2 space-y-3' : 'px-3 space-y-5'}`}>
        {/* Workspace Navigation */}
        <div>
          {!isCollapsed && (
            <p className="px-2.5 mb-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Workspace
            </p>
          )}
          <nav className="space-y-0.5" aria-label="Workspace navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    onSelectView(item.id);
                    onCloseMobile();
                  }}
                  title={isCollapsed ? `${item.label} (${item.keyHint})` : undefined}
                  aria-label={isCollapsed ? item.label : undefined}
                  className={`w-full flex items-center rounded-md text-[13px] font-medium transition-colors whitespace-nowrap ${
                    isCollapsed ? 'justify-center p-2' : 'justify-between px-2.5 py-2'
                  } ${
                    isActive
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-50'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <span className={`flex items-center ${isCollapsed ? '' : 'gap-2.5 truncate'}`}>
                    <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-teal-700 dark:text-teal-400' : ''}`} />
                    {!isCollapsed && <span className="truncate">{item.label}</span>}
                  </span>
                  {!isCollapsed && (
                    <kbd className="hidden sm:inline-block font-mono text-[10px] text-slate-400 dark:text-slate-500">
                      {item.keyHint}
                    </kbd>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Smart Filters */}
        <div className={isCollapsed ? 'border-t border-slate-200 dark:border-slate-800 pt-3' : ''}>
          {!isCollapsed && (
            <p className="px-2.5 mb-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Filters
            </p>
          )}
          <div className="space-y-0.5" role="navigation" aria-label="Task filters">
            {primaryFilters.map((item) => {
              const Icon = item.icon;
              const isSelected = activeFilter.id === item.id && (activeView === 'kanban' || activeView === 'table');
              const count = counts[item.id] ?? 0;
              const isExpanded =
                !isCollapsed &&
                ((item.id === 'priority' && priorityOpen) ||
                  (item.id === 'projects' && projectsOpen) ||
                  (item.id === 'area' && areasOpen));

              return (
                <div key={item.id}>
                  <button
                    onClick={() => handleFilterClick(item.id, isCollapsed)}
                    title={isCollapsed ? `${item.label} (${count})` : undefined}
                    aria-label={isCollapsed ? `${item.label} (${count})` : undefined}
                    className={`relative w-full flex items-center rounded-md text-[13px] transition-colors whitespace-nowrap ${
                      isCollapsed ? 'justify-center p-2' : 'justify-between px-2.5 py-1.5'
                    } ${
                      isSelected
                        ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 font-medium'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <span className={`flex items-center ${isCollapsed ? '' : 'gap-2.5 min-w-0'}`}>
                      <Icon
                        className={`${isCollapsed ? 'h-4 w-4' : 'h-3.5 w-3.5'} shrink-0 ${
                          item.urgent && count > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : isSelected
                              ? 'text-teal-700 dark:text-teal-400'
                              : ''
                        }`}
                      />
                      {!isCollapsed && <span className="truncate">{item.label}</span>}
                    </span>

                    {isCollapsed && item.urgent && count > 0 && (
                      <span
                        className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-rose-500"
                        aria-hidden="true"
                      />
                    )}

                    {!isCollapsed && (
                      <span className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`font-mono text-[11px] tabular-nums ${
                            item.urgent && count > 0
                              ? 'text-rose-600 dark:text-rose-400 font-medium'
                              : isSelected
                                ? 'text-teal-700 dark:text-teal-300'
                                : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {count}
                        </span>
                        {item.expandable &&
                          (isExpanded ? (
                            <ChevronDown className="h-3 w-3 text-slate-400" />
                          ) : (
                            <ChevronRight className="h-3 w-3 text-slate-400" />
                          ))}
                      </span>
                    )}
                  </button>

                  {/* Priority Sub-filters */}
                  {!isCollapsed && item.id === 'priority' && priorityOpen && (
                    <div className="ml-6 mt-0.5 space-y-0.5 border-l border-slate-200 dark:border-slate-800 pl-2.5 py-1">
                      <button
                        onClick={() => {
                          onSelectFilter({ id: 'priority', priorityValue: 'all' });
                          onSelectView('table');
                          onCloseMobile();
                        }}
                        className={`w-full text-left px-2 py-1 rounded text-xs transition-colors ${
                          activeFilter.id === 'priority' && (!activeFilter.priorityValue || activeFilter.priorityValue === 'all')
                            ? 'text-teal-700 dark:text-teal-400 font-medium bg-slate-100/80 dark:bg-slate-800/70'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        All prioritized
                      </button>
                      {settings.priorityLabels.map((p) => (
                        <button
                          key={p.code}
                          onClick={() => {
                            onSelectFilter({ id: 'priority', priorityValue: p.code as PriorityCode });
                            onSelectView('table');
                            onCloseMobile();
                          }}
                          className={`w-full text-left px-2 py-1 rounded text-xs transition-colors ${
                            activeFilter.id === 'priority' && activeFilter.priorityValue === p.code
                              ? 'text-teal-700 dark:text-teal-400 font-medium bg-slate-100/80 dark:bg-slate-800/70'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          <span className="font-mono mr-1.5">{p.code}</span>
                          {p.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Projects Sub-filters */}
                  {!isCollapsed && item.id === 'projects' && projectsOpen && (
                    <div className="ml-6 mt-0.5 space-y-0.5 border-l border-slate-200 dark:border-slate-800 pl-2.5 py-1">
                      <button
                        onClick={() => {
                          onSelectFilter({ id: 'projects', projectValue: undefined });
                          onSelectView('table');
                          onCloseMobile();
                        }}
                        className={`w-full text-left px-2 py-1 rounded text-xs truncate transition-colors ${
                          activeFilter.id === 'projects' && !activeFilter.projectValue
                            ? 'text-teal-700 dark:text-teal-400 font-medium bg-slate-100/80 dark:bg-slate-800/70'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        All projects
                      </button>
                      {projects.length === 0 ? (
                        <p className="px-2 py-1 text-[11px] text-slate-400">No projects yet</p>
                      ) : (
                        projects.map((proj) => (
                          <button
                            key={proj}
                            onClick={() => {
                              onSelectFilter({ id: 'projects', projectValue: proj });
                              onSelectView('table');
                              onCloseMobile();
                            }}
                            className={`w-full text-left px-2 py-1 rounded text-xs truncate transition-colors ${
                              activeFilter.id === 'projects' && activeFilter.projectValue === proj
                                ? 'text-teal-700 dark:text-teal-400 font-medium bg-slate-100/80 dark:bg-slate-800/70'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                            }`}
                            title={proj}
                          >
                            {proj}
                          </button>
                        ))
                      )}
                    </div>
                  )}

                  {/* Area Sub-filters */}
                  {!isCollapsed && item.id === 'area' && areasOpen && (
                    <div className="ml-6 mt-0.5 space-y-0.5 border-l border-slate-200 dark:border-slate-800 pl-2.5 py-1">
                      {DEFAULT_FILTER_AREAS.map((areaCode) => {
                        const isAreaActive =
                          activeFilter.id === 'area' &&
                          activeFilter.areaValue?.toLowerCase() === areaCode.toLowerCase();
                        const areaCount = areaCounts[areaCode] ?? 0;
                        return (
                          <button
                            key={areaCode}
                            onClick={() => {
                              onSelectFilter({ id: 'area', areaValue: areaCode, priorityValue: undefined, projectValue: undefined });
                              onSelectView('table');
                              onCloseMobile();
                            }}
                            className={`w-full flex items-center justify-between px-2 py-1 rounded text-xs transition-colors ${
                              isAreaActive
                                ? 'text-teal-700 dark:text-teal-400 font-medium bg-slate-100/80 dark:bg-slate-800/70'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                            }`}
                          >
                            <span className="truncate">{areaCode}</span>
                            <span className="font-mono text-[10.5px] tabular-nums text-slate-400 dark:text-slate-500">
                              {areaCount}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom Utility Actions */}
      <div className={`border-t border-slate-200 dark:border-slate-800 space-y-1 shrink-0 ${isCollapsed ? 'p-2' : 'p-3'}`}>
        <button
          onClick={onExportWorkbook}
          title={isCollapsed ? 'Export Excel (.xlsx)' : undefined}
          aria-label={isCollapsed ? 'Export Excel (.xlsx)' : undefined}
          className={`w-full flex items-center rounded-md text-[13px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors ${
            isCollapsed ? 'justify-center p-2' : 'gap-2.5 px-2.5 py-2'
          }`}
        >
          <Download className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" />
          {!isCollapsed && <span className="truncate">Export Excel (.xlsx)</span>}
        </button>
        <button
          onClick={onToggleTheme}
          title={isCollapsed ? (isDark ? 'Light mode (D)' : 'Dark mode (D)') : undefined}
          aria-label={isCollapsed ? (isDark ? 'Switch to light mode' : 'Switch to dark mode') : undefined}
          className={`w-full flex items-center rounded-md text-[13px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors ${
            isCollapsed ? 'justify-center p-2' : 'justify-between px-2.5 py-2'
          }`}
        >
          <span className={`flex items-center ${isCollapsed ? '' : 'gap-2.5'}`}>
            {isDark ? <Sun className="h-4 w-4 shrink-0" /> : <Moon className="h-4 w-4 shrink-0" />}
            {!isCollapsed && <span>{isDark ? 'Light mode' : 'Dark mode'}</span>}
          </span>
          {!isCollapsed && <kbd className="font-mono text-[10px] text-slate-400">D</kbd>}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside
        className={`hidden lg:block shrink-0 h-screen sticky top-0 z-20 transition-[width] duration-200 ${
          collapsed ? 'w-16' : 'w-64'
        }`}
      >
        {renderContent(collapsed)}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] h-full shadow-xl z-10">
            {renderContent(false)}
          </aside>
        </div>
      )}
    </>
  );
}
