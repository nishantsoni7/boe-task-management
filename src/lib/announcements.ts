// Announcements — the rules the screens share, kept free of React and Supabase
// so they can be tested directly.
//
// The database decides who may see what and when (see
// supabase/migrations/20270110000000_announcements.sql). What lives here is
// presentation and form logic: the India date the form defaults to, how an
// admin row is labelled, which unread announcements the banner shows, and the
// file checks (up to 10 files: PDF, Word, Excel, PowerPoint, pictures; see
// 20271012000000) that mirror the bucket so an upload is refused before it starts.

export const ANNOUNCEMENT_BUCKET = 'announcement-files'

/** Mirrors the bucket's file_size_limit (per file). */
export const ANNOUNCEMENT_FILE_MAX_BYTES = 10 * 1024 * 1024

/** Mirrors announcement_set_attachments() and the position CHECK (0-9). */
export const ANNOUNCEMENT_MAX_FILES = 10

/** Mirrors the table's CHECK constraints. */
export const ANNOUNCEMENT_LIMITS = { title: 120, summary: 280, body: 20000 } as const

/** A new announcement runs for this many days, counting the start day. */
export const ANNOUNCEMENT_DEFAULT_DAYS = 15

/** Signed URLs for the files are short-lived; the page asks for fresh ones. */
export const ANNOUNCEMENT_FILE_URL_TTL_SECONDS = 300

/** How many unread announcements the Modules banner lists before "View all". */
export const ANNOUNCEMENT_BANNER_MAX_ROWS = 3

/** One file of an announcement: its object key, the name it was uploaded under, its size. */
export type AnnouncementAttachment = { path: string; name: string; size: number }

/** One row of public.my_announcements(). `attachments` is in order. */
export type MyAnnouncement = {
  id: string
  title: string
  summary: string
  body: string
  starts_on: string
  ends_on: string
  attachments: AnnouncementAttachment[]
  created_at: string
  read_at: string | null
}

/** An announcement as the admin screen reads it (rows of announcement_attachments, unordered). */
export type AdminAnnouncement = {
  id: string
  title: string
  summary: string
  body: string
  starts_on: string
  ends_on: string
  announcement_attachments: (AnnouncementAttachment & { position: number })[]
  ended_at: string | null
  created_at: string
  announcement_recipients: { user_id: string }[]
  announcement_reads: { user_id: string; read_at: string }[]
  /** One row per opening (20271018000000); admins only. */
  announcement_views: { user_id: string; viewed_at: string }[]
}

// ── India dates ──────────────────────────────────────────────────────────────

/** YYYY-MM-DD in Asia/Kolkata at the given instant. */
export function indiaDate(at: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(at)
}

/** Adds whole days to a YYYY-MM-DD date. Pure calendar arithmetic, no time zone. */
export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + days))
  return t.toISOString().slice(0, 10)
}

/** The form's default window: today in India through day 15, inclusive. */
export function defaultAnnouncementWindow(at: Date = new Date()): { startsOn: string; endsOn: string } {
  const startsOn = indiaDate(at)
  return { startsOn, endsOn: addDays(startsOn, ANNOUNCEMENT_DEFAULT_DAYS - 1) }
}

/** "5 Oct 2026" for a YYYY-MM-DD date. */
export function formatAnnouncementDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  })
}

export type AnnouncementStatus = 'scheduled' | 'active' | 'expired' | 'ended'

/**
 * The same rule as public.announcement_is_live, for labelling admin rows.
 * Visibility itself is always the database's decision.
 */
export function announcementStatus(
  a: { starts_on: string; ends_on: string; ended_at: string | null },
  today: string = indiaDate(),
): AnnouncementStatus {
  if (a.ended_at) return 'ended'
  if (today < a.starts_on) return 'scheduled'
  if (today > a.ends_on) return 'expired'
  return 'active'
}

/** Days after an announcement's last day that its reads and views are kept (20271018000000). */
export const ANNOUNCEMENT_ACTIVITY_KEEP_DAYS = 15

/**
 * The same rule as public.announcement_activity_cleared: true once the keep days have
 * passed since the last day (end date, or the India day it was ended early if sooner).
 */
export function announcementActivityCleared(
  a: { ends_on: string; ended_at: string | null },
  today: string = indiaDate(),
): boolean {
  const endedOn = a.ended_at ? indiaDate(new Date(a.ended_at)) : a.ends_on
  const lastDay = endedOn < a.ends_on ? endedOn : a.ends_on
  return today > addDays(lastDay, ANNOUNCEMENT_ACTIVITY_KEEP_DAYS)
}

/** One person's openings of one announcement: how many, first and last. Null when never opened. */
export function summariseViews(
  views: { user_id: string; viewed_at: string }[],
  userId: string,
): { count: number; first: string; last: string } | null {
  const times = views.filter(v => v.user_id === userId).map(v => v.viewed_at).sort()
  return times.length ? { count: times.length, first: times[0], last: times[times.length - 1] } : null
}

/** "14 Dec, 3:05 pm" in India time. */
export function formatAnnouncementTime(at: string): string {
  return new Date(at).toLocaleString('en-IN', {
    day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata',
  })
}

// ── The banner ───────────────────────────────────────────────────────────────

/** What the Modules banner shows: nothing, one announcement, or a count and a short list. */
export function bannerContent(list: MyAnnouncement[]): {
  unread: MyAnnouncement[]
  shown: MyAnnouncement[]
  more: number
} {
  const unread = list.filter(a => !a.read_at)
  const shown = unread.slice(0, ANNOUNCEMENT_BANNER_MAX_ROWS)
  return { unread, shown, more: unread.length - shown.length }
}

