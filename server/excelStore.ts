import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import * as XLSX from 'xlsx';
import {
  DEFAULT_SETTINGS,
  EXCEL_HEADERS,
  PROJECT_EXCEL_HEADERS,
  PROJECT_STATUSES,
  RECURRENCE_OPTIONS,
  TIMEBLOCK_CATEGORIES,
  TIMEBLOCK_EXCEL_HEADERS,
  type PriorityCode,
  type ProjectItem,
  type ProjectStatus,
  type ProjectUrl,
  type RecurrenceFrequency,
  type SomedayValue,
  type TaskItem,
  type TimeBlockCategory,
  type TimeBlockItem,
  type WorkbookMeta,
  type WorkbookPayload,
  type WorkspaceSettings,
} from '../src/types/task.ts';
import {
  computeNextOccurrenceDates,
  normalizeRecurrenceDays,
  serializeRecurrenceDays,
} from '../src/utils/recurrence.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const WORKBOOK_PATH = path.resolve(DATA_DIR, 'tasks.xlsx');
const TASKS_SHEET = 'Tasks';
const PROJECTS_SHEET = 'Projects';
const TIMEBLOCKS_SHEET = 'TimeBlocks';
const SETTINGS_SHEET = 'Settings';

// Ensure file paths remain strictly inside data/
function assertSafeDataPath(target: string): void {
  const resolved = path.resolve(target);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid workbook path outside data directory.');
  }
}

export function formatLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(base: Date, days: number): string {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
  return formatLocalDate(next);
}

function normalizeDateString(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return formatLocalDate(raw);
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Excel serial date
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }
  const str = String(raw).trim();
  if (!str) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const slashMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(str);
  if (slashMatch) {
    const mm = slashMatch[1].padStart(2, '0');
    const dd = slashMatch[2].padStart(2, '0');
    const yy = slashMatch[3].length === 2 ? `20${slashMatch[3]}` : slashMatch[3];
    return `${yy}-${mm}-${dd}`;
  }
  const parsedDate = new Date(str);
  if (!Number.isNaN(parsedDate.getTime())) {
    return formatLocalDate(parsedDate);
  }
  return '';
}

function normalizePriority(raw: unknown): PriorityCode {
  const str = String(raw ?? '').trim();
  if (str === '1' || str === '2' || str === '3') return str;
  if (/high|p2/i.test(str)) return '2';
  if (/urgent|critical|p1/i.test(str)) return '1';
  if (/normal|low|p3/i.test(str)) return '3';
  return '';
}

function normalizeSomeday(raw: unknown): SomedayValue {
  const str = String(raw ?? '').trim().toLowerCase();
  if (str === 'yes' || str === 'y' || str === 'true' || str === '1') return 'yes';
  return 'no';
}

