// REPAIRS: problems reported after delivery, and repair vendors by city (20271098000000_repairs.sql).
// Words, small rules and shapes the screens share. The database enforces every rule again. Pure, so the tests can run it.

export const REPAIR_BUCKET = 'repair-media'
/** Where a product picture may come from; the picture route signs nothing else. */
export const PICTURE_BUCKETS = ['order-files', 'clickup-draft-files']

export type Status = 'to_plan' | 'approval' | 'repair' | 'resolved'
export const STATUS: Record<Status, { label: string; badge: string }> = {
  to_plan: { label: 'To plan', badge: 'boe-badge-pending' },
  approval: { label: 'Waiting for approval', badge: 'boe-badge-waiting' },
  repair: { label: 'Under repair', badge: 'boe-badge-working' },
  resolved: { label: 'Resolved', badge: 'boe-badge-completed' },
}

export const SKILLS = ['Wood', 'Polish', 'Fabric', 'Metal', 'Cane & rope', 'Stone & glass', 'Fitting']
export type Who = 'vendor' | 'team' | 'part'
export const WHO_LABEL: Record<Exclude<Who, 'vendor'>, string> = { team: 'Our own team', part: 'We send a new piece or part' }

export type Vendor = {
  id: string; name: string; phone: string; city: string; skills: string[]; brief: string | null
  added: { full_name: string | null } | null
}

export type Issue = {
  id: string; number: number; order_id: string | null; old_order_id: string | null
  order_number: string; project: string; city: string; product_code: string | null; product_name: string
  ordered_qty: number | null; image_path: string | null; pieces: number; problem: string
  reported_by: string; created_at: string; status: Status
  who: Who | null; plan: string | null; finish_by: string | null; cost: number | null
  approval_due: boolean; approved_cost: number | null; version: number; resolved_at: string | null
  reporter: { full_name: string | null } | null
  planner: { full_name: string | null } | null
  vendor: { id: string; name: string; phone: string } | null
}

export type EntryKind = 'comment' | 'asked_approval' | 'approved' | 'rejected' | 'started' | 'changed' | 'resolved' | 'reopened'
export type Entry = {
  id: string; kind: EntryKind; body: string | null; author: string; asked: string | null; answered_at: string | null; created_at: string
  writer: { full_name: string | null } | null
  target: { full_name: string | null } | null
}
export const ENTRY_TAG: Record<Exclude<EntryKind, 'comment'>, { label: string; badge: string }> = {
  asked_approval: { label: 'Asked for approval', badge: 'boe-badge-waiting' },
  approved: { label: 'Approved', badge: 'boe-badge-completed' },
  rejected: { label: 'Rejected', badge: 'boe-badge-blocked' },
  started: { label: 'Repair started', badge: 'boe-badge-working' },
  changed: { label: 'Plan changed', badge: 'boe-badge-pending' },
  resolved: { label: 'Resolved', badge: 'boe-badge-completed' },
  reopened: { label: 'Opened again', badge: 'boe-badge-pending' },
}

export type MediaRow = { id: string; entry_id: string | null; path: string; is_video: boolean; created_at: string }

/** What waits on the reader (repair_waiting). */
export type Waiting = {
  id: string; label: string; why: 'approve' | 'asked' | 'plan' | 'check'; who: string; cost: number | null; note: string | null; since: string; version: number
}

/** The product code, or the order when the product was typed. */
export const issueTitle = (i: Pick<Issue, 'product_code' | 'order_number'>) => i.product_code ?? `Order ${i.order_number}`

export const vendorOf = (i: Pick<Issue, 'who' | 'vendor'>) => i.vendor?.name ?? (i.who && i.who !== 'vendor' ? WHO_LABEL[i.who] : '')

export const isLate = (i: Pick<Issue, 'status' | 'finish_by'>, today: string) =>
  i.status === 'repair' && !!i.finish_by && i.finish_by < today

export type Tab = 'open' | 'mine' | 'resolved'

