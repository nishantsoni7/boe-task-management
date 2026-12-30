// Hiring pieces 1 to 5: the pure parts — reading a job portal's sheet, a name from a resume's file name, the file rule,
// and the form checks — plus the pins that keep the browser's lists in step with the migration.
// Run: npm run test:file -- src/lib/hiring/hiring.test.ts
// The database itself is proven by supabase/tests/hiring_resume_bank_pglite.mjs.

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { mapHeader, readMonthlySalary, readSheet, readYears } from './importSheet'
import { HIRING_FILE_MAX_BYTES, hiringFileType, nameFromFileName, refuseFile } from './files'
import { EMPTY_CANDIDATE, stageProblem, validateCandidate } from './form'
import { hiringInterviewCards, type MyRoundRow } from '../modules/forYouWork'
import { zipSync, strToU8 } from 'fflate'
import { cleanReading, docxText, pickResume, resumeSchema } from './resumeReader'
import { fitLine, DECISIONS, INTERVIEW_STATUSES, NOT_SUITABLE_REASONS, OFFER_STATUSES, OPENING_STATUSES, PLACES, RELOCATE, ROUNDS, SALARY_FITS, SOURCES, STAGES, fromIstInput, openingName, toIstInput } from './constants'

const MIGRATION = readFileSync(join(process.cwd(), 'supabase/migrations/20271034000000_hiring_resume_bank.sql'), 'utf8')

describe('a job portal sheet', () => {
  test('columns are found by their words, whatever the portal calls them', () => {
    const map = mapHeader(['S.No', 'Candidate Name', 'Mobile No.', 'Email ID', 'Current Location', 'Current Designation',
      'Current Company', 'Total Experience', 'Current CTC', 'Expected CTC', 'Notice Period', 'Key Skills'])
    assert.deepEqual(map, {
      full_name: 1, phone: 2, email: 3, city: 4, current_job_title: 5, current_company: 6,
      total_experience_years: 7, current_salary: 8, expected_salary: 9, notice_period: 10, skills: 11,
    })
  })

  test('the heading row may sit under a title, and blank rows are skipped', () => {
    const read = readSheet([
      ['Applicants export, 18 Dec 2026'],
      [],
      ['Name', 'Phone', 'Experience', 'Expected Salary'],
      ['Ramesh Kumar', '98765 43210 / 91234 56789', '3 Years 6 Months', '3.5 Lacs'],
      ['', '', '', ''],
      ['Sita', '9000000001', 'Fresher', '18000'],
    ])
    assert.ok(read.ok)
    assert.equal(read.headerRow, 3)
    assert.equal(read.blank, 1)
    assert.deepEqual(read.rows.map(r => [r.row, r.full_name, r.phone, r.total_experience_years, r.expected_salary]), [
      [4, 'Ramesh Kumar', '98765 43210', '3.5', '29167'],
      [6, 'Sita', '9000000001', '0', '18000'],
    ])
  })

  test('a sheet without a name and a phone column is refused in words', () => {
    const read = readSheet([['Product', 'Price'], ['Chair', '100']])
    assert.equal(read.ok, false)
  })

  test('years and salaries read the way Indian portals write them', () => {
    assert.equal(readYears('4'), '4')
    assert.equal(readYears('2 yrs'), '2')
    assert.equal(readYears('1y 3m'), '1.3')
    assert.equal(readYears('lots'), '')
    assert.equal(readMonthlySalary('INR 3,60,000'), '30000')
    assert.equal(readMonthlySalary('25000'), '25000')
    assert.equal(readMonthlySalary('25k'), '25000')
    assert.equal(readMonthlySalary(''), '')
  })
})