function sanitizeSafeUrl(raw: unknown): string {
  const str = String(raw ?? '').trim();
  if (!str) return '';
  try {
    const parsed = new URL(str);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

function sanitizeText(raw: unknown, maxLen = 1000): string {
  return String(raw ?? '').trim().slice(0, maxLen);
}

function generateId(): string {
  return `SB-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function normalizeRecurrence(raw: unknown): RecurrenceFrequency {
  const str = String(raw ?? '').trim().toLowerCase();
  if (!str || str === 'none' || str === 'no' || str === 'never') return 'none';
  if (str === 'weekday' || str === 'weekdays' || str === 'mon-fri') return 'weekdays';
  if (str === 'biweekly' || str === 'every 2 weeks' || str === 'fortnightly') return 'biweekly';
  const match = RECURRENCE_OPTIONS.find((o) => o.value === str || o.label.toLowerCase() === str);
  return match ? match.value : 'none';
}

function normalizeRecurrenceInterval(raw: unknown): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(365, n);
}

export function sanitizeTaskInput(input: Record<string, unknown>, existing?: TaskItem): TaskItem {
  const today = formatLocalDate(new Date());
  const nextStatus = sanitizeText(input.status ?? existing?.status ?? 'To Do', 60) || 'To Do';
  const prevStatus = existing?.status ?? '';
  let doneDate = input.doneDate !== undefined ? normalizeDateString(input.doneDate) : (existing?.doneDate ?? '');

  if (nextStatus.toLowerCase() === 'done' && prevStatus.toLowerCase() !== 'done' && !doneDate) {
    doneDate = today;
  } else if (nextStatus.toLowerCase() !== 'done' && prevStatus.toLowerCase() === 'done' && input.doneDate === undefined) {
    doneDate = '';
  }

  let tags: string[] = existing?.tags ?? [];
  if (Array.isArray(input.tags)) {
    tags = input.tags
      .map((t) => sanitizeText(t, 40))
      .filter(Boolean)
      .slice(0, 12);
  } else if (typeof input.tags === 'string') {
    tags = input.tags
      .split(',')
      .map((t) => sanitizeText(t, 40))
      .filter(Boolean)
      .slice(0, 12);
  }

  const orderRaw = input.order ?? existing?.order ?? 0;
  const order = Number.isFinite(Number(orderRaw)) ? Number(orderRaw) : 0;

  const recurrence =
    input.recurrence !== undefined ? normalizeRecurrence(input.recurrence) : (existing?.recurrence ?? 'none');
  const recurrenceInterval =
    input.recurrenceInterval !== undefined
      ? normalizeRecurrenceInterval(input.recurrenceInterval)
      : (existing?.recurrenceInterval ?? 1);
  const recurrenceEndDate =
    input.recurrenceEndDate !== undefined
      ? normalizeDateString(input.recurrenceEndDate)
      : (existing?.recurrenceEndDate ?? '');
  const recurrenceDays =
    input.recurrenceDays !== undefined
      ? normalizeRecurrenceDays(input.recurrenceDays)
      : (existing?.recurrenceDays ?? []);

  return {
    id: existing?.id ?? (sanitizeText(input.id, 40) || generateId()),
    doDate: input.doDate !== undefined ? normalizeDateString(input.doDate) : (existing?.doDate ?? ''),
    dueDate: input.dueDate !== undefined ? normalizeDateString(input.dueDate) : (existing?.dueDate ?? ''),
    priority: input.priority !== undefined ? normalizePriority(input.priority) : (existing?.priority ?? ''),
    area: input.area !== undefined ? sanitizeText(input.area, 80) : (existing?.area ?? ''),
    task: input.task !== undefined ? sanitizeText(input.task, 240) : (existing?.task ?? 'Untitled Task'),
    notes: input.notes !== undefined ? sanitizeText(input.notes, 4000) : (existing?.notes ?? ''),
    project: input.project !== undefined ? sanitizeText(input.project, 120) : (existing?.project ?? ''),
    assignedTo: input.assignedTo !== undefined ? sanitizeText(input.assignedTo, 120) : (existing?.assignedTo ?? ''),
    assignedEmail: input.assignedEmail !== undefined ? sanitizeText(input.assignedEmail, 160) : (existing?.assignedEmail ?? ''),
    waitingOn: input.waitingOn !== undefined ? sanitizeText(input.waitingOn, 160) : (existing?.waitingOn ?? ''),
    context: input.context !== undefined ? sanitizeText(input.context, 80) : (existing?.context ?? ''),
    url: input.url !== undefined ? sanitizeSafeUrl(input.url) : (existing?.url ?? ''),
    somedayMaybe: input.somedayMaybe !== undefined ? normalizeSomeday(input.somedayMaybe) : (existing?.somedayMaybe ?? 'no'),
    status: nextStatus,
    createdDate: input.createdDate !== undefined ? (normalizeDateString(input.createdDate) || today) : (existing?.createdDate || today),
    doneDate,
    tags,
    order,
    recurrence,
    recurrenceInterval,
    recurrenceEndDate,
    recurrenceDays: recurrence === 'weekly' || recurrence === 'biweekly' ? recurrenceDays : [],
  };
}

export function spawnNextRecurringTask(
  before: TaskItem,
  after: TaskItem,
  settings: WorkspaceSettings,
  currentTasks: TaskItem[]
): TaskItem | null {
  const wasDone = before.status.trim().toLowerCase() === 'done';
  const isNowDone = after.status.trim().toLowerCase() === 'done';
  if (wasDone || !isNowDone) return null;
  if (after.recurrence === 'none') return null;

  const today = formatLocalDate(new Date());
  const nextDates = computeNextOccurrenceDates(after, today);
  if (!nextDates) return null;

  const reopenStatus =
    settings.statuses.find((s) => s.toLowerCase() === 'to do') ??
    settings.statuses.find((s) => s.toLowerCase() !== 'done') ??
    'To Do';
  const sameStatusCount = currentTasks.filter((t) => t.status === reopenStatus).length;

  return sanitizeTaskInput({
    doDate: nextDates.doDate,
    dueDate: nextDates.dueDate,
    priority: after.priority,
    area: after.area,
    task: after.task,
    notes: after.notes,
    project: after.project,
    assignedTo: after.assignedTo,
    assignedEmail: after.assignedEmail,
    waitingOn: '',
    context: after.context,
    url: after.url,
    somedayMaybe: 'no',
    status: reopenStatus,
    createdDate: today,
    doneDate: '',
    tags: [...after.tags],
    order: sameStatusCount,
    recurrence: after.recurrence,
    recurrenceInterval: after.recurrenceInterval,
    recurrenceEndDate: after.recurrenceEndDate,
    recurrenceDays: [...after.recurrenceDays],
  });
}

function generateProjectId(): string {
  return `PRJ-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function normalizeProjectStatus(raw: unknown): ProjectStatus {
  const str = String(raw ?? '').trim().toLowerCase();
  const match = PROJECT_STATUSES.find((s) => s.toLowerCase() === str);
  return match ?? 'Active';
}

function sanitizeProjectUrls(raw: unknown): ProjectUrl[] {
  let candidates: Array<{ label?: unknown; url?: unknown }> = [];
  if (Array.isArray(raw)) {
    candidates = raw.filter((item): item is { label?: unknown; url?: unknown } => Boolean(item && typeof item === 'object'));
  } else if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          candidates = parsed.filter((item): item is { label?: unknown; url?: unknown } => Boolean(item && typeof item === 'object'));
        }
      } catch {
        candidates = [];
      }
    } else {
      // Human-readable lines: "Label | https://..." or plain "https://..."
      candidates = trimmed
        .split(/\r?\n|;\s+/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const sepIdx = line.indexOf('|');
          if (sepIdx !== -1) {
            return { label: line.slice(0, sepIdx).trim(), url: line.slice(sepIdx + 1).trim() };
          }
          return { label: '', url: line };
        });
    }
  }

  const out: ProjectUrl[] = [];
  for (const item of candidates.slice(0, 30)) {
    const safeUrl = sanitizeSafeUrl(item.url);
    if (!safeUrl) continue;
    const rawLabel = sanitizeText(item.label, 80);
    let fallbackLabel = safeUrl;
    try {
      fallbackLabel = new URL(safeUrl).hostname.replace(/^www\./, '');
    } catch {
      fallbackLabel = safeUrl;
    }
    out.push({ label: rawLabel || fallbackLabel, url: safeUrl });
  }
  return out;
}

function serializeProjectUrls(urls: ProjectUrl[]): string {
  return urls.map((u) => `${u.label} | ${u.url}`).join('\n');
}

export function sanitizeProjectInput(input: Record<string, unknown>, existing?: ProjectItem): ProjectItem {
  const today = formatLocalDate(new Date());
  const nextStatus = input.status !== undefined ? normalizeProjectStatus(input.status) : (existing?.status ?? 'Active');
  const prevStatus = existing?.status ?? 'Active';
  let completedDate = input.completedDate !== undefined ? normalizeDateString(input.completedDate) : (existing?.completedDate ?? '');

  if (nextStatus === 'Completed' && prevStatus !== 'Completed' && !completedDate) {
    completedDate = today;
  } else if (nextStatus !== 'Completed' && prevStatus === 'Completed' && input.completedDate === undefined) {
    completedDate = '';
  }

  const lastReviewed =
    input.lastReviewed !== undefined
      ? normalizeDateString(input.lastReviewed)
      : (existing?.lastReviewed ?? '');
  let nextReview =
    input.nextReview !== undefined
      ? normalizeDateString(input.nextReview)
      : (existing?.nextReview ?? '');

  if (input.lastReviewed !== undefined && input.nextReview === undefined) {
    if (lastReviewed) {
      const [y, m, d] = lastReviewed.split('-').map(Number);
      if (y && m && d) {
        nextReview = addDays(new Date(y, m - 1, d), 7);
      }
    } else if (existing?.lastReviewed) {
      nextReview = '';
    }
  }

  return {
    id: existing?.id ?? (sanitizeText(input.id, 40) || generateProjectId()),
    name: input.name !== undefined ? sanitizeText(input.name, 120) : (existing?.name ?? 'Untitled Project'),
    notes: input.notes !== undefined ? sanitizeText(input.notes, 8000) : (existing?.notes ?? ''),
    status: nextStatus,
    dueDate: input.dueDate !== undefined ? normalizeDateString(input.dueDate) : (existing?.dueDate ?? ''),
    urls: input.urls !== undefined ? sanitizeProjectUrls(input.urls) : (existing?.urls ?? []),
    lastReviewed,
    nextReview,
    completedDate,
  };
}