/** The list: one tab, one search, what waits on the reader first, then the oldest. Resolved: the newest first. */
export function listIssues(issues: Issue[], waiting: ReadonlySet<string>, tab: Tab, q: string): Issue[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  return issues
    .filter(i => tab === 'mine' ? waiting.has(i.id) : (i.status === 'resolved') === (tab === 'resolved'))
    .filter(i => {
      const text = [i.number, i.order_number, i.product_code, i.product_name, i.project, i.city, i.problem, vendorOf(i)].join(' ').toLowerCase()
      return words.every(w => text.includes(w))
    })
    .sort((a, b) => tab === 'resolved'
      ? (b.resolved_at ?? '').localeCompare(a.resolved_at ?? '')
      : Number(waiting.has(b.id)) - Number(waiting.has(a.id)) || a.created_at.localeCompare(b.created_at))
}

const OLD_NAMES: Record<string, string> = {
  bangalore: 'Bengaluru', banglore: 'Bengaluru', bombay: 'Mumbai', gurgaon: 'Gurugram', madras: 'Chennai', calcutta: 'Kolkata',
  poona: 'Pune', mysore: 'Mysuru', cochin: 'Kochi', baroda: 'Vadodara',
}
/** One spelling per city, so "pune " and "Bangalore" never make a second one. */
export function cityName(raw: string | null | undefined): string {
  const c = (raw ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
  return OLD_NAMES[c] ?? c.replace(/(^|[\s(-])\p{L}/gu, x => x.toUpperCase())
}

/** Ten digits, or '' when it is not a full Indian number. */
export function phoneDigits(raw: string): string {
  const d = raw.replace(/\D/g, '').replace(/^(?:0091|91(?=\d{10}$)|0(?=\d{10}$))/, '')
  return d.length === 10 ? d : ''
}
export const showPhone = (d: string) => `+91 ${d.slice(0, 5)} ${d.slice(5)}`

export type VendorInput = { name: string; phone: string; city: string; skills: string[]; brief: string | null }
export function readVendor(form: FormData, city?: string): VendorInput | string {
  const text = (k: string) => String(form.get(k) ?? '').trim()
  const v = {
    name: text('name'), phone: phoneDigits(text('phone')), city: cityName(city ?? text('city')),
    skills: form.getAll('skills').map(String), brief: text('brief') || null,
  }
  if (!v.name) return 'Write the vendor’s name.'
  if (!v.phone) return 'Write a full 10-digit phone number.'
  if (!v.city) return 'Write the city.'
  if (!v.skills.length) return 'Choose what the vendor is good at.'
  return v
}

/** Whether "Start without approval" may be offered: never while an approval is owed. */
export const mayStart = (i: Pick<Issue, 'approval_due'>) => !i.approval_due

export const MAX_BYTES = 50 * 1024 * 1024
const VIDEO_TYPES: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', '3gp': 'video/3gpp' }

/** What a chosen file will be sent as, or why it cannot be. A phone sometimes gives no type, so the name decides too. */
export function fileKind(f: { name: string; type: string; size: number }): { video: boolean; type: string; ext: string } | string {
  const ext = f.name.split('.').pop()?.toLowerCase() ?? ''
  const video = VIDEO_TYPES[ext] ?? Object.values(VIDEO_TYPES).find(t => t === f.type)
  if (video) {
    if (f.size > MAX_BYTES) return `${f.name} is over 50 MB. Send a shorter video.`
    return { video: true, type: video, ext: Object.keys(VIDEO_TYPES).find(k => VIDEO_TYPES[k] === video)! }
  }
  if (f.type.startsWith('image/') || /^(jpe?g|png|webp|heic|heif)$/.test(ext)) return { video: false, type: 'image/jpeg', ext: 'jpg' }
  return f.type.startsWith('video/') ? `${f.name} cannot be used. Send the video as MP4 or MOV.` : `${f.name} is not a photo or video.`
}

export function openFor(createdAt: string, today: string, dateOf: (iso: string) => string): string {
  const n = Math.round((Date.parse(today) - Date.parse(dateOf(createdAt))) / 86_400_000)
  return n < 1 ? 'Today' : n === 1 ? '1 day' : `${n} days`
}
