// Server-render tests for the Month register: one row per person, a code in every
// day, today from the machine, and the month's counts beside them.

import { before, test, describe } from 'node:test'
import assert from 'node:assert/strict'
import Module from 'node:module'
import { renderToStaticMarkup } from 'react-dom/server'
import type { MonthRegister as Register, dayCell as DayCellFn, timeCell as TimeCellFn, WeekCells as WeekCellsFn, WeekHead as WeekHeadFn, weekHours as WeekHoursFn } from './MonthRegister'
import { emptyTally, type OverviewData, type OverviewPerson, type StripDay, type StripDayKind } from '@/lib/attendance/attendanceScore'
import type { MachineDayEntry, MachineDayStatus, MachineDayView } from '@/lib/minop/machineDayView'

let MonthRegister: typeof Register
let dayCell: typeof DayCellFn
let timeCell: typeof TimeCellFn
let WeekCells: typeof WeekCellsFn
let WeekHead: typeof WeekHeadFn
let weekHours: typeof WeekHoursFn

// The runner cannot load a CSS module, so for this file each class is its own name.
before(async () => {
  const loaders = (Module as unknown as { _extensions: Record<string, (mod: { exports: unknown }) => void> })._extensions
  loaders['.css'] = mod => {
    mod.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }
  }
  ;({ MonthRegister, dayCell, timeCell, WeekCells, WeekHead, weekHours } = await import('./MonthRegister'))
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

// The register tests read the codes; In and out has its own block.
const render = (d = data(), t: MachineDayView | null = null) => renderToStaticMarkup(<MonthRegister data={d} today={t} view="codes" />)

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

describe('the In and out view', () => {
  const t = (inAt: string, outAt: string, hours: string | null, inWarn = false, outWarn = false, now = false) => ({ inAt, outAt, hours, inWarn, outWarn, now })

  test('a day with punches shows in over out, IST, 24-hour with two-digit hours, and the hours worked', () => {
    assert.deepEqual(timeCell(strip[1]), t('10:51', '18:42', '6h51', true), 'late: the in time needs a look')
    assert.deepEqual(timeCell(strip[3]), t('09:58', '18:35', '7h36'), 'on time: nothing needs a look')
    assert.deepEqual(timeCell({ date: '2026-12-04', kind: 'half', checkInAt: '2026-12-04T08:35:00Z', checkOutAt: '2026-12-04T13:00:00Z', hours: 3.5 }), t('14:05', '18:30', '3h30', false, true))
    assert.deepEqual(timeCell({ date: '2026-12-04', kind: 'early', checkInAt: '2026-12-04T04:30:00Z', checkOutAt: '2026-12-04T10:30:00Z', hours: 5.25 }), t('10:00', '16:00', '5h15', false, true))
  })

  test('a missing punch is a dash on its side, and a day with no punch keeps its code', () => {
    assert.deepEqual(timeCell({ date: '2026-12-04', kind: 'miss', checkInAt: '2026-12-04T04:30:00Z', checkOutAt: null, hours: 0 }), t('10:00', '—', null, false, true))
    assert.deepEqual(timeCell({ date: '2026-12-04', kind: 'miss', checkInAt: null, checkOutAt: '2026-12-04T13:00:00Z', hours: 0 }), t('—', '18:30', null, true, false))
    assert.equal(timeCell(strip[0]), null)
    assert.equal(timeCell({ date: '2026-12-09', kind: 'pending' }), null)
  })

  test('today comes from the machine: in office shows now', () => {
    const cell = timeCell({ date: '2026-12-08', kind: 'pending' }, entry({ status: 'in_office', checkInAt: '2026-12-08T05:00:00Z', lateMinutes: 30 }))
    assert.deepEqual(cell, t('10:30', 'now', null, true, false, true))
    assert.equal(timeCell({ date: '2026-12-08', kind: 'pending' }, entry({})), null)
  })

  test('the switch shows the view in use, and In and out draws both times as plain text', () => {
    const html = renderToStaticMarkup(<MonthRegister data={data()} today={null} view="times" onViewChange={() => {}} />)
    assert.match(html, /role="group" aria-label="Each day shows"/)
    assert.match(html, /aria-pressed="true"[^>]*>In and out</)
    assert.ok(html.includes('timesMode'))
    assert.ok(html.includes('<span class="tIn tWarn">10:51</span><span class="tOut ">18:42</span>'), 'late: in time marked')
    assert.ok(html.includes('<span class="tIn ">09:58</span><span class="tOut ">18:35</span>'), 'on time: plain')
    assert.ok(html.includes('aria-label="Zoya Sample, Saturday 5 December: Late, in 10:51, out 18:42, 6h51"'), 'the words say it, not only the colour')
    assert.ok(html.includes('>A</button>'), 'absent keeps its code')
    assert.ok(html.includes('in and out, 24-hour'))
    assert.equal(html.includes('▲'), false, 'no marks that spill out of the cell')
  })

  test('In and out is the default, and with no switch handler there is no switch', () => {
    const html = renderToStaticMarkup(<MonthRegister data={data()} today={null} />)
    assert.equal(html.includes('Each day shows'), false)
    assert.ok(html.includes('timesMode'))
    const codes = render()
    assert.equal(codes.includes('timesMode'), false)
    assert.ok(codes.includes('>LT</button>'))
  })
})

describe('the last working days on Today', () => {
  test('each past day is a read-only time cell that says what it is', () => {
    const html = renderToStaticMarkup(<WeekCells days={strip.slice(0, 4)} name="Zoya Sample" />)
    assert.ok(html.includes('aria-label="Zoya Sample, Friday 4 December: Absent"'))
    assert.ok(html.includes('aria-label="Zoya Sample, Saturday 5 December: Late, in 10:51, out 18:42, 6h51"'))
    assert.ok(html.includes('<span class="tIn tWarn">10:51</span>'), 'a late arrival is marked')
    assert.ok(html.includes('aria-label="Zoya Sample, Monday 7 December: On time, in 09:58, out 18:35, 7h36"'))
    assert.equal(html.includes('<button'), false, 'nothing to click')
    assert.equal((html.match(/class="weekSlot"/g) ?? []).length, 4, 'one slot a day, so they line up')
  })

  test('the hours total adds the worked days, counts absences as nothing, and waits for the data', () => {
    const days = [
      { date: '2026-12-07', kind: 'ok' as const, hours: 7.5 },
      { date: '2026-12-08', kind: 'absent' as const },
      { date: '2026-12-09', kind: 'half' as const, hours: 3.25 },
    ]
    assert.equal(weekHours(days), 10.75)
    assert.equal(weekHours([{ date: '2026-12-08', kind: 'absent' }]), 0)
    assert.equal(weekHours([{ date: '2026-12-08', kind: 'pending' }, { date: '2026-12-09', kind: 'pending' }]), null)
  })

  test('the labels name the weekday and date of each slot', () => {
    const html = renderToStaticMarkup(<WeekHead dates={['2026-12-05', '2026-12-07']} />)
    assert.ok(html.includes('>S 5</span>'))
    assert.ok(html.includes('>M 7</span>'))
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

test('Informed or not counts each person’s days, and the day grid makes way for it', () => {
  const marked: StripDay[] = strip.map(d => d.kind === 'late'
    ? { ...d, notices: [{ what: 'late', informed: false }, { what: 'break', informed: true }] }
    : d.kind === 'absent' ? { ...d, notices: [{ what: 'off', informed: true }] } : d)
  const html = renderToStaticMarkup(<MonthRegister data={data({ people: [person({ strip: marked })] })} today={null} view="notice" />).replace(/<!-- -->/g, '')
  for (const words of ['Late coming', 'Early going', 'Break', 'Half day or leave', '1 uninformed', '1 informed']) assert.ok(html.includes(words), words)
  assert.equal(html.split('1 informed').length - 1, 2)
  assert.equal(html.includes('10:51'), false)
})