describe('resume files', () => {
  test('a first name guess from the file name', () => {
    assert.equal(nameFromFileName('Rahul_Sharma_Resume_2026.pdf'), 'Rahul Sharma')
    assert.equal(nameFromFileName('CV - PRIYA JOSHI (1).docx'), 'Priya Joshi')
    assert.equal(nameFromFileName('AmitKumarCV.pdf'), 'Amit Kumar')
    assert.equal(nameFromFileName('resume.pdf'), 'Resume')
  })

  test('the kinds and size the bucket accepts, said before uploading', () => {
    assert.equal(hiringFileType({ name: 'a.DOCX', type: '' }), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    assert.equal(refuseFile({ name: 'a.pdf', type: 'application/pdf', size: 1000 }), null)
    assert.match(refuseFile({ name: 'a.exe', type: '', size: 1000 }) ?? '', /not a kind we keep/)
    assert.match(refuseFile({ name: 'a.pdf', type: '', size: HIRING_FILE_MAX_BYTES + 1 }) ?? '', /over/)
  })

  test('the browser list of file types is the bucket list', () => {
    const bucket = /'hiring-files', 'hiring-files', false, \d+,\s*array\[([^\]]+)\]/.exec(MIGRATION)?.[1] ?? ''
    for (const ext of ['pdf', 'doc', 'docx', 'jpg', 'png', 'webp', 'heic', 'heif']) {
      const mime = hiringFileType({ name: `x.${ext}`, type: '' })
      assert.ok(mime && bucket.includes(`'${mime}'`), `${ext} (${mime}) is allowed by the bucket`)
    }
    assert.match(MIGRATION, new RegExp(`'hiring-files', 'hiring-files', false, ${HIRING_FILE_MAX_BYTES}`))
  })
})

describe('the candidate form', () => {
  test('only the name is required', () => {
    assert.deepEqual(validateCandidate({ ...EMPTY_CANDIDATE, full_name: 'Ramesh' }), {})
    assert.ok(validateCandidate(EMPTY_CANDIDATE).full_name)
  })

  test('a bad phone, email, years or salary is named next to its box', () => {
    const e = validateCandidate({ ...EMPTY_CANDIDATE, full_name: 'R', phone: '12345', email: 'x', total_experience_years: '70',
      expected_salary: '25k', consent: true })
    assert.deepEqual(Object.keys(e).sort(), ['consent_how', 'email', 'expected_salary', 'phone', 'total_experience_years'])
  })

  test('the source list is the table CHECK list', () => {
    const check = /r\.source not in \(([^)]+)\)/.exec(MIGRATION)?.[1] ?? ''
    const sql = [...check.matchAll(/'([a-z_]+)'/g)].map(m => m[1]).sort()
    assert.deepEqual(SOURCES.map(s => s.value).sort(), sql)
  })
})

describe('stages (piece 2)', () => {
  const STAGES_SQL = readFileSync(join(process.cwd(), 'supabase/migrations/20271035000000_hiring_stages.sql'), 'utf8')
  const keys = (re: RegExp) => [...(re.exec(STAGES_SQL)?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map(m => m[1]).sort()

  test('the stage and reason lists are the table CHECK lists', () => {
    assert.deepEqual(STAGES.map(s => s.value).sort(), keys(/add column stage text not null default 'new' check \(stage in \(([^)]+)\)/))
    const latest = readFileSync(join(process.cwd(), 'supabase/migrations/20271081000000_hiring_reject_reasons.sql'), 'utf8')
    const reasons = /stage_reason in \(([^)]+)\)/.exec(latest)?.[1] ?? ''
    assert.deepEqual(NOT_SUITABLE_REASONS.map(r => r.value).sort(), [...reasons.matchAll(/'([a-z_]+)'/g)].map(m => m[1]).sort())
  })

  test('Not suitable needs a reason, "other" needs words, and a note is at most 300 characters', () => {
    assert.equal(stageProblem('shortlisted', '', ''), null)
    assert.match(stageProblem('not_suitable', '', '') ?? '', /Choose why/)
    assert.equal(stageProblem('not_suitable', 'salary_too_high', ''), null)
    assert.match(stageProblem('not_suitable', 'other', '  ') ?? '', /few words/)
    assert.equal(stageProblem('not_suitable', 'other', 'Rude on the call'), null)
    assert.match(stageProblem('talent_pool', '', 'x'.repeat(301)) ?? '', /300/)
  })
})

describe('openings (piece 3)', () => {
  const SQL = readFileSync(join(process.cwd(), 'supabase/migrations/20271036000000_hiring_openings.sql'), 'utf8')
  const keys = (re: RegExp) => [...(re.exec(SQL)?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map(m => m[1]).sort()

  test('the status and relocate lists are the table CHECK lists', () => {
    assert.deepEqual(OPENING_STATUSES.map(o => o.value).sort(), keys(/status in \(([^)]+)\)\),/))
    assert.deepEqual(RELOCATE.map(o => o.value).sort(), keys(/will_relocate in \(([^)]+)\)/))
  })

  test('an opening is named by its own title, else its role', () => {
    assert.equal(openingName({ title: 'Carpenter – kitchens', role: { name: 'Carpenter', department_id: 'd' } }), 'Carpenter – kitchens')
    assert.equal(openingName({ title: null, role: { name: 'Carpenter', department_id: 'd' } }), 'Carpenter')
    assert.equal(openingName({ title: null, role: null }), 'Opening')
  })
})