export function buildSeedProjects(): ProjectItem[] {
  const now = new Date();
  return [
    {
      id: 'PRJ-101',
      name: 'Spring Scheduling',
      notes: 'Department course schedule, adjunct teaching load verification, room assignments, and peer observation wrap-up before registrar lock.',
      status: 'Active',
      dueDate: addDays(now, 12),
      urls: [
        { label: 'Course Catalog', url: 'https://www.seu.edu' },
        { label: 'Outlook Calendar', url: 'https://outlook.office.com' },
      ],
      lastReviewed: addDays(now, -2),
      nextReview: addDays(now, 5),
      completedDate: '',
    },
    {
      id: 'PRJ-102',
      name: 'FY27 Budget',
      notes: 'Capital equipment requests (oscilloscopes, fume hood sensors), lab consumables variance memo, and vendor quote tracking.',
      status: 'Active',
      dueDate: addDays(now, 20),
      urls: [{ label: 'Finance Portal', url: 'https://outlook.office.com' }],
      lastReviewed: addDays(now, -6),
      nextReview: addDays(now, 1),
      completedDate: '',
    },
    {
      id: 'PRJ-103',
      name: 'Senior Advising',
      notes: 'Graduation audits, transfer credit substitutions, independent study contracts, and pre-registration group Q&A planning.',
      status: 'Active',
      dueDate: addDays(now, 15),
      urls: [],
      lastReviewed: addDays(now, -1),
      nextReview: addDays(now, 6),
      completedDate: '',
    },
    {
      id: 'PRJ-104',
      name: 'Course Delivery',
      notes: 'Weekly lab prep coordination with TA, LMS grading cadence, quiz station calibration, and exam answer key releases.',
      status: 'Active',
      dueDate: addDays(now, 28),
      urls: [],
      lastReviewed: addDays(now, -3),
      nextReview: addDays(now, 4),
      completedDate: '',
    },
    {
      id: 'PRJ-105',
      name: 'SACSCOC Accreditation',
      notes: 'Assessment artifacts, updated faculty CV packets, syllabus archive, and DFW intervention reports for compliance binder.',
      status: 'Active',
      dueDate: addDays(now, 45),
      urls: [],
      lastReviewed: addDays(now, -5),
      nextReview: addDays(now, 9),
      completedDate: '',
    },
    {
      id: 'PRJ-106',
      name: 'Curriculum Innovation',
      notes: 'Exploratory ideas for interdisciplinary data ethics seminar with Philosophy department for Fall rollout.',
      status: 'On Hold',
      dueDate: '',
      urls: [],
      lastReviewed: addDays(now, -14),
      nextReview: addDays(now, 16),
      completedDate: '',
    },
    {
      id: 'PRJ-107',
      name: 'Outreach',
      notes: 'Summer alumni newsletter spotlights, graduate placement highlights, and prospective student tours.',
      status: 'On Hold',
      dueDate: '',
      urls: [],
      lastReviewed: addDays(now, -18),
      nextReview: addDays(now, 21),
      completedDate: '',
    },
  ];
}

function projectToRow(p: ProjectItem): Record<string, string> {
  return {
    ID: p.id,
    Project: p.name,
    Notes: p.notes,
    Status: p.status,
    DueDate: p.dueDate,
    URLs: serializeProjectUrls(p.urls),
    LastReviewed: p.lastReviewed,
    NextReview: p.nextReview,
    CompletedDate: p.completedDate,
  };
}

function rowToProject(row: Record<string, unknown>): ProjectItem {
  const rawId = findHeaderValue(row, ['ID', 'ProjectID', 'Key']);
  return sanitizeProjectInput({
    id: rawId ? sanitizeText(rawId, 40) : generateProjectId(),
    name: findHeaderValue(row, ['Project', 'Name', 'Title']) ?? 'Untitled Project',
    notes: findHeaderValue(row, ['Notes', 'Note', 'Description']),
    status: findHeaderValue(row, ['Status', 'Stage']) ?? 'Active',
    dueDate: findHeaderValue(row, ['DueDate', 'Due Date', 'Deadline']),
    urls: findHeaderValue(row, ['URLs', 'URL', 'Links']),
    lastReviewed: findHeaderValue(row, ['LastReviewed', 'Last Reviewed']),
    nextReview: findHeaderValue(row, ['NextReview', 'Next Review']),
    completedDate: findHeaderValue(row, ['CompletedDate', 'Completed Date', 'Done Date']),
  });
}

function mergeProjectsWithTaskNames(existing: ProjectItem[], tasks: TaskItem[]): ProjectItem[] {
  const map = new Map<string, ProjectItem>();
  for (const p of existing) {
    if (p.name.trim()) map.set(p.name.trim().toLowerCase(), p);
  }
  const result = [...existing];
  const seedLookup = new Map(buildSeedProjects().map((p) => [p.name.toLowerCase(), p]));

  for (const t of tasks) {
    const name = t.project.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (!map.has(key)) {
      const seeded = seedLookup.get(key);
      const created = seeded
        ? { ...seeded, name }
        : sanitizeProjectInput({ name, status: 'Active' });
      result.push(created);
      map.set(key, created);
    }
  }
  return result;
}

