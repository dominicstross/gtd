import { Calendar, Check, ChevronDown, Eye, EyeOff, LogOut, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { GoogleCalendarInfo } from '../services/googleCalendar.ts';

interface GoogleCalendarControlsProps {
  connected: boolean;
  userEmail: string;
  signingIn: boolean;
  loading: boolean;
  calendars: GoogleCalendarInfo[];
  selectedCalendarIds: string[];
  showOverlay: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onRefresh: () => void;
  onToggleCalendar: (id: string) => void;
  onToggleOverlay: () => void;
}

function GoogleLogo({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

export function GoogleCalendarControls({
  connected,
  userEmail,
  signingIn,
  loading,
  calendars,
  selectedCalendarIds,
  showOverlay,
  onSignIn,
  onSignOut,
  onRefresh,
  onToggleCalendar,
  onToggleOverlay,
}: GoogleCalendarControlsProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [menuOpen]);

  if (!connected) {
    return (
      <button
        type="button"
        onClick={onSignIn}
        disabled={signingIn}
        className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shadow-2xs whitespace-nowrap disabled:opacity-60"
        title="Sign in with Google to view your class schedule and appointments"
      >
        <GoogleLogo className="h-3.5 w-3.5 shrink-0" />
        <span>{signingIn ? 'Signing in…' : 'Sign in with Google'}</span>
      </button>
    );
  }

  return (
    <div ref={containerRef} className="relative flex items-center gap-1.5">
      <button
        type="button"
        onClick={onToggleOverlay}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
          showOverlay
            ? 'border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-200'
            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
        }`}
        title={showOverlay ? 'Hide Google Calendar events' : 'Show Google Calendar events'}
        aria-pressed={showOverlay}
      >
        {showOverlay ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
        <span className="hidden sm:inline">GCal</span>
      </button>

      <button
        type="button"
        onClick={() => setMenuOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
        aria-expanded={menuOpen}
      >
        <Calendar className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
        <span className="hidden sm:inline">Calendars</span>
        <span className="font-mono text-[11px] tabular-nums text-slate-400">
          {selectedCalendarIds.length}
        </span>
        <ChevronDown className="h-3 w-3 text-slate-400" />
      </button>

      {menuOpen && (
        <div className="absolute right-0 top-full mt-1.5 z-40 w-72 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                Google Calendar
              </p>
              {userEmail && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {userEmail}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
              title="Refresh events"
              aria-label="Refresh Google Calendar events"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="max-h-60 overflow-y-auto thin-scrollbar p-1.5 space-y-0.5">
            {calendars.length === 0 ? (
              <p className="px-2.5 py-3 text-xs text-slate-400">
                {loading ? 'Loading calendars…' : 'No calendars found.'}
              </p>
            ) : (
              calendars.map((cal) => {
                const checked = selectedCalendarIds.includes(cal.id);
                return (
                  <button
                    key={cal.id}
                    type="button"
                    onClick={() => onToggleCalendar(cal.id)}
                    className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
                  >
                    <span
                      className={`h-4 w-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                        checked
                          ? 'border-transparent text-white'
                          : 'border-slate-300 dark:border-slate-600 bg-transparent'
                      }`}
                      style={checked ? { backgroundColor: cal.backgroundColor } : undefined}
                    >
                      {checked && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                    </span>
                    <span className="truncate flex-1 text-slate-700 dark:text-slate-200">
                      {cal.summary}
                    </span>
                    {cal.primary && (
                      <span className="text-[10px] text-slate-400 shrink-0">Primary</span>
                    )}
                  </button>
                );
              })
            )}
          </div>

          <div className="px-3 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 flex items-center justify-between">
            <span className="text-[10.5px] text-slate-400">Read-only overlay</span>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onSignOut();
              }}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400"
            >
              <LogOut className="h-3 w-3" />
              Disconnect
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
