import { X } from 'lucide-react';
import { useEffect } from 'react';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS = [
  { keys: ['N'], description: 'Create new task' },
  { keys: ['Ctrl', 'K'], description: 'Focus search bar' },
  { keys: ['/'], description: 'Quick search tasks' },
  { keys: ['1'], description: 'Open Dashboard' },
  { keys: ['2'], description: 'Open Kanban Board' },
  { keys: ['3'], description: 'Open Table View' },
  { keys: ['4'], description: 'Open Time Blocks' },
  { keys: ['5'], description: 'Open Projects' },
  { keys: ['6'], description: 'Open Analytics' },
  { keys: ['7'], description: 'Open Settings' },
  { keys: ['D'], description: 'Toggle dark / light mode' },
  { keys: ['Ctrl', 'Enter'], description: 'Save task inside modal' },
  { keys: ['?'], description: 'Show keyboard shortcuts' },
  { keys: ['Esc'], description: 'Close modal or clear focus' },
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        className="relative z-10 w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Keyboard Shortcuts
          </h2>
          <button
            onClick={onClose}
            className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close shortcuts"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[65vh] overflow-y-auto px-5">
          {SHORTCUTS.map((s) => (
            <div key={s.description} className="flex items-center justify-between py-2.5 text-xs">
              <span className="text-slate-700 dark:text-slate-300">{s.description}</span>
              <span className="flex items-center gap-1">
                {s.keys.map((k) => (
                  <kbd
                    key={k}
                    className="px-1.5 py-0.5 font-mono text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                  >
                    {k}
                  </kbd>
                ))}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