export function buildSeedTasks(): TaskItem[] {
  const now = new Date();
  const today = formatLocalDate(now);
  const tomorrow = addDays(now, 1);

  return [
    {
      id: 'SB-101',
      doDate: today,
      dueDate: today,
      priority: '1',
      area: 'Chair',
      task: 'Finalize Spring course staffing roster for Dean review',
      notes: 'Verify adjunct load caps and confirm lab section coverage for BIO-204 and CS-110 before submitting PDF.',
      project: 'Spring Scheduling',
      assignedTo: 'Dr. Stross',
      assignedEmail: 'ddstross@seu.edu',
      waitingOn: '',
      context: '@Office',
      url: 'https://outlook.office.com',
      somedayMaybe: 'no',
      status: 'In Progress',
      createdDate: addDays(now, -5),
      doneDate: '',
      tags: ['Faculty', 'Curriculum'],
      order: 0,
      recurrence: 'none',
      recurrenceInterval: 1,
      recurrenceEndDate: '',
      recurrenceDays: [],
    },
    {
      id: 'SB-102',
      doDate: addDays(now, -3),
      dueDate: addDays(now, -2),
      priority: '1',
      area: 'Chair',
      task: 'Submit annual department equipment budget variance memo',
      notes: 'Include replacement oscilloscope quotes and reconcile lab consumables line item.',
      project: 'FY27 Budget',
      assignedTo: 'Dr. Stross',
      assignedEmail: 'ddstross@seu.edu',
      waitingOn: '',
      context: '@Computer',
      url: '',
      somedayMaybe: 'no',
      status: 'To Do',
      createdDate: addDays(now, -12),
      doneDate: '',
      tags: ['Budget'],
      order: 0,
      recurrence: 'none',
      recurrenceInterval: 1,
      recurrenceEndDate: '',
      recurrenceDays: [],
    },
    {
      id: 'SB-103',
      doDate: today,
      dueDate: addDays(now, 2),
      priority: '2',
      area: 'Advising',
      task: 'Clear graduation audit holds for senior cohort',
      notes: 'Four transfer students need upper-division elective substitutions signed off in DegreeWorks.',
      project: 'Senior Advising',
      assignedTo: 'Dr. Stross',
      assignedEmail: 'ddstross@seu.edu',
      waitingOn: '',
      context: '@Office',
      url: '',
      somedayMaybe: 'no',
      status: 'To Do',
      createdDate: addDays(now, -4),
      doneDate: '',
      tags: ['Student'],
      order: 1,
      recurrence: 'none',
      recurrenceInterval: 1,
      recurrenceEndDate: '',
      recurrenceDays: [],
    },
    {
      id: 'SB-104',
      doDate: today,
      dueDate: tomorrow,
      priority: '2',
      area: 'Teaching',
      task: 'Grade Lab 6 practical reports and post rubric feedback',
      notes: 'Section 02 submissions are ready in LMS. Flag any missing safety checklists.',
      project: 'Course Delivery',
      assignedTo: 'TA',
      assignedEmail: 'ta-science@seu.edu',
      waitingOn: '',
      context: '@Computer',
      url: '',
      somedayMaybe: 'no',
      status: 'In Progress',
      createdDate: addDays(now, -3),
      doneDate: '',
      tags: ['Grading', 'Student'],
      order: 1,
      recurrence: 'none',
      recurrenceInterval: 1,
      recurrenceEndDate: '',
      recurrenceDays: [],
    },
    {
      id: 'SB-105',
      doDate: tomorrow,
      dueDate: tomorrow,
      priority: '2',
      area: 'Teaching',
      task: 'Prepare microscopy stations for Thursday lab quiz',
      notes: 'Calibrate oil immersion objectives and label specimen trays 1 through 18.',
      project: 'Course Delivery',
      assignedTo: 'TA',
      assignedEmail: 'ta-science@seu.edu',
      waitingOn: '',
      context: '@Campus',
      url: '',
      somedayMaybe: 'no',
      status: 'To Do',
      createdDate: addDays(now, -2),
      doneDate: '',
      tags: ['Grading'],
      order: 2,
      recurrence: 'none',
      recurrenceInterval: 1,
      recurrenceEndDate: '',
      recurrenceDays: [],
    },
    {
      id: 'SB-106',
      doDate: '',
      dueDate: '',
      priority: '3',
      area: 'Service',
      task: 'Review draft agenda for Faculty Senate library committee',
      notes: 'Captured quickly from email thread—schedule date after dean meeting.',
      project: '',
      assignedTo: 'Dr. Stross',
      assignedEmail: 'ddstross@seu.edu',
      waitingOn: '',
      context: '@Email',
      url: '',
      somedayMaybe: 'no',
      status: 'Backlog',
      createdDate: today,
      doneDate: '',
      tags: ['Faculty'],
      order: 0,
      recurrence: 'none',
      recurrenceInterval: 1,
      recurrenceEndDate: '',
      recurrenceDays: [],
    },
    {
      id: 'SB-107',
      doDate: '',
      dueDate: '',
      priority: '2',
      area: 'Advising',
      task: 'Respond to prospective honors student inquiry about research track',
      notes: 'Share link to summer fellowship timeline and invite to open advising hours.',
      project: '',
      assignedTo: 'Dr. Stross',
      assignedEmail: 'ddstross@seu.edu',
      waitingOn: '',
      context: '@Email',
      url: '',
      somedayMaybe: 'no',
      status: 'Backlog',
      createdDate: addDays(now, -1),
      doneDate: '',
      tags: ['Student'],
      order: 1,
      recurrence: 'none',
      recurrenceInterval: 1,
      recurrenceEndDate: '',
      recurrenceDays: [],
    },
    {
      id: 'SB-108',
      doDate: addDays(now, -2),
      dueDate: addDays(now, 4),
      priority: '1',
      area: 'Chair',
      task: 'Collect updated CV and syllabus packets for accreditation archive',
      notes: 'Follow up with Dr. Morales and Dr. Patel regarding missing assessment artifacts.',
      project: 'SACSCOC Accreditation',
      assignedTo: 'Dr. Stross',
      assignedEmail: 'ddstross@seu.edu',
      waitingOn: 'Provost Office & Dr. Morales',
      context: '@Email',
      url: '',
      somedayMaybe: 'no',
      status: 'Waiting',
      createdDate: addDays(now, -9),
      doneDate: '',
      tags: ['Accreditation', 'Faculty'],
      order: 0,
      recurrence: 'none',
      recurrenceInterval: 1,
      recurrenceEndDate: '',
      recurrenceDays: [],
    },
    {
      id: 'SB-109',
      doDate: addDays(now, -1),
      dueDate: addDays(now, 6),
      priority: '2',
      area: 'Chair',
      task: 'Approve vendor installation schedule for fume hood sensors',
      notes: 'Facilities needs shutdown window confirmation before issuing PO.',
      project: 'FY27 Budget',
      assignedTo: 'Dr. Stross',
      assignedEmail: 'ddstross@seu.edu',
      waitingOn: 'Facilities Director',
      context: '@Phone',
      url: '',
      somedayMaybe: 'no',
      status: 'Waiting',
      createdDate: addDays(now, -6),
      doneDate: '',
      tags: ['Budget'],
      order: 1,
      recurrence: 'none',
      recurrenceInterval: 1,
      recurrenceEndDate: '',
      recurrenceDays: [],
    },
    {
      id: 'SB-110',
      doDate: '',
      dueDate: '',
      priority: '3',
      area: 'Research',
      task: 'Explore interdisciplinary data ethics seminar proposal',
      notes: 'Could co-teach with Philosophy department in Fall next year.',
      project: 'Curriculum Innovation',
      assignedTo: 'Dr. Stross',
      assignedEmail: 'ddstross@seu.edu',
      waitingOn: '',
      context: '@Computer',
      url: '',
      somedayMaybe: 'yes',
      status: 'Backlog',
      createdDate: addDays(now, -18),
      doneDate: '',
      tags: ['Curriculum', 'Faculty'],
      order: 2,
      recurrence: 'none',
      recurrenceInterval: 1,
      recurrenceEndDate: '',
      recurrenceDays: [],
    },
    {
      id: 'SB-111',
      doDate: '',
      dueDate: '',
      priority: '3',
      area: 'Chair',
      task: 'Draft department alumni newsletter spotlight ideas',
      notes: 'Collect 3 graduate placement stories and lab photos over the summer.',
      project: 'Outreach',
      assignedTo: 'Dr. Stross',
      assignedEmail: 'ddstross@seu.edu',
      waitingOn: '',
      context: '@Computer',
      url: '',
      somedayMaybe: 'yes',
      status: 'Backlog',
      createdDate: addDays(now, -22),
      doneDate: '',
      tags: [],
      order: 3,
      recurrence: 'none',
      recurrenceInterval: 1,
      recurrenceEndDate: '',
      recurrenceDays: [],
    },
    {
      id: 'SB-112',
      doDate: addDays(now, 3),
      dueDate: addDays(now, 8),
      priority: '2',
      area: 'Advising',
      task: 'Host pre-registration group advising Q&A session',
      notes: 'Reserve Hall 204 and share slide deck covering prerequisite updates.',
      project: 'Senior Advising',
      assignedTo: 'Dr. Stross',
      assignedEmail: 'ddstross@seu.edu',
      waitingOn: '',
      context: '@Meeting',
      url: '',
      somedayMaybe: 'no',
      status: 'To Do',
      createdDate: addDays(now, -5),
      doneDate: '',
      tags: ['Student', 'Curriculum'],
      order: 3,
      recurrence: 'none',
      recurrenceInterval: 1,
      recurrenceEndDate: '',
      recurrenceDays: [],
    },
    {
      id: 'SB-113',
      doDate: addDays(now, -7),
      dueDate: addDays(now, -6),
      priority: '1',
      area: 'Chair',
      task: 'Submit midterm DFW retention intervention summary',
      notes: 'Shared with Academic Success Center and advising leads.',
      project: 'SACSCOC Accreditation',
      assignedTo: 'Dr. Stross',
      assignedEmail: 'ddstross@seu.edu',
      waitingOn: '',
      context: '@Office',
      url: '',
      somedayMaybe: 'no',
      status: 'Done',
      createdDate: addDays(now, -14),
      doneDate: addDays(now, -6),
      tags: ['Accreditation', 'Student'],
      order: 0,
      recurrence: 'none',
      recurrenceInterval: 1,
      recurrenceEndDate: '',
      recurrenceDays: [],
    },
    {
      id: 'SB-114',
      doDate: addDays(now, -4),
      dueDate: addDays(now, -3),
      priority: '2',
      area: 'Teaching',
      task: 'Upload answer key and review sheet for Exam 2',
      notes: 'Posted to LMS module 7 and sent announcement to both sections.',
      project: 'Course Delivery',
      assignedTo: 'TA',
      assignedEmail: 'ta-science@seu.edu',
      waitingOn: '',
      context: '@Computer',
      url: '',
      somedayMaybe: 'no',
      status: 'Done',
      createdDate: addDays(now, -8),
      doneDate: addDays(now, -3),
      tags: ['Grading'],
      order: 1,
      recurrence: 'none',
      recurrenceInterval: 1,
      recurrenceEndDate: '',
      recurrenceDays: [],
    },
    {
      id: 'SB-115',
      doDate: addDays(now, -2),
      dueDate: addDays(now, -1),
      priority: '3',
      area: 'Advising',
      task: 'Approve independent study registration form for Maya Lin',
      notes: 'Signed learning contract archived in SharePoint advising folder.',
      project: 'Senior Advising',
      assignedTo: 'Dr. Stross',
      assignedEmail: 'ddstross@seu.edu',
      waitingOn: '',
      context: '@Email',
      url: '',
      somedayMaybe: 'no',
      status: 'Done',
      createdDate: addDays(now, -5),
      doneDate: addDays(now, -1),
      tags: ['Student'],
      order: 2,
      recurrence: 'none',
      recurrenceInterval: 1,
      recurrenceEndDate: '',
      recurrenceDays: [],
    },
    {
      id: 'SB-116',
      doDate: addDays(now, -1),
      dueDate: today,
      priority: '2',
      area: 'Chair',
      task: 'Review peer teaching observation draft from Dr. Chen',
      notes: 'Add commendation on active-learning group debrief segment.',
      project: 'Spring Scheduling',
      assignedTo: 'Dr. Stross',
      assignedEmail: 'ddstross@seu.edu',
      waitingOn: '',
      context: '@Office',
      url: '',
      somedayMaybe: 'no',
      status: 'In Progress',
      createdDate: addDays(now, -4),
      doneDate: '',
      tags: ['Faculty'],
      order: 2,
      recurrence: 'none',
      recurrenceInterval: 1,
      recurrenceEndDate: '',
      recurrenceDays: [],
    },
  ];
}

