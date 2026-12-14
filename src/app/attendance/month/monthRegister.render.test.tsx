// Server-render tests for the Month register: one row per person, a code in every
// day, today from the machine, and the month's counts beside them.

import { before, test, describe } from 'node:test'
import assert from 'node:assert/strict'
import Module from 'node:module'
import { renderToStaticMarkup } from 'react-dom/server'
import type { MonthRegister as Register, dayCell as DayCellFn } from './MonthRegister'
import { emptyTally, type OverviewData, type OverviewPerson, type StripDay, type StripDayKind } from '@/lib/attendance/attendanceScore'
import type { MachineDayEntry, MachineDayStatus, MachineDayView } from '@/lib/minop/machineDayView'

let MonthRegister: typeof Register
let dayCell: typeof DayCellFn

// The runner cannot load a CSS module, so for this file each class is its own name.
before(async () => {
  const loaders = (Module as unknown as { _extensions: Record<string, (mod: { exports: unknown }) => void> })._extensions
  loaders['.css'] = mod => {
    mod.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }
  }
  ;({ MonthRegister, dayCell } = await import('./MonthRegister'))
})

// December 2026: the 6th is a Sunday, the 7th a Monday, the 8th today.
const strip: StripDay[] = [
  { date: '2026-12-04', kind: 'absent', checkInAt: null, checkOutAt: null, hours: 0 },
  { date: '2026-12-05', kind: 'late', checkInAt: '2026-12-05T05:21:00Z', checkOutAt: '2026-12-05T13:12:00Z', hours: 6.85 },
  { date: '2026-12-06', kind: 'off' },
  { date: '2026-12-07', kind: 'ok', checkInAt: '2026-12-07T04:28:00Z', checkOutAt: '2026-12-07T13:05:00Z', hours: 7.6 },
  { date: '2026-12-08', kind: 'pending' },
  { date: '2026-12-09', kind: 'pending' },
]

const person = (over: Partial<OverviewPerson>): OverviewPerson => ({
  id: 'z', name: 'Zoya Sample', code: null, machineId: '130', strip,
  tally: { ...emptyTally(), ok: 1, late: 1, absent: 1 }, counted: 3, score: 58, band: 'attention', rank: 2,
  notRanked: null, reason: '', usualArrival: null, history: [], delta: null, ...over,
})

const data = (over: Partial<OverviewData> = {}): OverviewData => ({
  year: 2026, month: 12, coverageThrough: '2026-12-07', workingDaysCounted: 3, months: [],
  company: { score: 79, history: [], delta: null },
  totals: { late: { total: 1, people: 1, top: null }, absent: { total: 1, people: 1, top: null }, miss: { total: 0, people: 0, top: null } },
  people: [
    person({}),
    person({ id: 'a', name: 'Aman Sample', machineId: null, band: 'great', score: 100, tally: { ...emptyTally(), ok: 3 } }),
  ],
  pendingRequests: 0, noMachineId: 1, fellBackFrom: null, ...over,
})

const entry = (over: Partial<MachineDayEntry>): MachineDayEntry => ({
  userId: 'z', name: 'Zoya Sample', machineId: '130', checkInAt: null, checkOutAt: null, hoursWorked: null,
  lateMinutes: null, status: 'no_punch_yet', group: 'no_punch', approved: false, note: null, ...over,
})

const today = (entries: MachineDayEntry[], date = '2026-12-08'): MachineDayView => ({
  date, today: date, earliest: '2026-12-01',
  health: { state: 'sending', today: date, lastPunch: null },
  entries, counts: {} as MachineDayView['counts'], strays: [], nonSales: [],
})

const render = (d = data(), t: MachineDayView | null = null) => renderToStaticMarkup(<MonthRegister data={d} today={t} />)

