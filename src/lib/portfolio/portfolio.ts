// Portfolio (step 1): the shapes and the filter. Access is the database's job (20271080000000).

export const PORTFOLIO_BUCKET = 'portfolio-photos'

export const CATEGORIES = [
  ['hotel', 'Hotel'], ['resort', 'Resort'], ['restaurant', 'Restaurant'],
  ['cafe', 'Cafe'], ['brewery', 'Brewery'], ['other', 'Other'],
] as const

export const CLIENT_ALLOWS = [['not_asked', 'Client not asked yet'], ['yes', 'OK to show clients'], ['no', 'Do not show clients']] as const

export type Photo = { id: string; kind: 'site' | 'factory'; path: string; created_at: string }

export type Project = {
  id: string
  name: string
  city: string | null
  category: (typeof CATEGORIES)[number][0] | null
  year: number | null
  order_number: string | null
  client_allows: (typeof CLIENT_ALLOWS)[number][0]
  showcase: boolean // shown as "Important project"
  on_website: boolean
  notes: string | null
  portfolio_photos: Photo[]
}

export type Filters = { q: string; city: string; category: string; year: string; showcase: string; website: string }

export const labelOf = (list: readonly (readonly [string, string])[], key: string | null) =>
  list.find(([k]) => k === key)?.[1] ?? ''

/** "Mysore · Hotel · 2025", leaving out what is not filled. */
export const metaLine = (p: Pick<Project, 'city' | 'category' | 'year'>) =>
  [p.city, labelOf(CATEGORIES, p.category), p.year].filter(Boolean).join(' · ')

/** One entry per city whatever its capitals: "jaipur" and "Jaipur" are one city. */
export function cityOptions(projects: Pick<Project, 'city'>[]): string[] {
  const seen = new Map<string, string>()
  for (const { city } of projects) if (city && !seen.has(city.toLowerCase())) seen.set(city.toLowerCase(), city)
  return [...seen.values()].sort((a, b) => a.localeCompare(b))
}

export function filterProjects(projects: Project[], f: Filters): Project[] {
  const q = f.q.trim().toLowerCase()
  return projects.filter(p =>
    (!q || [p.name, p.city, p.order_number].some(v => v?.toLowerCase().includes(q))) &&
    (!f.city || p.city?.toLowerCase() === f.city.toLowerCase()) &&
    (!f.category || p.category === f.category) &&
    (!f.year || String(p.year) === f.year) &&
    (!f.showcase || p.showcase) &&
    (!f.website || p.on_website === (f.website === 'yes')))
}

/** The card's picture: the first site photo, else the first factory photo. */
export function coverOf(p: Pick<Project, 'portfolio_photos'>): Photo | null {
  const sorted = [...p.portfolio_photos].sort((a, b) => a.created_at.localeCompare(b.created_at))
  return sorted.find(x => x.kind === 'site') ?? sorted[0] ?? null
}

/** The form's strings as a row: empty becomes null. */
export function toRow(form: FormData) {
  const text = (k: string) => String(form.get(k) ?? '').trim() || null
  return {
    name: text('name'),
    city: text('city'),
    category: text('category'),
    year: text('year') ? Number(text('year')) : null,
    order_number: text('order_number'),
    client_allows: text('client_allows') ?? 'not_asked',
    showcase: form.get('showcase') === 'on',
    on_website: form.get('on_website') === 'on',
    notes: text('notes'),
  }
}

/**
 * A pasted list, one project per line: "Name", "Name, City" or two cells copied from a sheet.
 * Names already in the portfolio (same city, or no city to tell them apart) and repeats are skipped.
 */
export function parseNames(text: string, have: Pick<Project, 'name' | 'city'>[]) {
  const key = (s: string | null) => (s ?? '').trim().toLowerCase()
  const known = [...have]
  const rows: { name: string; city: string | null }[] = []
  let skipped = 0
  for (const line of text.split('\n')) {
    const cut = line.includes('\t') ? line.indexOf('\t') : line.lastIndexOf(',')
    const name = (cut < 0 ? line : line.slice(0, cut)).trim().slice(0, 160)
    const city = (cut < 0 ? '' : line.slice(cut + 1)).trim().slice(0, 80) || null
    if (!name) continue
    if (known.some(p => key(p.name) === key(name) && (!city || !p.city || key(p.city) === key(city)))) { skipped++; continue }
    known.push({ name, city })
    rows.push({ name, city })
  }
  return { rows, skipped }
}