function taskToRow(t: TaskItem): Record<string, string | number> {
  return {
    ID: t.id,
    DoDate: t.doDate,
    DueDate: t.dueDate,
    '123': t.priority,
    Area: t.area,
    Task: t.task,
    Notes: t.notes,
    Project: t.project,
    AssignedTo: t.assignedTo,
    AssignedEmail: t.assignedEmail,
    WaitingOn: t.waitingOn,
    Context: t.context,
    URL: t.url,
    'Someday/Maybe': t.somedayMaybe,
    Status: t.status,
    'Created date': t.createdDate,
    'Done Date': t.doneDate,
    Tags: t.tags.join(', '),
    Order: t.order,
    Recurrence: t.recurrence === 'none' ? '' : t.recurrence,
    RecurrenceInterval: t.recurrence === 'none' ? '' : t.recurrenceInterval,
    RecurrenceEndDate: t.recurrence === 'none' ? '' : t.recurrenceEndDate,
    RecurrenceDays:
      t.recurrence === 'weekly' || t.recurrence === 'biweekly'
        ? serializeRecurrenceDays(t.recurrenceDays)
        : '',
  };
}

function findHeaderValue(row: Record<string, unknown>, candidates: string[]): unknown {
  const keys = Object.keys(row);
  for (const candidate of candidates) {
    const lower = candidate.toLowerCase().replace(/[^a-z0-9]/g, '');
    const matched = keys.find((k) => k.toLowerCase().replace(/[^a-z0-9]/g, '') === lower);
    if (matched !== undefined) return row[matched];
  }
  return undefined;
}

export function rowToTask(row: Record<string, unknown>, index: number): TaskItem {
  const rawId = findHeaderValue(row, ['ID', 'TaskID', 'Key']);
  const rawTags = findHeaderValue(row, ['Tags', 'Tag', 'Labels']);
  const rawOrder = findHeaderValue(row, ['Order', 'SortOrder']);

  return sanitizeTaskInput({
    id: rawId ? sanitizeText(rawId, 40) : generateId(),
    doDate: findHeaderValue(row, ['DoDate', 'Do Date', 'PlannedDate']),
    dueDate: findHeaderValue(row, ['DueDate', 'Due Date', 'Deadline']),
    priority: findHeaderValue(row, ['123', 'Priority', 'Pri']),
    area: findHeaderValue(row, ['Area', 'Category', 'Department']),
    task: findHeaderValue(row, ['Task', 'Title', 'Name', 'Action']) ?? 'Untitled Task',
    notes: findHeaderValue(row, ['Notes', 'Note', 'Description', 'Details']),
    project: findHeaderValue(row, ['Project', 'Initiative']),
    assignedTo: findHeaderValue(row, ['AssignedTo', 'Assigned To', 'Assignee', 'Owner']),
    assignedEmail: findHeaderValue(row, ['AssignedEmail', 'Assigned Email', 'Email']),
    waitingOn: findHeaderValue(row, ['WaitingOn', 'Waiting On', 'BlockedBy']),
    context: findHeaderValue(row, ['Context', 'Location']),
    url: findHeaderValue(row, ['URL', 'Link', 'Href']),
    somedayMaybe: findHeaderValue(row, ['Someday/Maybe', 'SomedayMaybe', 'Someday']),
    status: findHeaderValue(row, ['Status', 'Stage', 'Column']) ?? 'To Do',
    createdDate: findHeaderValue(row, ['Created date', 'CreatedDate', 'Created']),
    doneDate: findHeaderValue(row, ['Done Date', 'DoneDate', 'CompletedDate', 'Completed']),
    tags: typeof rawTags === 'string' ? rawTags : '',
    order: rawOrder !== undefined ? Number(rawOrder) : index,
    recurrence: findHeaderValue(row, ['Recurrence', 'Repeat', 'Frequency']),
    recurrenceInterval: findHeaderValue(row, ['RecurrenceInterval', 'RepeatInterval', 'Interval']),
    recurrenceEndDate: findHeaderValue(row, ['RecurrenceEndDate', 'RepeatEnd', 'EndsOn']),
    recurrenceDays: findHeaderValue(row, ['RecurrenceDays', 'RepeatDays', 'DaysOfWeek', 'Weekdays']),
  });
}

