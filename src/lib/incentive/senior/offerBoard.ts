// The owner's hub, worked out from what the database already answers: who a page is for, how far it has come (shared,
// locked, accepted) and which group it belongs to. No name or key is written here; everything comes from the rows.
import type { OfferState, SharePerson } from './offerApi'
import type { OwnerDocListItem } from './ownerApi'

/** One step of an offer. tone "wait": somebody still has to act on it. */
export type OfferStep = { tone: 'done' | 'wait' | 'none'; text: string; sub?: string }
export type OfferStage = 'unknown' | 'lock' | 'waiting' | 'unshared' | 'accepted'
export type OfferRow = {
  doc: OwnerDocListItem; stage: OfferStage; name: string; about: string; initials: string
  /** The newest locked version, 0 when none, and whether the person accepted it. */
  version: number; acceptedVersion: boolean
  shared: OfferStep; locked: OfferStep; accepted: OfferStep
}
export type OfferGroup = { stage: OfferStage; title: string; rows: OfferRow[] }

const IST = 'Asia/Kolkata'
export const shortDay = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: IST, day: 'numeric', month: 'short' })
const shortTime = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: IST, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })

/** Titles are written "Name: what it is"; one without a colon is shown whole. */
export function splitTitle(title: string): { name: string; about: string } {
  const at = title.indexOf(':')
  if (at < 1) return { name: title, about: '' }
  const about = title.slice(at + 1).trim()
  return { name: title.slice(0, at).trim(), about: about.charAt(0).toUpperCase() + about.slice(1) }
}

const initialsOf = (name: string) => {
  const words = name.split(/\s+/).filter(Boolean)
  return ((words[0]?.[0] ?? '') + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase()
}
const samePerson = (short: string, full: string) => {
  const a = short.trim().toLowerCase(), b = full.trim().toLowerCase()
  return b === a || b.startsWith(`${a} `)
}

/** state undefined: it could not be read, and the row says so instead of guessing. */
export function offerRow(doc: OwnerDocListItem, state: OfferState | undefined): OfferRow {
  const { name: short, about } = splitTitle(doc.title)
  const matches = !!doc.shared_name && samePerson(short, doc.shared_name)
  const name = matches ? doc.shared_name! : short
  const base = {
    doc, name, initials: initialsOf(name),
    about: doc.shared_with && !matches ? [about, `shared with ${doc.shared_name ?? 'one person'}`].filter(Boolean).join(', ') : about,
  }
  const none: OfferStep = { tone: 'none', text: 'Not yet' }
  // An unshared page may still carry the history of an earlier share: that is not where it stands now.
  if (!doc.shared_with) return { ...base, stage: 'unshared', version: 0, acceptedVersion: false, shared: none, locked: none, accepted: none }

  const shared: OfferStep = { tone: 'done', text: doc.shared_at ? shortDay(doc.shared_at) : 'Shared' }
  if (!state) {
    const unread: OfferStep = { tone: 'none', text: 'Could not be read' }
    return { ...base, stage: 'unknown', version: 0, acceptedVersion: false, shared, locked: unread, accepted: unread }
  }
  const newest = state.history[0]
  if (!newest || newest.version === 0) {
    return { ...base, stage: 'lock', version: 0, acceptedVersion: false, shared, locked: { tone: 'wait', text: 'Not locked' }, accepted: none }
  }
  const at = newest.accepted_at
  return {
    ...base, shared, version: newest.version, acceptedVersion: !!at,
    stage: !state.same ? 'lock' : at ? 'accepted' : 'waiting',
    locked: state.same
      ? { tone: 'done', text: `Version ${newest.version}`, sub: shortTime(newest.locked_at) }
      : { tone: 'wait', text: 'Page changed', sub: `They still see version ${newest.version}` },
    accepted: at ? { tone: 'done', text: state.same ? 'Accepted' : `Version ${newest.version}`, sub: shortTime(at) } : { tone: 'wait', text: 'Waiting' },
  }
}

const GROUPS: [OfferStage, string][] = [
  ['unknown', 'Status could not be read'],
  ['lock', 'Ready for you to lock'],
  ['waiting', 'Waiting for their answer'],
  ['unshared', 'Not shared yet'],
  ['accepted', 'Accepted'],
]

/** What needs the owner first, what is finished last; a group with nobody in it is not drawn. */
export const offerGroups = (rows: OfferRow[]): OfferGroup[] =>
  GROUPS.map(([stage, title]) => ({ stage, title, rows: rows.filter(r => r.stage === stage) })).filter(g => g.rows.length > 0)

/** People who can still be given a page: the database allows one page per person. */
export const freePeople = (people: SharePerson[], docs: OwnerDocListItem[]) => {
  const taken = new Set(docs.map(d => d.shared_with).filter(Boolean))
  return people.filter(p => !taken.has(p.id))
}

/** The one person whose name fits the title, or '' when none or several do: the owner then picks. */
export function suggestedPerson(title: string, people: SharePerson[]): string {
  const fits = people.filter(p => samePerson(splitTitle(title).name, p.name))
  return fits.length === 1 ? fits[0].id : ''
}
