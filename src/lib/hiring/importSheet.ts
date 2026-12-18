import type { ImportRow } from './api'

// A job portal's Excel or CSV export, read into candidate rows. Every portal names its columns differently, so the
// header row is found by the words in it ("Mobile", "Current CTC", "Key Skills"...) and nothing has to be set up.
// Pure: the screen reads the file with xlsx (header: 1) and hands the grid here.

export type SheetField = 'full_name' | 'phone' | 'email' | 'city' | 'current_company' | 'current_job_title'
  | 'total_experience_years' | 'current_salary' | 'expected_salary' | 'notice_period' | 'skills' | 'notes'

export const FIELD_NAMES: Record<SheetField, string> = {
  full_name: 'Name', phone: 'Phone', email: 'Email', city: 'City', current_company: 'Company',
  current_job_title: 'Current job', total_experience_years: 'Experience (years)', current_salary: 'Current salary (a month)',
  expected_salary: 'Expected salary (a month)', notice_period: 'Notice period', skills: 'Skills', notes: 'Notes',
}

// Checked in this order, so "expected ctc" is taken before plain "ctc", and "notice period" before anything else.
const ALIASES: [SheetField, RegExp][] = [
  ['expected_salary', /^(expected|desired) (salary|ctc|pay)/],
  ['current_salary', /^(current|present|last) (salary|ctc|pay)|^(salary|ctc|monthly salary)$/],
  ['notice_period', /^notice/],
  ['total_experience_years', /experience|^exp\b|^total exp|years of exp/],
  ['email', /^e ?mail|email/],
  ['phone', /phone|mobile|contact|whatsapp|^cell/],
  ['full_name', /^(full |candidate |applicant |candidate s )?name$|^candidate$|^applicant$/],
  ['city', /^(current |present |preferred )?(city|location)|^city$/],
  ['current_company', /^(current |present |last )?(company|employer|organi[sz]ation)/],
  ['current_job_title', /^(current |present |last )?(designation|job title|title|role|position|profile)/],
  ['skills', /skill/],
  ['notes', /^(remarks?|comments?|notes?)$/],
]

const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Which column holds which field, from one header row. A field is taken from its first matching column only. */
export function mapHeader(header: readonly unknown[]): Partial<Record<SheetField, number>> {
  const map: Partial<Record<SheetField, number>> = {}
  header.forEach((cell, i) => {
    const h = norm(cell)
    if (!h) return
    const hit = ALIASES.find(([field, re]) => map[field] === undefined && re.test(h))
    if (hit) map[hit[0]] = i
  })
  return map
}

/** "3 Years 6 Months", "3.5 yrs", "3y 6m", 4 -> years with one decimal; '' when it cannot be read. */
export function readYears(v: unknown): string {
  const t = String(v ?? '').toLowerCase().trim()
  if (!t) return ''
  if (/^\d+(\.\d+)?$/.test(t)) return t
  const y = /(\d+(?:\.\d+)?)\s*(?:y|yr|yrs|year|years)\b/.exec(t)
  const m = /(\d+)\s*(?:m|mo|mos|month|months)\b/.exec(t)
  if (!y && !m) return /fresher/.test(t) ? '0' : ''
  return String(Math.round(((y ? Number(y[1]) : 0) + (m ? Number(m[1]) / 12 : 0)) * 10) / 10)
}

/**
 * Rupees a month. Portals give a yearly CTC: "3.5 Lacs", "INR 3,50,000", "3.5 LPA".
 * shortcut: lakhs, or any plain figure of 2,00,000 or more, is read as a year and divided by 12; anything smaller
 * is read as a month. Good for Indian portals; revisit if a portal exports monthly figures above 2 lakh.
 */
export function readMonthlySalary(v: unknown): string {
  const t = String(v ?? '').toLowerCase().replace(/,/g, '').trim()
  if (!t) return ''
  const n = /(\d+(?:\.\d+)?)/.exec(t)
  if (!n) return ''
  const num = Number(n[1])
  if (/lac|lakh|lpa|\d\s*l\b/.test(t)) return String(Math.round((num * 100000) / 12))
  if (/\d\s*k\b|thousand/.test(t)) return String(Math.round(num * 1000))
  return String(num >= 200000 ? Math.round(num / 12) : Math.round(num))
}

/** The first number in a cell that may hold two ("98765 43210 / 91234 56789"). */
function readPhone(v: unknown): string {
  const t = String(v ?? '').trim()
  return t.split(/[,/;|]|\s{2,}/)[0]?.trim() ?? ''
}

export type SheetRead =
  | { ok: true; headerRow: number; map: Partial<Record<SheetField, number>>; rows: ImportRow[]; blank: number }
  | { ok: false; why: string }

/** Find the header (one of the first 10 rows naming a name and a phone column) and read every row under it. */
export function readSheet(grid: readonly (readonly unknown[])[]): SheetRead {
  let headerRow = -1
  let map: Partial<Record<SheetField, number>> = {}
  for (let i = 0; i < Math.min(grid.length, 10); i++) {
    const m = mapHeader(grid[i] ?? [])
    if (m.full_name !== undefined && m.phone !== undefined) { headerRow = i; map = m; break }
  }
  if (headerRow < 0) return { ok: false, why: 'No column for the name and the phone number was found in the first 10 rows.' }
  const cell = (r: readonly unknown[], f: SheetField) => (map[f] === undefined ? '' : String(r[map[f] as number] ?? '').trim())
  const rows: ImportRow[] = []
  let blank = 0
  for (let i = headerRow + 1; i < grid.length; i++) {
    const r = grid[i] ?? []
    if (r.every(c => String(c ?? '').trim() === '')) { blank++; continue }
    rows.push({
      row: i + 1,
      full_name: cell(r, 'full_name'),
      phone: readPhone(cell(r, 'phone')),
      email: cell(r, 'email'),
      city: cell(r, 'city'),
      current_company: cell(r, 'current_company'),
      current_job_title: cell(r, 'current_job_title'),
      total_experience_years: readYears(cell(r, 'total_experience_years')),
      current_salary: readMonthlySalary(cell(r, 'current_salary')),
      expected_salary: readMonthlySalary(cell(r, 'expected_salary')),
      notice_period: cell(r, 'notice_period').slice(0, 60),
      skills: cell(r, 'skills'),
      notes: cell(r, 'notes').slice(0, 4000),
    })
  }
  return { ok: true, headerRow: headerRow + 1, map, rows, blank }
}