function serializeSettingsRows(settings: WorkspaceSettings): Array<{ Key: string; Value: string }> {
  return [
    { Key: 'statuses', Value: JSON.stringify(settings.statuses) },
    { Key: 'areas', Value: JSON.stringify(settings.areas) },
    { Key: 'contexts', Value: JSON.stringify(settings.contexts) },
    { Key: 'priorityLabels', Value: JSON.stringify(settings.priorityLabels) },
    { Key: 'tags', Value: JSON.stringify(settings.tags) },
    { Key: 'defaultAssignee', Value: settings.defaultAssignee },
    { Key: 'defaultEmail', Value: settings.defaultEmail },
  ];
}

function parseSettingsSheet(ws?: XLSX.WorkSheet): WorkspaceSettings {
  if (!ws) return { ...DEFAULT_SETTINGS };
  const rows = XLSX.utils.sheet_to_json<{ Key?: string; Value?: string }>(ws, { defval: '' });
  const map = new Map<string, string>();
  for (const r of rows) {
    if (r.Key) map.set(String(r.Key), String(r.Value ?? ''));
  }

  const parseJson = <T,>(key: string, fallback: T): T => {
    const raw = map.get(key);
    if (!raw) return fallback;
    try {
      const parsed = JSON.parse(raw) as T;
      return parsed ?? fallback;
    } catch {
      return fallback;
    }
  };

  return {
    statuses: parseJson('statuses', DEFAULT_SETTINGS.statuses),
    areas: parseJson('areas', DEFAULT_SETTINGS.areas),
    contexts: parseJson('contexts', DEFAULT_SETTINGS.contexts),
    priorityLabels: parseJson('priorityLabels', DEFAULT_SETTINGS.priorityLabels),
    tags: parseJson('tags', DEFAULT_SETTINGS.tags),
    defaultAssignee: map.get('defaultAssignee') || DEFAULT_SETTINGS.defaultAssignee,
    defaultEmail: map.get('defaultEmail') || DEFAULT_SETTINGS.defaultEmail,
  };
}

let lastSelfWriteTime = 0;

export function isRecentSelfWrite(): boolean {
  return Date.now() - lastSelfWriteTime < 800;
}