describe('interviews (piece 4a)', () => {
  const SQL = readFileSync(join(process.cwd(), 'supabase/migrations/20271037000000_hiring_interviews.sql'), 'utf8')
  const keys = (col: string) => [...(new RegExp(`${col}\\s+[^\\n]*check \\(${col} in \\(([^)]+)\\)\\)`).exec(SQL)?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map(m => m[1]).sort()

  test('every pick list is the table CHECK list', () => {
    assert.deepEqual(ROUNDS.map(o => o.value).sort(), keys('round'))
    assert.deepEqual(PLACES.map(o => o.value).sort(), keys('place'))
    assert.deepEqual(INTERVIEW_STATUSES.map(o => o.value).sort(), keys('status'))
    assert.deepEqual(SALARY_FITS.map(o => o.value).sort(), keys('salary_fit'))
    assert.deepEqual(DECISIONS.map(o => o.value).sort(), keys('decision'))
  })

  test('the booking time is read and written in India time, whatever the device zone', () => {
    assert.equal(fromIstInput('2027-01-05T11:00'), '2027-01-05T11:00:00+05:30')
    assert.equal(toIstInput('2027-01-05T05:30:00Z'), '2027-01-05T11:00')
    assert.equal(fromIstInput(''), '')
  })
})

describe('offers and the For you card (piece 4b)', () => {
  test('the offer statuses are the table CHECK list', () => {
    const SQL = readFileSync(join(process.cwd(), 'supabase/migrations/20271038000000_hiring_offers.sql'), 'utf8')
    const listed = [...(/offer_status in \(([^)]+)\)\)/.exec(SQL)?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map(m => m[1]).sort()
    assert.deepEqual(OFFER_STATUSES.map(o => o.value).sort(), listed)
  })

  test('interview cards: rounds in the next two days (urgent within the hour), then cards owed; cancelled and no-shows never', () => {
    const now = Date.parse('2027-01-05T05:00:00Z')
    const at = (h: number) => new Date(now + h * 3_600_000).toISOString()
    const row = (id: string, h: number, status: string, submitted = false): MyRoundRow =>
      ({ id, round: 'trade_test', scheduled_at: at(h), status, candidate_name: id, submitted })
    const cards = hiringInterviewCards([
      row('far', 72, 'booked'), row('soon', 0.5, 'booked'), row('tomorrow', 20, 'booked'), row('owed', -30, 'done'),
      row('filled', -3, 'done', true), row('gone', 2, 'cancelled'), row('absent', -5, 'no_show'), row('late', -2, 'booked'),
    ], now)
    assert.deepEqual(cards.map(c => [c.label, c.urgent]), [
      ['Interview: soon', true], ['Interview: tomorrow', false], ['Scorecard: owed', true], ['Scorecard: late', false],
    ])
    assert.equal(cards[0].href, '/my-interviews/soon')
  })
})

describe('the AI resume reader (piece 5)', () => {
  const roles = [{ id: 'r1', label: 'Design: Furniture designer' }, { id: 'r2', label: 'Factory: Carpenter' }]
  const openings = [{ opening_id: 'o1', name: 'Carpenter', must_haves: ['Modular kitchens', '2 years'] }]

  test('the answer is cleaned to the table limits; role and openings come back as ids', () => {
    const p = cleanReading({
      full_name: '  Priya   Sharma ', phone: 'n/a', email: 'Priya@Example.com', city: 'Jodhpur',
      total_experience_years: '4.25 years', furniture_experience_years: 'about seventy', skills: ['AutoCAD', '', 'x'.repeat(60)],
      summary: 's'.repeat(400), role: 'Factory: Carpenter', fits: [{ opening: 1, missing: [1, 1, 5, -1] }, { opening: 2, missing: [0] }],
    }, roles, openings)
    assert.equal(p.full_name, 'Priya Sharma')
    assert.equal(p.phone, '', 'something without eight digits is not a phone number')
    assert.equal(p.email, 'priya@example.com')
    assert.equal(p.total_experience_years, '4.3')
    assert.equal(p.furniture_experience_years, '')
    assert.deepEqual(p.skills, ['AutoCAD', 'x'.repeat(40)])
    assert.equal(p.summary.length, 300)
    assert.equal(p.role_id, 'r2')
    assert.deepEqual(p.fits, [{ opening_id: 'o1', must_haves: ['Modular kitchens', '2 years'], missing: ['1'] }])
    assert.equal(cleanReading({ role: 'Made up' }, roles, openings).role_id, '')
    assert.deepEqual(cleanReading(null, roles, openings).fits, [])
  })

  test('the schema only allows the roles on the list (or none)', () => {
    assert.deepEqual(resumeSchema(roles).properties.role.enum, ['', 'Design: Furniture designer', 'Factory: Carpenter'])
  })

  test('a Word .docx gives its words, a paragraph a line; anything else gives null', () => {
    const xml = '<w:document><w:body><w:p><w:r><w:t>Priya Sharma</w:t></w:r></w:p><w:p><w:r><w:t>Designer &amp; maker</w:t><w:tab/><w:t>4 years</w:t></w:r></w:p></w:body></w:document>'
    assert.equal(docxText(zipSync({ 'word/document.xml': strToU8(xml) })), 'Priya Sharma\nDesigner & maker\t4 years')
    assert.equal(docxText(strToU8('not a zip')), null)
    assert.equal(docxText(zipSync({ 'other.xml': strToU8('<a/>') })), null)
  })

  test('the newest resume is read, else the newest file', () => {
    const f = (kind: string, created_at: string) => ({ kind, created_at })
    assert.equal(pickResume([f('resume', '2027-01-01'), f('resume', '2027-02-01'), f('other', '2027-03-01')])?.created_at, '2027-02-01')
    assert.equal(pickResume([f('other', '2027-01-01'), f('portfolio', '2027-03-01')])?.created_at, '2027-03-01')
    assert.equal(pickResume([]), null)
  })

  test('the fit line: fits n of m, what is missing, and a changed list asks for a new check', () => {
    const must = ['Modular kitchens', '2 years']
    assert.equal(fitLine({ fit_for: must, fit_missing: ['2 years'] }, must), 'Fits 1 of 2 · missing: 2 years')
    assert.equal(fitLine({ fit_for: must, fit_missing: [] }, must), 'Fits 2 of 2')
    assert.equal(fitLine({ fit_for: must, fit_missing: [] }, ['Modular kitchens']), 'Must-haves changed: check again')
    assert.equal(fitLine({ fit_for: null, fit_missing: null }, must), null)
    assert.equal(fitLine(undefined, []), null)
  })
})