// ── The files: up to 10, PDF, Word, Excel, PowerPoint or pictures ────────────

/** Mirrors the bucket's allowed_mime_types (20271012000000, same order), with the key ending each is stored under. */
export const ANNOUNCEMENT_FILE_TYPES = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'text/csv': 'csv',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
} as const

export type AnnouncementFileType = keyof typeof ANNOUNCEMENT_FILE_TYPES

const EXTENSION_TYPES: Record<string, AnnouncementFileType> = {
  ...Object.fromEntries(Object.entries(ANNOUNCEMENT_FILE_TYPES).map(([type, ext]) => [ext, type as AnnouncementFileType])),
  jpeg: 'image/jpeg',
}

/** What the file picker offers: every type and every ending the bucket takes. */
export const ANNOUNCEMENT_FILE_ACCEPT = [...Object.keys(ANNOUNCEMENT_FILE_TYPES), ...Object.keys(EXTENSION_TYPES).map(e => `.${e}`)].join(',')

const extensionOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ''

/** The file's type when it may be attached, else null. A blank reported type falls back to the extension. */
export function announcementFileType(file: { name: string; type: string }): AnnouncementFileType | null {
  if (file.type) return file.type in ANNOUNCEMENT_FILE_TYPES ? (file.type as AnnouncementFileType) : null
  return EXTENSION_TYPES[extensionOf(file.name)] ?? null
}

/** Returns an error to show, or null when the file may be uploaded. */
export function validateAnnouncementFile(file: { name: string; size: number; type: string }): string | null {
  if (file.size === 0) return `${file.name} is empty.`
  if (file.size > ANNOUNCEMENT_FILE_MAX_BYTES) return `${file.name} is over 10 MB.`
  if (!announcementFileType(file)) return `${file.name} cannot be attached: only PDF, Word, Excel, PowerPoint or a picture (JPG, PNG, WebP).`
  return null
}

/**
 * The object key for a file: {announcementId}/{generated}.{ending}. The ending is
 * the file's own when it matches its type (so .jpeg stays .jpeg), else the type's.
 * The first segment is what the storage policies and create/update_announcement
 * check; the name is generated, never user-controlled.
 */
export function buildAnnouncementFilePath(
  announcementId: string, file: { name: string; type: AnnouncementFileType }, now: number = Date.now(),
): string {
  const own = extensionOf(file.name)
  const ext = EXTENSION_TYPES[own] === file.type ? own : ANNOUNCEMENT_FILE_TYPES[file.type]
  return `${announcementId}/${now}_${Math.random().toString(36).slice(2, 10)}.${ext}`
}

/** How the announcement page shows a stored file: a picture inline, a PDF to open, anything else to download. */
export function announcementFileKind(path: string): 'picture' | 'pdf' | 'download' {
  if (/\.(jpe?g|png|webp)$/i.test(path)) return 'picture'
  return /\.pdf$/i.test(path) ? 'pdf' : 'download'
}

/** "1 file" / "3 files", for the list rows. */
export function announcementFileCount(n: number): string {
  return `${n} ${n === 1 ? 'file' : 'files'}`
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

// ── Errors ───────────────────────────────────────────────────────────────────

/**
 * The database raises `ANNOUNCEMENT_<CODE>: message`. Show the message part;
 * anything else becomes a generic line rather than a raw Postgres error.
 */
export function announcementErrorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const msg = typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : ''
  const m = /ANNOUNCEMENT_[A-Z_]+:\s*(.+)$/.exec(msg)
  return m ? m[1] : fallback
}

// ── Form validation, mirroring the table's constraints ───────────────────────

/**
 * The summary column (required, 1-280 characters) written from the full text,
 * since the form has no summary box (owner, 2026-12-11). The lists clamp it to
 * two lines, so it reads as a preview. Cut by code points, as Postgres counts,
 * so an emoji is never split.
 */
export function announcementSummaryFromBody(body: string): string {
  const chars = Array.from(body.replace(/\s+/g, ' ').trim())
  const max = ANNOUNCEMENT_LIMITS.summary
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : chars.join('')
}

export type AnnouncementDraft = {
  title: string
  body: string
  startsOn: string
  endsOn: string
  recipientIds: string[]
}

/**
 * `allowPastEnd` is for editing: an expired announcement may be corrected
 * without moving its dates. A new one must end today or later, as
 * create_announcement also insists.
 */
export function validateAnnouncementDraft(
  d: AnnouncementDraft,
  today: string = indiaDate(),
  { allowPastEnd = false }: { allowPastEnd?: boolean } = {},
): string | null {
  if (!d.title.trim()) return 'Add a title.'
  if (d.title.trim().length > ANNOUNCEMENT_LIMITS.title) return `The title must be ${ANNOUNCEMENT_LIMITS.title} characters or fewer.`
  if (!d.body.trim()) return 'Add the full text.'
  if (d.body.trim().length > ANNOUNCEMENT_LIMITS.body) return 'The full text is too long.'
  if (!d.startsOn || !d.endsOn) return 'Choose a start and an end date.'
  if (d.endsOn < d.startsOn) return 'The end date must be on or after the start date.'
  if (!allowPastEnd && d.endsOn < today) return 'The end date has already passed.'
  if (d.recipientIds.length === 0) return 'Choose at least one person to show this announcement to.'
  return null
}