function generateTimeBlockId(): string {
  return `TB-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function normalizeStartTime(raw: unknown): string {
  const str = String(raw ?? '').trim();
  const match = /^(\d{1,2}):(\d{2})/.exec(str);
  if (!match) return '09:00';
  let h = Number(match[1]);
  let m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return '09:00';
  h = Math.max(7, Math.min(19, h));
  m = Math.floor(Math.max(0, Math.min(59, m)) / 15) * 15;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function normalizeDuration(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 15) return 15;
  return Math.min(780, Math.round(n / 15) * 15);
}

function computeEndTime(startTime: string, durationMinutes: number): string {
  const [hStr, mStr] = startTime.split(':');
  const total = Number(hStr) * 60 + Number(mStr) + durationMinutes;
  const endTotal = Math.min(20 * 60, total);
  const h = Math.floor(endTotal / 60);
  const m = endTotal % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function normalizeTimeBlockCategory(raw: unknown): TimeBlockCategory {
  const str = String(raw ?? '').trim().toLowerCase();
  const found = TIMEBLOCK_CATEGORIES.find((c) => c.toLowerCase() === str);
  return found ?? 'Task';
}

export function sanitizeTimeBlockInput(
  input: Record<string, unknown>,
  existing?: TimeBlockItem
): TimeBlockItem {
  const today = formatLocalDate(new Date());
  const date = input.date !== undefined ? (normalizeDateString(input.date) || today) : (existing?.date || today);
  const startTime = input.startTime !== undefined ? normalizeStartTime(input.startTime) : (existing?.startTime || '09:00');
  const [sh, sm] = startTime.split(':').map(Number);
  const maxRemaining = Math.max(15, 20 * 60 - (sh * 60 + sm));
  const rawDuration = input.durationMinutes !== undefined ? normalizeDuration(input.durationMinutes) : (existing?.durationMinutes ?? 15);
  const durationMinutes = Math.min(maxRemaining, rawDuration);
  const completedRaw = input.completed ?? existing?.completed ?? false;
  const completed =
    typeof completedRaw === 'boolean'
      ? completedRaw
      : String(completedRaw).trim().toLowerCase() === 'yes' || String(completedRaw).trim().toLowerCase() === 'true';

  return {
    id: existing?.id ?? (sanitizeText(input.id, 40) || generateTimeBlockId()),
    date,
    startTime,
    durationMinutes,
    title: input.title !== undefined ? sanitizeText(input.title, 200) : (existing?.title ?? 'Time Block'),
    taskId: input.taskId !== undefined ? sanitizeText(input.taskId, 40) : (existing?.taskId ?? ''),
    category: input.category !== undefined ? normalizeTimeBlockCategory(input.category) : (existing?.category ?? 'Task'),
    notes: input.notes !== undefined ? sanitizeText(input.notes, 2000) : (existing?.notes ?? ''),
    completed,
  };
}

function getMondayOfWeek(base: Date): Date {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const day = d.getDay(); // 0=Sun, 1=Mon...
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

export function buildSeedTimeBlocks(): TimeBlockItem[] {
  const mon = getMondayOfWeek(new Date());
  return [
    {
      id: 'TB-101',
      date: formatLocalDate(mon),
      startTime: '08:30',
      durationMinutes: 90,
      title: 'Finalize Spring course staffing roster for Dean review',
      taskId: 'SB-101',
      category: 'Task',
      notes: 'Verify adjunct load caps before 10 AM dean sync.',
      completed: false,
    },
    {
      id: 'TB-102',
      date: formatLocalDate(mon),
      startTime: '13:00',
      durationMinutes: 60,
      title: 'Weekly Advising Office Hours',
      taskId: '',
      category: 'Advising',
      notes: 'Drop-in seniors for graduation check.',
      completed: false,
    },
    {
      id: 'TB-103',
      date: addDays(mon, 1),
      startTime: '09:00',
      durationMinutes: 90,
      title: 'Clear graduation audit holds for senior cohort',
      taskId: 'SB-103',
      category: 'Task',
      notes: 'Process DegreeWorks elective substitutions.',
      completed: false,
    },
    {
      id: 'TB-104',
      date: addDays(mon, 2),
      startTime: '10:00',
      durationMinutes: 60,
      title: 'Department Chair Sync',
      taskId: '',
      category: 'Meeting',
      notes: 'Budget variance & accreditation update.',
      completed: false,
    },
    {
      id: 'TB-105',
      date: addDays(mon, 3),
      startTime: '14:00',
      durationMinutes: 120,
      title: 'Deep Focus: FY27 Budget & Equipment Quotes',
      taskId: 'SB-102',
      category: 'Focus',
      notes: 'Block distractions and finalize variance memo.',
      completed: false,
    },
    {
      id: 'TB-106',
      date: addDays(mon, 4),
      startTime: '08:00',
      durationMinutes: 60,
      title: 'Weekly GTD Review & Inbox Zero',
      taskId: '',
      category: 'Admin',
      notes: 'Review Next Review dates on Projects sheet.',
      completed: false,
    },
  ];
}

function timeBlockToRow(tb: TimeBlockItem): Record<string, string | number> {
  return {
    ID: tb.id,
    Date: tb.date,
    StartTime: tb.startTime,
    EndTime: computeEndTime(tb.startTime, tb.durationMinutes),
    DurationMinutes: tb.durationMinutes,
    Title: tb.title,
    TaskID: tb.taskId,
    Category: tb.category,
    Notes: tb.notes,
    Completed: tb.completed ? 'yes' : 'no',
  };
}

function rowToTimeBlock(row: Record<string, unknown>): TimeBlockItem {
  const rawId = findHeaderValue(row, ['ID', 'BlockID']);
  return sanitizeTimeBlockInput({
    id: rawId ? sanitizeText(rawId, 40) : generateTimeBlockId(),
    date: findHeaderValue(row, ['Date', 'Day']),
    startTime: findHeaderValue(row, ['StartTime', 'Start Time', 'Start']),
    durationMinutes: findHeaderValue(row, ['DurationMinutes', 'Duration', 'Minutes']),
    title: findHeaderValue(row, ['Title', 'Name', 'Task']) ?? 'Time Block',
    taskId: findHeaderValue(row, ['TaskID', 'Task ID']),
    category: findHeaderValue(row, ['Category', 'Type']) ?? 'Task',
    notes: findHeaderValue(row, ['Notes', 'Note']),
    completed: findHeaderValue(row, ['Completed', 'Done']),
  });
}

export function writeWorkbookToDisk(
  tasks: TaskItem[],
  settings: WorkspaceSettings,
  projects?: ProjectItem[],
  timeBlocks?: TimeBlockItem[]
): WorkbookMeta {
  assertSafeDataPath(WORKBOOK_PATH);
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  // Preserve existing Projects & TimeBlocks sheets if caller didn't pass them explicitly
  let resolvedProjects = projects;
  let resolvedTimeBlocks = timeBlocks;
  if ((!resolvedProjects || !resolvedTimeBlocks) && fs.existsSync(WORKBOOK_PATH)) {
    try {
      const existingBuf = fs.readFileSync(WORKBOOK_PATH);
      const existingWb = XLSX.read(existingBuf, { type: 'buffer', cellDates: false });

      if (!resolvedProjects) {
        const wsExistingProjects = existingWb.Sheets[PROJECTS_SHEET];
        const rawProj = wsExistingProjects
          ? XLSX.utils.sheet_to_json<Record<string, unknown>>(wsExistingProjects, { defval: '' })
          : [];
        resolvedProjects = rawProj
          .filter((r) => Object.values(r).some((v) => String(v ?? '').trim() !== ''))
          .map(rowToProject);
      }

      if (!resolvedTimeBlocks) {
        if (existingWb.SheetNames.includes(TIMEBLOCKS_SHEET)) {
          const wsExistingTb = existingWb.Sheets[TIMEBLOCKS_SHEET];
          const rawTb = wsExistingTb
            ? XLSX.utils.sheet_to_json<Record<string, unknown>>(wsExistingTb, { defval: '' })
            : [];
          resolvedTimeBlocks = rawTb
            .filter((r) => Object.values(r).some((v) => String(v ?? '').trim() !== ''))
            .map(rowToTimeBlock);
        } else {
          resolvedTimeBlocks = buildSeedTimeBlocks();
        }
      }
    } catch {
      resolvedProjects = resolvedProjects ?? [];
      resolvedTimeBlocks = resolvedTimeBlocks ?? [];
    }
  }

  const finalProjects = mergeProjectsWithTaskNames(resolvedProjects ?? [], tasks);
  const finalTimeBlocks = resolvedTimeBlocks ?? [];

  const wb = XLSX.utils.book_new();
  const rows = tasks.map(taskToRow);
  const wsTasks = XLSX.utils.json_to_sheet(rows, { header: [...EXCEL_HEADERS] });

  // Clean Excel column widths so opened workbook looks crisp in Microsoft Excel
  wsTasks['!cols'] = [
    { wch: 10 }, // ID
    { wch: 12 }, // DoDate
    { wch: 12 }, // DueDate
    { wch: 6 },  // 123
    { wch: 12 }, // Area
    { wch: 44 }, // Task
    { wch: 48 }, // Notes
    { wch: 22 }, // Project
    { wch: 16 }, // AssignedTo
    { wch: 24 }, // AssignedEmail
    { wch: 22 }, // WaitingOn
    { wch: 12 }, // Context
    { wch: 28 }, // URL
    { wch: 14 }, // Someday/Maybe
    { wch: 14 }, // Status
    { wch: 13 }, // Created date
    { wch: 13 }, // Done Date
    { wch: 24 }, // Tags
    { wch: 8 },  // Order
    { wch: 13 }, // Recurrence
    { wch: 12 }, // RecurrenceInterval
    { wch: 15 }, // RecurrenceEndDate
    { wch: 18 }, // RecurrenceDays
  ];

  // AutoFilter across header row
  wsTasks['!autofilter'] = {
    ref: `A1:W${Math.max(1, rows.length + 1)}`,
  };

  XLSX.utils.book_append_sheet(wb, wsTasks, TASKS_SHEET);

  const projectRows = finalProjects.map(projectToRow);
  const wsProjects = XLSX.utils.json_to_sheet(projectRows, { header: [...PROJECT_EXCEL_HEADERS] });
  wsProjects['!cols'] = [
    { wch: 10 }, // ID
    { wch: 26 }, // Project
    { wch: 52 }, // Notes
    { wch: 14 }, // Status
    { wch: 13 }, // DueDate
    { wch: 44 }, // URLs
    { wch: 14 }, // LastReviewed
    { wch: 14 }, // NextReview
    { wch: 14 }, // CompletedDate
  ];
  wsProjects['!autofilter'] = {
    ref: `A1:I${Math.max(1, projectRows.length + 1)}`,
  };
  XLSX.utils.book_append_sheet(wb, wsProjects, PROJECTS_SHEET);

  const tbRows = finalTimeBlocks.map(timeBlockToRow);
  const wsTimeBlocks = XLSX.utils.json_to_sheet(tbRows, { header: [...TIMEBLOCK_EXCEL_HEADERS] });
  wsTimeBlocks['!cols'] = [
    { wch: 10 }, // ID
    { wch: 12 }, // Date
    { wch: 10 }, // StartTime
    { wch: 10 }, // EndTime
    { wch: 15 }, // DurationMinutes
    { wch: 42 }, // Title
    { wch: 10 }, // TaskID
    { wch: 12 }, // Category
    { wch: 40 }, // Notes
    { wch: 10 }, // Completed
  ];
  wsTimeBlocks['!autofilter'] = {
    ref: `A1:J${Math.max(1, tbRows.length + 1)}`,
  };
  XLSX.utils.book_append_sheet(wb, wsTimeBlocks, TIMEBLOCKS_SHEET);

  const wsSettings = XLSX.utils.json_to_sheet(serializeSettingsRows(settings), {
    header: ['Key', 'Value'],
  });
  wsSettings['!cols'] = [{ wch: 20 }, { wch: 80 }];
  XLSX.utils.book_append_sheet(wb, wsSettings, SETTINGS_SHEET);

  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  const tmpPath = path.resolve(DATA_DIR, `.tasks.tmp.${Date.now()}.xlsx`);
  assertSafeDataPath(tmpPath);

  lastSelfWriteTime = Date.now();
  fs.writeFileSync(tmpPath, buffer);
  fs.renameSync(tmpPath, WORKBOOK_PATH);
  lastSelfWriteTime = Date.now();

  const stats = fs.statSync(WORKBOOK_PATH);
  return {
    fileName: 'tasks.xlsx',
    lastModified: stats.mtime.toISOString(),
    sheetNames: [TASKS_SHEET, PROJECTS_SHEET, TIMEBLOCKS_SHEET, SETTINGS_SHEET],
    rowCount: tasks.length,
  };
}

export function ensureWorkbookExists(): void {
  assertSafeDataPath(WORKBOOK_PATH);
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(WORKBOOK_PATH)) {
    writeWorkbookToDisk(buildSeedTasks(), DEFAULT_SETTINGS, buildSeedProjects(), buildSeedTimeBlocks());
  }
}

export function readWorkbookFromDisk(): WorkbookPayload {
  ensureWorkbookExists();
  const buffer = fs.readFileSync(WORKBOOK_PATH);
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  const taskSheetName = wb.SheetNames.includes(TASKS_SHEET) ? TASKS_SHEET : wb.SheetNames[0];
  const wsTasks = taskSheetName ? wb.Sheets[taskSheetName] : undefined;
  const rawRows = wsTasks ? XLSX.utils.sheet_to_json<Record<string, unknown>>(wsTasks, { defval: '' }) : [];
  const tasks = rawRows
    .filter((r) => Object.values(r).some((v) => String(v ?? '').trim() !== ''))
    .map((r, i) => rowToTask(r, i));

  const wsProjects = wb.Sheets[PROJECTS_SHEET];
  const rawProjectRows = wsProjects
    ? XLSX.utils.sheet_to_json<Record<string, unknown>>(wsProjects, { defval: '' })
    : [];
  const parsedProjects = rawProjectRows
    .filter((r) => Object.values(r).some((v) => String(v ?? '').trim() !== ''))
    .map(rowToProject);

  let timeBlocks: TimeBlockItem[];
  if (wb.SheetNames.includes(TIMEBLOCKS_SHEET)) {
    const rawTbRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[TIMEBLOCKS_SHEET], { defval: '' });
    timeBlocks = rawTbRows
      .filter((r) => Object.values(r).some((v) => String(v ?? '').trim() !== ''))
      .map(rowToTimeBlock);
  } else {
    timeBlocks = buildSeedTimeBlocks();
  }

  const projects = mergeProjectsWithTaskNames(parsedProjects, tasks);
  const settings = parseSettingsSheet(wb.Sheets[SETTINGS_SHEET]);
  const stats = fs.statSync(WORKBOOK_PATH);
  const sheetNames = [...wb.SheetNames];
  if (!sheetNames.includes(PROJECTS_SHEET)) sheetNames.push(PROJECTS_SHEET);
  if (!sheetNames.includes(TIMEBLOCKS_SHEET)) sheetNames.push(TIMEBLOCKS_SHEET);

  return {
    tasks,
    projects,
    timeBlocks,
    settings,
    meta: {
      fileName: 'tasks.xlsx',
      lastModified: stats.mtime.toISOString(),
      sheetNames,
      rowCount: tasks.length,
    },
  };
}

export function parseUploadedWorkbookBuffer(buffer: Buffer): {
  tasks: TaskItem[];
  projects?: ProjectItem[];
  timeBlocks?: TimeBlockItem[];
  settings?: WorkspaceSettings;
} {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  const taskSheetName = wb.SheetNames.includes(TASKS_SHEET) ? TASKS_SHEET : wb.SheetNames[0];
  if (!taskSheetName) {
    throw new Error('Uploaded workbook has no sheets.');
  }
  const wsTasks = wb.Sheets[taskSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wsTasks, { defval: '' });
  const tasks = rawRows
    .filter((r) => Object.values(r).some((v) => String(v ?? '').trim() !== ''))
    .map((r, i) => rowToTask(r, i));

  let projects: ProjectItem[] | undefined;
  if (wb.SheetNames.includes(PROJECTS_SHEET)) {
    const rawProj = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[PROJECTS_SHEET], { defval: '' });
    projects = rawProj
      .filter((r) => Object.values(r).some((v) => String(v ?? '').trim() !== ''))
      .map(rowToProject);
  }

  let timeBlocks: TimeBlockItem[] | undefined;
  if (wb.SheetNames.includes(TIMEBLOCKS_SHEET)) {
    const rawTb = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[TIMEBLOCKS_SHEET], { defval: '' });
    timeBlocks = rawTb
      .filter((r) => Object.values(r).some((v) => String(v ?? '').trim() !== ''))
      .map(rowToTimeBlock);
  }

  const settings = wb.SheetNames.includes(SETTINGS_SHEET)
    ? parseSettingsSheet(wb.Sheets[SETTINGS_SHEET])
    : undefined;

  return { tasks, projects, timeBlocks, settings };
}