describe('what one day shows', () => {
  test('every kind of day has a code or says why it is blank', () => {
    const codes: Record<StripDayKind, string> = {
      ok: 'P', late: 'LT', early: 'LE', miss: 'MP', half: 'HD', absent: 'A', leave: 'LV',
      off: '', not_employed: '', pending: '', unknown: '—',
    }
    for (const [kind, code] of Object.entries(codes) as Array<[StripDayKind, string]>) {
      const cell = dayCell({ date: '2026-12-06', kind })
      assert.equal(cell.code, code, kind)
      assert.ok(cell.label.length > 0, `${kind} has a label`)
    }
  })

  test('a Sunday is blank and a weekday holiday is H', () => {
    assert.equal(dayCell({ date: '2026-12-06', kind: 'off' }).label, 'Sunday')
    assert.deepEqual(dayCell({ date: '2026-12-25', kind: 'off' }), { code: 'H', label: 'Holiday', tone: 'holiday' })
  })

  test('today comes from the machine, every status of it', () => {
    const statuses: MachineDayStatus[] = [
      'in_office', 'left', 'no_punch_yet', 'no_punch', 'cant_tell', 'on_leave', 'day_off', 'morning_missing', 'evening_missing', 'no_machine_id',
    ]
    for (const status of statuses) assert.ok(dayCell({ date: '2026-12-08', kind: 'pending' }, entry({ status })).label, status)
    assert.equal(dayCell({ date: '2026-12-08', kind: 'pending' }, entry({ status: 'in_office', lateMinutes: 30 })).label, 'In office now, late 30 min')
    assert.equal(dayCell({ date: '2026-12-08', kind: 'pending' }, entry({ status: 'left', lateMinutes: 12 })).code, 'LT')
    assert.equal(dayCell({ date: '2026-12-08', kind: 'pending' }, entry({ status: 'left' })).code, 'P')
  })
})

describe('the register', () => {
  test('one row per person, by name, with the Machine ID', () => {
    const html = render()
    assert.ok(html.indexOf('Aman Sample') < html.indexOf('Zoya Sample'), 'A before Z')
    assert.ok(html.includes('Machine ID 130'))
    assert.ok(html.includes('No Machine ID'))
  })

  test('each day says what it is in words, not only by colour', () => {
    const html = render()
    assert.ok(html.includes('aria-label="Zoya Sample, Friday 4 December: Absent"'))
    assert.ok(html.includes('aria-label="Zoya Sample, Saturday 5 December: Late"'))
    assert.ok(html.includes('>LT</button>'))
    assert.ok(html.includes('title="Sunday"'))
  })

  test('the counts and the score sit beside the days', () => {
    const html = render()
    assert.ok(html.includes('>58</span>'))
    assert.ok(html.includes('>100</span>'))
    assert.match(html, /Needs attention<span class="filterCount">1</)
  })

  test('a name opens that person in Monthly Review for this month', () => {
    assert.ok(render().includes('href="/attendance/monthly-review/z?year=2026&amp;month=12"'))
  })

  test('today fills in from the machine, with the line about it', () => {
    const html = render(data(), today([entry({ status: 'in_office', checkInAt: '2026-12-08T05:00:00Z', lateMinutes: 30 })]))
    assert.ok(html.includes('aria-label="Zoya Sample, Tuesday 8 December: In office now, late 30 min"'))
    assert.ok(html.includes('Today: 1 of 1 person has punched in, 1 late so far.'))
    assert.ok(html.includes('href="/attendance/today"'))
    assert.ok(html.includes('Here today'))
  })

  test('a past month has no today column and no line about today', () => {
    const html = render(data(), today([entry({ status: 'in_office' })], '2027-01-04'))
    assert.equal(html.includes('Here today'), false)
    assert.equal(html.includes('Open Today'), false)
    assert.equal(html.includes('In office now,'), false)
  })

  test('the legend names every code', () => {
    const html = render()
    for (const text of ['On time', 'Late', 'Left early', 'One punch missing', 'Half day', 'Absent', 'Approved leave', 'Holiday', 'In office now', 'No punch yet today']) {
      assert.ok(html.includes(text), text)
    }
  })
})
