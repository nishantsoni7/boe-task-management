// The score out of 10 on a lead (owner, 2 Jan 2027). AI only takes facts out of the enquiry and the team's updates; the points
// are this fixed rule, so a score can be explained and changed. Advice only: nothing moves, closes or re-allots a lead on it.

export const PROJECTS = ['hotel', 'resort', 'restaurant', 'cafe', 'bar_or_club', 'banquet', 'office', 'other_project', 'home', 'reseller', 'unknown'] as const
export type Project = (typeof PROJECTS)[number]

export const ASKERS = ['owner', 'professional', 'other', 'unknown'] as const

/** What was read. 0, '' and 'unknown' mean it was not said. */
export type LeadRead = {
  summary: string
  project: Project
  seats: number
  pieces: number
  rooms: number
  city: string
  products: string[]
  days: number
  asker: (typeof ASKERS)[number]
  buyer: 'yes' | 'no'
}

const PROJECT_LABEL: Record<Project, string> = {
  hotel: 'Hotel', resort: 'Resort', restaurant: 'Restaurant', cafe: 'Cafe', bar_or_club: 'Bar or club', banquet: 'Banquet hall', office: 'Office',
  other_project: 'A project', home: 'Home use', reseller: 'Buys to sell', unknown: 'Not known',
}

type Facts = { read?: LeadRead | null; location?: string | null; quantity?: string | null; timeline?: string | null; client_type?: string | null; segment?: string | null; contact_role?: string | null }

/**
 * What AI read, with what a person filled in on top: a person is always right, and the score follows their change at once. A quantity
 * or a date a rule cannot read ("2 sofas and 60 chairs") is left to the AI, which reads the lead again after the change.
 */
export function readOf(l: Facts): LeadRead | null {
  if (!l.read) return null
  const r = { ...l.read }
  if (l.location?.trim()) r.city = l.location.trim()
  const size = /^\D*(\d[\d,]*)\s*\+?\s*(?:(?:-|to)\s*\d[\d,]*\s*)?([a-z]*)[\s.]*$/i.exec(l.quantity ?? '')
  if (size) {
    const n = Number(size[1].replace(/,/g, ''))
    const unit = /^(room|key|suite)/i.test(size[2]) ? 'rooms' : /^(seat|cover|chair|pax|guest)/i.test(size[2]) ? 'seats' : 'pieces'
    Object.assign(r, { seats: 0, pieces: 0, rooms: 0, [unit]: n })
  }
  const time = /^\D*(\d+)\s*(?:(?:-|to)\s*\d+\s*)?(day|week|month)s?[\s.]*$/i.exec(l.timeline ?? '')
  if (time) r.days = Number(time[1]) * ({ day: 1, week: 7, month: 30 } as const)[time[2].toLowerCase() as 'day' | 'week' | 'month']
  if (l.segment === 'residential') r.project = 'home'
  if (l.segment === 'reseller') r.project = 'reseller'
  if (l.client_type === 'hotel' || l.client_type === 'resort' || l.client_type === 'restaurant' || l.client_type === 'cafe') r.project = l.client_type
  if (l.contact_role) r.asker = l.contact_role === 'property_owner' ? 'owner' : l.contact_role === 'other' ? 'other' : 'professional'
  return r
}

/** For a list: the best first. "Ask first" sits below a good lead and above a small one, because it may turn out big. */
export function scoreRank(r: LeadRead | null | undefined): number {
  const s = r && scoreLead(r)
  return !s || s.kind === 'ask' ? 3.5 : s.kind === 'score' ? s.score : -1
}

/** The Lead Board's Size filter. The database holds the same rule (sales_lead_size, 20271110000000): change the two together. */
export const SIZES = [
  { value: 'big_medium', label: 'Big and medium' },
  { value: 'big', label: 'Big: 200+ seats or 25+ rooms' },
  { value: 'medium', label: 'Medium: 50+ seats or 10+ rooms' },
] as const

export function matchesSize(r: LeadRead | null | undefined, size: string): boolean {
  const points = r && r.buyer !== 'no' ? sizeOf(r)?.points : 0
  return (points === 4 && size !== 'medium') || (points === 3 && size !== 'big')
}

