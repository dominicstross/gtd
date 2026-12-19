import { Download, FileSpreadsheet, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import type { PriorityLabelConfig, TagConfig, WorkbookMeta, WorkspaceSettings } from '../types/task.ts';

interface SettingsViewProps {
  settings: WorkspaceSettings;
  meta: WorkbookMeta | null;
  isDark: boolean;
  onToggleTheme: () => void;
  onSaveSettings: (next: WorkspaceSettings) => Promise<void>;
  onExportWorkbook: () => void;
  onImportWorkbook: (file: File, mode: 'replace' | 'merge') => Promise<void>;
  onResetWorkbook: () => Promise<void>;
}

const TAG_COLORS: Array<TagConfig['color']> = ['teal', 'blue', 'amber', 'crimson', 'violet', 'slate'];
const PRIORITY_COLORS: Array<PriorityLabelConfig['color']> = ['crimson', 'amber', 'teal', 'slate'];

export function SettingsView({
  settings,
  meta,
  isDark,
  onToggleTheme,
  onSaveSettings,
  onExportWorkbook,
  onImportWorkbook,
  onResetWorkbook,
}: SettingsViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importMode, setImportMode] = useState<'replace' | 'merge'>('replace');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const [newTag, setNewTag] = useState('');
  const [newTagColor, setNewTagColor] = useState<TagConfig['color']>('teal');
  const [newStatus, setNewStatus] = useState('');
  const [newArea, setNewArea] = useState('');
  const [newContext, setNewContext] = useState('');

  const [defaultAssignee, setDefaultAssignee] = useState(settings.defaultAssignee);
  const [defaultEmail, setDefaultEmail] = useState(settings.defaultEmail);

  const flash = (msg: string) => {
    setMessage(msg);
    setTimeout(() => setMessage(''), 3500);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      await onImportWorkbook(file, importMode);
      flash(`Imported ${file.name} (${importMode} mode).`);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleAddTag = async () => {
    const name = newTag.trim();
    if (!name || settings.tags.some((t) => t.name.toLowerCase() === name.toLowerCase())) return;
    await onSaveSettings({ ...settings, tags: [...settings.tags, { name, color: newTagColor }] });
    setNewTag('');
    flash(`Added tag "${name}".`);
  };

  const handleRemoveTag = async (name: string) => {
    await onSaveSettings({ ...settings, tags: settings.tags.filter((t) => t.name !== name) });
  };

  const handleUpdatePriority = async (code: '1' | '2' | '3', patch: Partial<PriorityLabelConfig>) => {
    const next = settings.priorityLabels.map((p) => (p.code === code ? { ...p, ...patch } : p));
    await onSaveSettings({ ...settings, priorityLabels: next });
    flash('Priority labels saved to Excel.');
  };

  const handleAddStatus = async () => {
    const s = newStatus.trim();
    if (!s || settings.statuses.includes(s)) return;
    await onSaveSettings({ ...settings, statuses: [...settings.statuses, s] });
    setNewStatus('');
  };

  const handleRemoveStatus = async (s: string) => {
    if (settings.statuses.length <= 1) return;
    await onSaveSettings({ ...settings, statuses: settings.statuses.filter((x) => x !== s) });
  };

  const handleAddListItem = async (field: 'areas' | 'contexts', value: string, clear: () => void) => {
    const clean = value.trim();
    if (!clean || settings[field].includes(clean)) return;
    await onSaveSettings({ ...settings, [field]: [...settings[field], clean] });
    clear();
  };

  const inputClass =
    'px-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/40';

  return (
    <div className="space-y-6 max-w-4xl">
      {message && (
        <div className="px-4 py-2.5 rounded-md border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/40 text-xs font-medium text-teal-800 dark:text-teal-300">
          {message}
        </div>
      )}

      {/* Excel Workbook Backend Management */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-md bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-400">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Microsoft Excel Backend (.xlsx)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Every task, tag, and priority label is persisted directly in{' '}
                <span className="font-mono text-slate-700 dark:text-slate-300">
                  {meta?.fileName || 'tasks.xlsx'}
                </span>{' '}
                with automatic live sync across tabs.
              </p>
            </div>
          </div>
          {meta && (
            <div className="text-right text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              <div>{meta.rowCount} rows · {meta.sheetNames.join(', ')}</div>
              <div>Updated {new Date(meta.lastModified).toLocaleTimeString()}</div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            onClick={onExportWorkbook}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 rounded-md transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            Download Excel (.xlsx)
          </button>

          <div className="flex items-center gap-2">
            <select
              value={importMode}
              onChange={(e) => setImportMode(e.target.value as 'replace' | 'merge')}
              className={inputClass}
              aria-label="Import mode"
            >
              <option value="replace">Replace workbook</option>
              <option value="merge">Merge by ID</option>
            </select>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md transition-colors disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              {busy ? 'Importing...' : 'Import .xlsx / .csv'}
            </button>
          </div>

          <button
            onClick={async () => {
              setBusy(true);
              try {
                await onResetWorkbook();
                flash('Workbook reset to starter tasks.');
              } finally {
                setBusy(false);
              }
            }}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 ml-auto"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset sample data
          </button>
        </div>
      </section>

      {/* Priority Labels (123) */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Priority Labels (Column 123)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Rename levels 1, 2, and 3 and adjust their semantic text color.
          </p>
        </div>
        <div className="space-y-2.5">
          {settings.priorityLabels.map((p) => (
            <div key={p.code} className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-xs font-semibold text-slate-500 w-6">P{p.code}</span>
              <input
                type="text"
                defaultValue={p.label}
                onBlur={(e) => {
                  const val = e.target.value.trim();
                  if (val && val !== p.label) void handleUpdatePriority(p.code, { label: val });
                }}
                className={`${inputClass} w-48`}
              />
              <select
                value={p.color}
                onChange={(e) =>
                  void handleUpdatePriority(p.code, { color: e.target.value as PriorityLabelConfig['color'] })
                }
                className={inputClass}
              >
                {PRIORITY_COLORS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      </section>

      {/* Customizable Tags */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Customizable Tags
        </h2>
        <div className="flex flex-wrap gap-2">
          {settings.tags.map((tag) => (
            <div
              key={tag.name}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200"
            >
              <span>#{tag.name}</span>
              <span className="text-[10px] text-slate-400">{tag.color}</span>
              <button
                onClick={() => void handleRemoveTag(tag.name)}
                className="text-slate-400 hover:text-rose-600 ml-0.5"
                aria-label={`Remove ${tag.name}`}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <input
            type="text"
            value={newTag}
            onChange={(e) => setNewTag(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleAddTag();
            }}
            placeholder="New tag name"
            className={inputClass}
          />
          <select
            value={newTagColor}
            onChange={(e) => setNewTagColor(e.target.value as TagConfig['color'])}
            className={inputClass}
          >
            {TAG_COLORS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button
            onClick={() => void handleAddTag()}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 rounded-md"
          >
            <Plus className="h-3.5 w-3.5" />
            Add tag
          </button>
        </div>
      </section>

      {/* Kanban Status Columns, Areas, Contexts */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">Kanban Columns (Status)</h3>
          <ul className="space-y-1.5 text-xs">
            {settings.statuses.map((s) => (
              <li key={s} className="flex items-center justify-between text-slate-700 dark:text-slate-300">
                <span>{s}</span>
                {settings.statuses.length > 1 && (
                  <button
                    onClick={() => void handleRemoveStatus(s)}
                    className="text-slate-400 hover:text-rose-600"
                    aria-label={`Remove ${s}`}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </li>
            ))}
          </ul>
          <div className="flex gap-1.5">
            <input
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value)}
              placeholder="Add column"
              className={`${inputClass} flex-1 min-w-0`}
            />
            <button
              onClick={() => void handleAddStatus()}
              className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Add
            </button>
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">Areas</h3>
          <ul className="space-y-1.5 text-xs">
            {settings.areas.map((a) => (
              <li key={a} className="flex items-center justify-between text-slate-700 dark:text-slate-300">
                <span>{a}</span>
                <button
                  onClick={() => void onSaveSettings({ ...settings, areas: settings.areas.filter((x) => x !== a) })}
                  className="text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </li>
            ))}
          </ul>
          <div className="flex gap-1.5">
            <input
              value={newArea}
              onChange={(e) => setNewArea(e.target.value)}
              placeholder="Add area"
              className={`${inputClass} flex-1 min-w-0`}
            />
            <button
              onClick={() => void handleAddListItem('areas', newArea, () => setNewArea(''))}
              className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Add
            </button>
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">Contexts</h3>
          <ul className="space-y-1.5 text-xs">
            {settings.contexts.map((c) => (
              <li key={c} className="flex items-center justify-between text-slate-700 dark:text-slate-300">
                <span>{c}</span>
                <button
                  onClick={() => void onSaveSettings({ ...settings, contexts: settings.contexts.filter((x) => x !== c) })}
                  className="text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </li>
            ))}
          </ul>
          <div className="flex gap-1.5">
            <input
              value={newContext}
              onChange={(e) => setNewContext(e.target.value)}
              placeholder="@Context"
              className={`${inputClass} flex-1 min-w-0`}
            />
            <button
              onClick={() => void handleAddListItem('contexts', newContext, () => setNewContext(''))}
              className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Add
            </button>
          </div>
        </section>
      </div>

      {/* Defaults & Appearance */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Defaults & Appearance
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Default AssignedTo</label>
            <input
              value={defaultAssignee}
              onChange={(e) => setDefaultAssignee(e.target.value)}
              className={`${inputClass} w-full`}
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Default AssignedEmail</label>
            <input
              type="email"
              value={defaultEmail}
              onChange={(e) => setDefaultEmail(e.target.value)}
              className={`${inputClass} w-full`}
            />
          </div>
        </div>
        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            onClick={onToggleTheme}
            className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Theme: {isDark ? 'Dark' : 'Light'}
          </button>
          <button
            onClick={async () => {
              await onSaveSettings({ ...settings, defaultAssignee, defaultEmail });
              flash('Default assignee saved.');
            }}
            className="px-3.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 rounded-md"
          >
            Save defaults
          </button>
        </div>
      </section>
    </div>
  );
}
