import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events.readonly',
] as const;

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of CALENDAR_SCOPES) {
  provider.addScope(scope);
}

// Keep access token strictly in memory (never in localStorage or sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export class CalendarAuthError extends Error {
  constructor(message = 'Your Google Calendar session has expired. Please reconnect.') {
    super(message);
    this.name = 'CalendarAuthError';
  }
}

export interface GoogleCalendarInfo {
  id: string;
  summary: string;
  backgroundColor: string;
  primary: boolean;
  selected: boolean;
}

export interface GoogleCalendarEvent {
  id: string;
  calendarId: string;
  calendarName: string;
  color: string;
  title: string;
  location: string;
  description: string;
  htmlLink: string;
  isAllDay: boolean;
  /** Local YYYY-MM-DD date this slice belongs to */
  date: string;
  /** HH:mm start time (clipped to local day, null for all-day) */
  startTime: string | null;
  /** Duration in minutes (clipped to local day, null for all-day) */
  durationMinutes: number | null;
  /** Display label of the full original time range */
  timeLabel: string;
}

export function initCalendarAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthCleared?: () => void
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthCleared?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthCleared?.();
    }
  });
}

export async function signInForCalendar(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Google Calendar access. Please try signing in again.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function signOutCalendar(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}

export function getCalendarAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearCalendarToken(): void {
  cachedAccessToken = null;
}

function toLocalISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatShortTime(d: Date): string {
  return d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: d.getMinutes() === 0 ? undefined : '2-digit',
  });
}

function sanitizeSafeHref(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Ignore malformed URLs
  }
  return '';
}

function sanitizeHexColor(raw: unknown): string {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw)) {
    return raw;
  }
  return '#4f46e5';
}

interface RawCalendarListResponse {
  items?: Array<{
    id?: string;
    summary?: string;
    summaryOverride?: string;
    backgroundColor?: string;
    primary?: boolean;
    selected?: boolean;
  }>;
}

