export type PriorityCode = '1' | '2' | '3' | '';
export type SomedayValue = 'yes' | 'no';

export type RecurrenceFrequency =
  | 'none'
  | 'daily'
  | 'weekdays'
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'yearly';

export const RECURRENCE_OPTIONS: Array<{ value: RecurrenceFrequency; label: string; unit: string }> = [
  { value: 'none', label: 'Does not repeat', unit: '' },
  { value: 'daily', label: 'Daily', unit: 'day' },
  { value: 'weekdays', label: 'Weekdays (Mon–Fri)', unit: 'weekday' },
  { value: 'weekly', label: 'Weekly', unit: 'week' },
  { value: 'biweekly', label: 'Every 2 weeks', unit: '2 weeks' },
  { value: 'monthly', label: 'Monthly', unit: 'month' },
  { value: 'yearly', label: 'Yearly', unit: 'year' },
];

export const WEEKDAY_OPTIONS: Array<{ value: number; short: string; label: string }> = [
  { value: 0, short: 'S', label: 'Sun' },
  { value: 1, short: 'M', label: 'Mon' },
  { value: 2, short: 'T', label: 'Tue' },
  { value: 3, short: 'W', label: 'Wed' },
  { value: 4, short: 'T', label: 'Thu' },
  { value: 5, short: 'F', label: 'Fri' },
  { value: 6, short: 'S', label: 'Sat' },
];

export interface TaskItem {
  id: string;
  doDate: string;          // Excel column: DoDate (YYYY-MM-DD)
  dueDate: string;         // Excel column: DueDate (YYYY-MM-DD)
  priority: PriorityCode;  // Excel column: 123 (1, 2, 3)
  area: string;            // Excel column: Area
  task: string;            // Excel column: Task
  notes: string;           // Excel column: Notes
  project: string;         // Excel column: Project
  assignedTo: string;      // Excel column: AssignedTo
  assignedEmail: string;   // Excel column: AssignedEmail
  waitingOn: string;       // Excel column: WaitingOn
  context: string;         // Excel column: Context
  url: string;             // Excel column: URL
  somedayMaybe: SomedayValue; // Excel column: Someday/Maybe (yes/no)
  status: string;          // Excel column: Status
  createdDate: string;     // Excel column: Created date (YYYY-MM-DD)
  doneDate: string;        // Excel column: Done Date (YYYY-MM-DD)
  tags: string[];          // Excel column: Tags (comma-separated)
  order: number;           // Row order within status column
  recurrence: RecurrenceFrequency; // Excel column: Recurrence
  recurrenceInterval: number;      // Excel column: RecurrenceInterval (>= 1)
  recurrenceEndDate: string;       // Excel column: RecurrenceEndDate (YYYY-MM-DD optional)
  recurrenceDays: number[];        // Excel column: RecurrenceDays (0=Sun..6=Sat)
}

export interface PriorityLabelConfig {
  code: '1' | '2' | '3';
  label: string;
  color: 'crimson' | 'amber' | 'teal' | 'slate';
}

export interface TagConfig {
  name: string;
  color: 'teal' | 'blue' | 'amber' | 'crimson' | 'violet' | 'slate';
}

export interface WorkspaceSettings {
  statuses: string[];
  areas: string[];
  contexts: string[];
  priorityLabels: PriorityLabelConfig[];
  tags: TagConfig[];
  defaultAssignee: string;
  defaultEmail: string;
}

export interface WorkbookMeta {
  fileName: string;
  lastModified: string;
  sheetNames: string[];
  rowCount: number;
  connectedClients?: number;
}

export type ProjectStatus = 'Active' | 'On Hold' | 'Completed' | 'Archived';

export interface ProjectUrl {
  label: string;
  url: string;
}

export interface ProjectItem {
  id: string;
  name: string;
  notes: string;
  status: ProjectStatus;
  dueDate: string;        // YYYY-MM-DD
  urls: ProjectUrl[];
  lastReviewed: string;   // YYYY-MM-DD
  nextReview: string;     // YYYY-MM-DD
  completedDate: string;  // YYYY-MM-DD
}

export const PROJECT_STATUSES: ProjectStatus[] = ['Active', 'On Hold', 'Completed', 'Archived'];