/** What a size is counted in, as a salesperson writes it ("60 seats"); readOf and sales_lead_size both read these words. */
export const SIZE_UNITS = ['seats', 'rooms', 'pieces'] as const
export type SizeUnit = (typeof SIZE_UNITS)[number]

/** A size already written in an update ("client wants 28 rooms"), so the person does not type it twice. */
export function sizeInWords(text: string): { n: string; unit: SizeUnit } | null {
  const m = /(?:^|[^\d,.])([1-9]\d{0,4})\s*\+?\s*(rooms?|keys|suites?|seats?|seater|covers|pax|guests|chairs|pieces|pcs)\b/i.exec(text)
  return m && { n: m[1], unit: /^(room|key|suite)/i.test(m[2]) ? 'rooms' : /^(piece|pcs)/i.test(m[2]) ? 'pieces' : 'seats' }
}

/** What "Not known yet" adds to the update. While one is newer than SIZE_QUIET_DAYS, the question is not asked again. */
export const SIZE_NOT_KNOWN = 'Asked the size: not known yet.'
const SIZE_QUIET_DAYS = 7

export function asksSize(l: Facts, updates: readonly { at: string; note: string | null }[], now: number): boolean {
  const read = readOf(l)
  return !!read && scoreLead(read).kind === 'ask' && !updates.some(u => u.note?.includes(SIZE_NOT_KNOWN) && now - Date.parse(u.at) < SIZE_QUIET_DAYS * 86_400_000)
}

/** The shortest time BOE takes for an order, in days. */
const OUR_DAYS = 60

export type Part = { label: string; points: number; note?: string }
export type LeadScore =
  | { kind: 'score'; score: number; tone: 'strong' | 'good' | 'small'; parts: Part[]; ask: string[] }
  | { kind: 'ask'; parts: Part[]; ask: string[] }
  | { kind: 'not_buyer' }

function sizeOf(r: LeadRead): Part | null {
  const n = r.seats || r.pieces
  const count = n >= 200 ? 4 : n >= 50 ? 3 : n >= 20 ? 2 : 0
  const rooms = r.rooms >= 25 ? 4 : r.rooms >= 10 ? 3 : r.rooms > 0 ? 2 : 0
  if (!n && !r.rooms) return null
  return rooms > count || !n
    ? { label: `${r.rooms} rooms`, points: rooms }
    : { label: `${n} ${r.seats ? 'seats' : 'pieces'}`, points: count, ...(count === 0 ? { note: 'under 20' } : {}) }
}

/** No size known = no score: a low number would hide a hotel that only has not told us how big it is. */
export function scoreLead(r: LeadRead): LeadScore {
  if (r.buyer === 'no') return { kind: 'not_buyer' }
  const size = sizeOf(r)
  const sells = r.project === 'home' || r.project === 'reseller'
  const parts: Part[] = []
  if (size) parts.push(size)
  if (r.project !== 'unknown') parts.push({ label: PROJECT_LABEL[r.project], points: sells ? 0 : 2, ...(sells ? { note: '3 at most' } : {}) })
  if (r.asker === 'owner') parts.push({ label: 'The owner is asking', points: 1 })
  if (r.asker === 'professional') parts.push({ label: 'Architect or buyer', points: 1 })
  if (r.city) parts.push({ label: r.city, points: 1 })
  if (r.products.length) parts.push({ label: 'Products named', points: 1 })
  if (r.days) parts.push({ label: `Needed in ${r.days} days`, points: r.days >= OUR_DAYS ? 1 : 0, ...(r.days < OUR_DAYS ? { note: `we need ${OUR_DAYS}` } : {}) })

  const ask = [
    r.project === 'unknown' && 'What is the furniture for: a hotel, restaurant or cafe?',
    !size && 'How many seats or rooms?',
    !r.products.length && 'Which furniture do you need?',
    !r.city && 'Which city is it in?',
    !r.days && 'When do you need it?',
  ].filter((q): q is string => !!q)

  if (!size && !sells) return { kind: 'ask', parts, ask }
  const sum = parts.reduce((n, p) => n + p.points, 0)
  const score = sells ? Math.min(sum, 3) : sum
  return { kind: 'score', score, tone: score >= 7 ? 'strong' : score >= 4 ? 'good' : 'small', parts, ask }
}