export async function fetchCalendarList(token: string): Promise<GoogleCalendarInfo[]> {
  const res = await fetch(
    'https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader',
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (res.status === 401) {
    clearCalendarToken();
    throw new CalendarAuthError();
  }
  if (!res.ok) {
    throw new Error('Failed to load your Google Calendars.');
  }
  const data = (await res.json()) as RawCalendarListResponse;
  const items = data.items ?? [];
  return items
    .filter((item): item is Required<Pick<typeof item, 'id'>> & typeof item => Boolean(item.id))
    .map((item) => ({
      id: item.id,
      summary: (item.summaryOverride || item.summary || 'Calendar').trim(),
      backgroundColor: sanitizeHexColor(item.backgroundColor),
      primary: Boolean(item.primary),
      selected: item.selected !== false,
    }))
    .sort((a, b) => {
      if (a.primary !== b.primary) return a.primary ? -1 : 1;
      return a.summary.localeCompare(b.summary);
    });
}

interface RawCalendarEventsResponse {
  items?: Array<{
    id?: string;
    summary?: string;
    location?: string;
    description?: string;
    htmlLink?: string;
    status?: string;
    start?: { dateTime?: string; date?: string };
    end?: { dateTime?: string; date?: string };
    attendees?: Array<{ self?: boolean; responseStatus?: string }>;
  }>;
}

export async function fetchCalendarEventsForRange(
  token: string,
  calendars: GoogleCalendarInfo[],
  visibleDays: string[]
): Promise<GoogleCalendarEvent[]> {
  if (calendars.length === 0 || visibleDays.length === 0) return [];

  const [sy, sm, sd] = visibleDays[0].split('-').map(Number);
  const [ey, em, ed] = visibleDays[visibleDays.length - 1].split('-').map(Number);
  const rangeStart = new Date(sy, (sm || 1) - 1, sd || 1, 0, 0, 0, 0);
  const rangeEnd = new Date(ey, (em || 1) - 1, ed || 1, 23, 59, 59, 999);
  const visibleSet = new Set(visibleDays);

  const timeMin = encodeURIComponent(rangeStart.toISOString());
  const timeMax = encodeURIComponent(rangeEnd.toISOString());

  const results = await Promise.all(
    calendars.map(async (cal) => {
      const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
        cal.id
      )}/events?singleEvents=true&orderBy=startTime&maxResults=250&timeMin=${timeMin}&timeMax=${timeMax}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        clearCalendarToken();
        throw new CalendarAuthError();
      }
      if (!res.ok) {
        // Skip calendars that fail individually (e.g. temporarily unavailable)
        return [] as GoogleCalendarEvent[];
      }
      const data = (await res.json()) as RawCalendarEventsResponse;
      const items = data.items ?? [];
      const slices: GoogleCalendarEvent[] = [];

      for (const ev of items) {
        if (!ev.id || ev.status === 'cancelled') continue;
        // Skip events the user explicitly declined
        const selfAttendee = ev.attendees?.find((a) => a.self);
        if (selfAttendee?.responseStatus === 'declined') continue;

        const title = (ev.summary || '(No title)').trim();
        const location = (ev.location || '').trim();
        const description = (ev.description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
        const htmlLink = sanitizeSafeHref(ev.htmlLink);

        // All-day event
        if (ev.start?.date) {
          const startParts = ev.start.date.split('-').map(Number);
          const endParts = (ev.end?.date || ev.start.date).split('-').map(Number);
          const cursor = new Date(startParts[0], (startParts[1] || 1) - 1, startParts[2] || 1);
          const endExclusive = new Date(endParts[0], (endParts[1] || 1) - 1, endParts[2] || 1);
          if (endExclusive <= cursor) {
            endExclusive.setDate(cursor.getDate() + 1);
          }

          let guard = 0;
          while (cursor < endExclusive && guard < 31) {
            const iso = toLocalISO(cursor);
            if (visibleSet.has(iso)) {
              slices.push({
                id: `${cal.id}:${ev.id}:${iso}`,
                calendarId: cal.id,
                calendarName: cal.summary,
                color: cal.backgroundColor,
                title,
                location,
                description,
                htmlLink,
                isAllDay: true,
                date: iso,
                startTime: null,
                durationMinutes: null,
                timeLabel: 'All day',
              });
            }
            cursor.setDate(cursor.getDate() + 1);
            guard += 1;
          }
          continue;
        }

        // Timed event
        if (ev.start?.dateTime && ev.end?.dateTime) {
          const startDt = new Date(ev.start.dateTime);
          const endDt = new Date(ev.end.dateTime);
          if (Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime()) || endDt <= startDt) {
            continue;
          }
          const timeLabel = `${formatShortTime(startDt)}–${formatShortTime(endDt)}`;

          const cursor = new Date(startDt.getFullYear(), startDt.getMonth(), startDt.getDate());
          const lastDay = new Date(endDt.getFullYear(), endDt.getMonth(), endDt.getDate());
          let guard = 0;
          while (cursor <= lastDay && guard < 14) {
            const iso = toLocalISO(cursor);
            if (visibleSet.has(iso)) {
              const dayStart = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate(), 7, 0, 0, 0);
              const dayEnd = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate(), 20, 0, 0, 0);
              const clippedStart = startDt > dayStart ? startDt : dayStart;
              const clippedEnd = endDt < dayEnd ? endDt : dayEnd;

              if (clippedEnd > clippedStart) {
                const startH = String(clippedStart.getHours()).padStart(2, '0');
                const startM = String(clippedStart.getMinutes()).padStart(2, '0');
                const durationMinutes = Math.max(
                  15,
                  Math.round((clippedEnd.getTime() - clippedStart.getTime()) / 60000)
                );
                slices.push({
                  id: `${cal.id}:${ev.id}:${iso}`,
                  calendarId: cal.id,
                  calendarName: cal.summary,
                  color: cal.backgroundColor,
                  title,
                  location,
                  description,
                  htmlLink,
                  isAllDay: false,
                  date: iso,
                  startTime: `${startH}:${startM}`,
                  durationMinutes,
                  timeLabel,
                });
              }
            }
            cursor.setDate(cursor.getDate() + 1);
            guard += 1;
          }
        }
      }

      return slices;
    })
  );

  return results.flat();
}