export const PROJECT_EXCEL_HEADERS = [
  'ID',
  'Project',
  'Notes',
  'Status',
  'DueDate',
  'URLs',
  'LastReviewed',
  'NextReview',
  'CompletedDate',
] as const;

export type TimeBlockCategory = 'Task' | 'Focus' | 'Meeting' | 'Advising' | 'Teaching' | 'Admin';

export const TIMEBLOCK_CATEGORIES: TimeBlockCategory[] = [
  'Task',
  'Focus',
  'Meeting',
  'Advising',
  'Teaching',
  'Admin',
];

export interface TimeBlockItem {
  id: string;
  date: string;             // YYYY-MM-DD
  startTime: string;        // HH:mm (24h, e.g. "09:30")
  durationMinutes: number;  // Multiple of 15 (min 15)
  title: string;
  taskId: string;           // Optional linked TaskItem.id
  category: TimeBlockCategory;
  notes: string;
  completed: boolean;
}

export const TIMEBLOCK_EXCEL_HEADERS = [
  'ID',
  'Date',
  'StartTime',
  'EndTime',
  'DurationMinutes',
  'Title',
  'TaskID',
  'Category',
  'Notes',
  'Completed',
] as const;

export interface WorkbookPayload {
  tasks: TaskItem[];
  projects: ProjectItem[];
  timeBlocks: TimeBlockItem[];
  settings: WorkspaceSettings;
  meta: WorkbookMeta;
}

export type AppView = 'dashboard' | 'kanban' | 'table' | 'timeblocks' | 'projects' | 'analytics' | 'settings';

export const DEFAULT_FILTER_AREAS = ['IK', 'DFWT', 'PX', 'KP1', 'S&S', 'KP2', 'AK', 'SSC'] as const;

export type SidebarFilterId =
  | 'all'
  | 'inbox'
  | 'overdue'
  | 'due-today'
  | 'todo-today'
  | 'due-tomorrow'
  | 'priority'
  | 'projects'
  | 'area'
  | 'ta-tasks'
  | 'someday-maybe'
  | 'advising'
  | 'chair'
  | 'waiting-on'
  | 'completed';

export interface ActiveFilter {
  id: SidebarFilterId;
  priorityValue?: PriorityCode | 'all';
  projectValue?: string;
  areaValue?: string;
  dateStart?: string;
  dateEnd?: string;
  dateFilterByDo?: boolean;
  dateFilterByDue?: boolean;
  search: string;
  tagFilter: string;
}

export const DEFAULT_SETTINGS: WorkspaceSettings = {
  statuses: ['Backlog', 'To Do', 'In Progress', 'Waiting', 'Notes', 'Done'],
  areas: [...DEFAULT_FILTER_AREAS, 'Chair', 'Advising', 'Teaching', 'Research', 'Service', 'Admin'],
  contexts: ['@Office', '@Computer', '@Email', '@Meeting', '@Phone', '@Campus'],
  priorityLabels: [
    { code: '1', label: 'Urgent', color: 'crimson' },
    { code: '2', label: 'High', color: 'amber' },
    { code: '3', label: 'Normal', color: 'teal' },
  ],
  tags: [
    { name: 'Curriculum', color: 'teal' },
    { name: 'Accreditation', color: 'violet' },
    { name: 'Grading', color: 'amber' },
    { name: 'Budget', color: 'crimson' },
    { name: 'Faculty', color: 'blue' },
    { name: 'Student', color: 'slate' },
  ],
  defaultAssignee: 'Dr. Stross',
  defaultEmail: 'ddstross@seu.edu',
};

export const EXCEL_HEADERS = [
  'ID',
  'DoDate',
  'DueDate',
  '123',
  'Area',
  'Task',
  'Notes',
  'Project',
  'AssignedTo',
  'AssignedEmail',
  'WaitingOn',
  'Context',
  'URL',
  'Someday/Maybe',
  'Status',
  'Created date',
  'Done Date',
  'Tags',
  'Order',
  'Recurrence',
  'RecurrenceInterval',
  'RecurrenceEndDate',
  'RecurrenceDays',
] as const;

export type SortDirection = 'asc' | 'desc';

export type TaskSortField =
  | 'default'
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
  | 'somedayMaybe'
  | 'status'
  | 'createdDate'
  | 'doneDate'
  | 'recurrence';
