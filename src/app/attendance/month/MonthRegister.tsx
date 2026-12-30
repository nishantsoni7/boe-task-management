'use client'

// Month: everyone's month in one table, one row per person and one column per
// day, in over out times in each cell (17 Dec 2026; a code with &view=codes) and the month's counts on the right (owner,
// 14 Dec 2026, Option A of the two mockups). Presentation only: the days come
// from /api/attendance/overview, read through the payroll engine like Monthly
// Review, and today's column from the machine day the Today tab reads.

import { useEffect, useMemo, useRef, useState } from 'react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { Download, Search, X } from 'lucide-react'
import { MONTH_NAMES, StatusFilter, ui } from '@/components/attendancePayroll/ui'
import {
  clockLabel, noticeTally, NOTICE_WHAT_LABEL,
  type NoticeWhat, type OverviewData, type OverviewPerson, type ScoreBand, type StripDay,
} from '@/lib/attendance/attendanceScore'
import { noticeLabel } from '@/lib/attendance/requestWords'
import { istMinutesOfDay } from '@/lib/istDate'
import { todayLine } from '@/lib/attendance/overviewToday'
import type { MachineDayEntry, MachineDayView } from '@/lib/minop/machineDayView'
import styles from './month.module.css'

type CellTone = 'ok' | 'late' | 'miss' | 'half' | 'absent' | 'leave' | 'off' | 'holiday' | 'in' | 'wait' | 'blank'
export type DayCell = { code: string; label: string; tone: CellTone }

const SUNDAY = 0
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()

/** What one day of one person shows. `entry` is set only for today, from the machine. */
export function dayCell(day: StripDay, entry?: MachineDayEntry): DayCell {
  if (entry) {
    const late = entry.lateMinutes !== null ? `, late ${entry.lateMinutes} min` : ''
    switch (entry.status) {
      case 'in_office':       return { code: 'IN', label: `In office now${late}`, tone: 'in' }
      case 'left':            return entry.lateMinutes !== null
        ? { code: 'LT', label: `Came late and has left${late}`, tone: 'late' }
        : { code: 'P', label: 'Came and has left', tone: 'ok' }
      case 'no_punch_yet':    return { code: '?', label: 'No punch yet', tone: 'wait' }
      case 'cant_tell':       return { code: '?', label: 'Can’t tell yet', tone: 'wait' }
      case 'no_punch':        return { code: 'A', label: 'No punch today', tone: 'absent' }
      case 'on_leave':        return { code: 'LV', label: 'On leave', tone: 'leave' }
      case 'day_off':         return { code: '', label: 'Day off', tone: 'off' }
      case 'morning_missing': return { code: 'MP', label: 'Morning punch missing', tone: 'miss' }
      case 'evening_missing': return { code: 'MP', label: 'Evening punch missing', tone: 'miss' }
      case 'no_machine_id':   return { code: '—', label: 'No Machine ID', tone: 'blank' }
    }
  }
  switch (day.kind) {
    case 'ok':           return { code: 'P', label: 'On time', tone: 'ok' }
    case 'late':         return { code: 'LT', label: 'Late', tone: 'late' }
    case 'early':        return { code: 'LE', label: 'Left early', tone: 'late' }
    case 'miss':         return { code: 'MP', label: 'One punch missing', tone: 'miss' }
    case 'half':         return { code: 'HD', label: 'Half day', tone: 'half' }
    case 'absent':       return { code: 'A', label: 'Absent', tone: 'absent' }
    case 'leave':        return { code: 'LV', label: 'Approved leave', tone: 'leave' }
    case 'off':          return weekday(day.date) === SUNDAY
      ? { code: '', label: 'Sunday', tone: 'off' }
      : { code: 'H', label: 'Holiday', tone: 'holiday' }
    case 'not_employed': return { code: '', label: 'Not employed', tone: 'blank' }
    case 'pending':      return { code: '', label: 'Not counted yet', tone: 'blank' }
    case 'unknown':      return { code: '—', label: 'No Machine ID', tone: 'blank' }
  }
}

const TONE_CLASS: Record<CellTone, string> = {
  ok: styles.kOk, late: styles.kLate, miss: styles.kMiss, half: styles.kHalf, absent: styles.kAbsent,
  leave: styles.kLeave, off: styles.kOff, holiday: styles.kHoliday, in: styles.kIn, wait: styles.kWait, blank: styles.kBlank,
}

const BAND_CLASS: Record<ScoreBand, string> = { great: styles.sGood, okay: styles.sOkay, attention: styles.sBad }

const LEGEND: ReadonlyArray<{ code: string; tone: CellTone; label: string }> = [
  { code: 'P',  tone: 'ok',      label: 'On time' },
  { code: 'LT', tone: 'late',    label: 'Late' },
  { code: 'LE', tone: 'late',    label: 'Left early' },
  { code: 'MP', tone: 'miss',    label: 'One punch missing' },
  { code: 'HD', tone: 'half',    label: 'Half day' },
  { code: 'A',  tone: 'absent',  label: 'Absent' },
  { code: 'LV', tone: 'leave',   label: 'Approved leave' },
  { code: 'H',  tone: 'holiday', label: 'Holiday' },
  { code: 'IN', tone: 'in',      label: 'In office now' },
  { code: '?',  tone: 'wait',    label: 'No punch yet today' },
]

const TIMES_CODES = new Set(['A', 'LV', 'H', '?'])

const longDate =(date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', {
  weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC',
})
const clock = (iso: string | null | undefined) => iso
  ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })
  : '—'
const duration = (hours: number | null | undefined) => {
  if (hours == null || hours <= 0) return '—'
  const minutes = Math.round(hours * 60)
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}

const reviewPath = (p: OverviewPerson, data: OverviewData) =>
  `/attendance/monthly-review/${p.id}?year=${data.year}&month=${data.month}`

/** Times: in over out (owner, 17 Dec 2026, the default). Codes: one letter code a day. Notice: informed or not, counted. */
export type MonthView = 'codes' | 'times' | 'notice'

const NOTICES = Object.keys(NOTICE_WHAT_LABEL) as NoticeWhat[]

/** Each person's month as counts of informed and uninformed (owner, 30 Dec 2026). A marking: it changes nothing. */
function NoticeTable({ people, data }: { people: readonly OverviewPerson[]; data: OverviewData }) {
  return (
    <div className={styles.scroll}>
      <table className={styles.noticeGrid}>
        <thead>
          <tr>
            <th scope="col">Employee</th>
            {NOTICES.map(what => <th key={what} scope="col">{NOTICE_WHAT_LABEL[what]}</th>)}
          </tr>
        </thead>
        <tbody>
          {people.map(p => {
            const tally = noticeTally(p.strip)
            return (
              <tr key={p.id}>
                <th scope="row"><Link href={reviewPath(p, data)} className={styles.name}>{p.name}</Link></th>
                {NOTICES.map(what => {
                  const { informed, uninformed } = tally[what]
                  return (
                    <td key={what}>
                      {informed > 0 && <span className={`${styles.notice} ${styles.informed}`}>{informed} informed</span>}
                      {uninformed > 0 && <span className={`${styles.notice} ${styles.uninformed}`}>{uninformed} uninformed</span>}
                      {informed + uninformed === 0 && <span className={styles.zero}>–</span>}
                    </td>
                  )
                })}
              </tr>
            )
          })}
          {people.length === 0 && <tr><td colSpan={NOTICES.length + 1} className={styles.none}>Nobody matches.</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

/** In over out, 24-hour IST. `—` is a missing punch, `now` still in the office. Warn = the side that needs a look. */
export type TimeCell = { inAt: string; outAt: string; hours: string | null; inWarn: boolean; outWarn: boolean; now: boolean }

const hhmm = (iso: string) => clockLabel(istMinutesOfDay(iso)).padStart(5, '0')

/** The Times view of one day. Null on a day with no punch, which keeps its code. */
export function timeCell(day: StripDay, entry?: MachineDayEntry): TimeCell | null {
  const checkIn = entry ? entry.checkInAt : day.checkInAt
  const checkOut = entry ? entry.checkOutAt : day.checkOutAt
  if (!checkIn && !checkOut) return null
  const minutes = Math.round(((entry ? entry.hoursWorked : day.hours) ?? 0) * 60)
  const now = entry?.status === 'in_office'
  return {
    inAt: checkIn ? hhmm(checkIn) : '—',
    outAt: now ? 'now' : checkOut ? hhmm(checkOut) : '—',
    hours: minutes > 0 ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}` : null,
    inWarn: !checkIn || day.kind === 'late' || entry?.lateMinutes != null,
    outWarn: !now && (!checkOut || day.kind === 'early' || day.kind === 'half'),
    now,
  }
}

/** The words a screen reader hears for a day's times. */
const timeWords = (t: TimeCell) =>
  `in ${t.inAt === '—' ? 'missing' : t.inAt}, out ${t.now ? 'still in office' : t.outAt === '—' ? 'missing' : t.outAt}${t.hours ? `, ${t.hours}` : ''}`

/** What a day cell holds: the code, or in Times the in time over the out time. */
function DayInside({ cell, time }: { cell: DayCell; time: TimeCell | null }) {
  if (!time) return <>{cell.code}</>
  return (
    <>
      <span className={`${styles.tIn} ${time.inWarn ? styles.tWarn : ''}`}>{time.inAt}</span>
      <span className={`${styles.tOut} ${time.now ? styles.tNow : time.outWarn ? styles.tWarn : ''}`}>{time.outAt}</span>
    </>
  )
}

/** One past day drawn as in Times, read-only. Today puts the last working days beside each person. */
export function DayTimeChip({ day, name }: { day: StripDay; name: string }) {
  const cell = dayCell(day)
  const time = timeCell(day)
  const label = `${name}, ${longDate(day.date)}: ${cell.label}${time ? `, ${timeWords(time)}` : ''}`
  return (
    <span role="img" aria-label={label} title={label} className={`${time ? styles.tcell : `${styles.chip} ${TONE_CLASS[cell.tone]}`} ${styles.still}`}>
      <DayInside cell={cell} time={time} />
    </span>
  )
}

/** A person's days in a row, each in a fixed slot so they line up under WeekHead. */
export function WeekCells({ days, name }: { days: readonly StripDay[]; name: string }) {
  return (
    <span className={styles.weekRow}>
      {days.map(d => <span key={d.date} className={styles.weekSlot}><DayTimeChip day={d} name={name} /></span>)}
    </span>
  )
}

/** Hours worked across the days, as payroll read them. Null until any of them has loaded. */
export function weekHours(days: readonly StripDay[]): number | null {
  if (days.every(d => d.kind === 'pending')) return null
  return days.reduce((sum, d) => sum + (d.hours ?? 0), 0)
}

/** Day labels lined up over a row of WeekCells. */
export function WeekHead({ dates }: { dates: readonly string[] }) {
  return (
    <span className={styles.weekRow} aria-hidden="true">
      {dates.map(d => <span key={d} className={styles.weekDay}>{'SMTWTFS'[weekday(d)]} {Number(d.slice(8))}</span>)}
    </span>
  )
}

type Open = { person: OverviewPerson; day: StripDay; cell: DayCell; entry?: MachineDayEntry; x: number; y: number; from: HTMLElement }

function DayPopover({ open, data, onClose }: { open: Open; data: OverviewData; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const away = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node) && !open.from.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { onClose(); open.from.focus() } }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', key)
    window.addEventListener('resize', onClose)
    window.addEventListener('scroll', onClose, true)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', key)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('scroll', onClose, true)
    }
  }, [open, onClose])

  const { person, day, cell, entry } = open
  const checkIn = entry ? entry.checkInAt : day.checkInAt
  const checkOut = entry ? entry.checkOutAt : day.checkOutAt
  const hours = entry ? entry.hoursWorked : day.hours
  const punched = Boolean(checkIn || checkOut)
  return (
    <div ref={ref} className={styles.pop} style={{ left: open.x, top: open.y }} role="dialog" aria-label={`${person.name}, ${longDate(day.date)}`}>
      <div className={styles.popHead}>
        <div>
          <p className={styles.popName}>{person.name}</p>
          <p className={styles.popDate}>{longDate(day.date)}{entry ? ' · today' : ''}</p>
        </div>
        <button type="button" className={styles.popClose} onClick={onClose} aria-label="Close">
          <X size={16} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
      <span className={`${styles.chip} ${TONE_CLASS[cell.tone]} ${styles.popChip}`} aria-hidden="true">{cell.code}</span>
      <span className={styles.popLabel}>{cell.label}</span>
      {day.notices?.map((n, i) => (
        <p key={i} className={styles.popNotice}>
          {NOTICE_WHAT_LABEL[n.what]}
          <span className={`${styles.notice} ${n.informed ? styles.informed : styles.uninformed}`}>{noticeLabel(n.informed)}</span>
        </p>
      ))}
      {punched && (
        <dl className={styles.popFacts}>
          <dt>In</dt><dd>{clock(checkIn)}</dd>
          <dt>Out</dt><dd>{clock(checkOut)}</dd>
          <dt>Worked</dt><dd>{duration(hours)}</dd>
        </dl>
      )}
      <Link href={reviewPath(person, data)} className={styles.popLink}>Open in Monthly Review</Link>
    </div>
  )
}

function Tile({ label, value, sub }: { label: string; value: React.ReactNode; sub: string }) {
  return (
    <section className={`${ui.surface} ${styles.tile}`} aria-label={label}>
      <p className={styles.tileLabel}>{label}</p>
      <span className={styles.tileValue}>{value}</span>
      <p className={styles.tileSub}>{sub}</p>
    </section>
  )
}

type Filter = 'all' | 'attention'

export function MonthRegister({ data, today, view = 'times', onViewChange }: {
  data: OverviewData
  today: MachineDayView | null
  /** The page keeps it in the address (?view=codes), so a refresh or a link keeps it. */
  view?: MonthView
  onViewChange?: (view: MonthView) => void
}) {
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<Open | null>(null)
  const [saving, setSaving] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)

  // The register reads by name, like a muster roll; the Overview ranks.
  const everyone = useMemo(() => [...data.people].sort((a, b) => a.name.localeCompare(b.name)), [data.people])
  const dates = everyone[0]?.strip.map(d => d.date) ?? []
  // Today's column fills from the machine only while it is in this month.
  const todayDate = today && dates.includes(today.today) ? today.today : null
  const entries = useMemo(
    () => new Map((todayDate ? today!.entries : []).map(e => [e.userId, e])),
    [today, todayDate],
  )

  const attention = everyone.filter(p => p.band === 'attention').length
  const needle = query.trim().toLowerCase()
  const shown = everyone.filter(p =>
    (filter === 'all' || p.band === 'attention') && (!needle || p.name.toLowerCase().includes(needle)))

  const sum = (pick: (p: OverviewPerson) => number) => everyone.reduce((total, p) => total + pick(p), 0)
  const expected = todayDate
    ? today!.entries.filter(e => e.status !== 'day_off' && e.status !== 'on_leave' && e.status !== 'no_machine_id')
    : []
  const punched = expected.filter(e => e.checkInAt || e.checkOutAt).length
  const line = todayDate ? todayLine(today!) : null
  const monthName = `${MONTH_NAMES[data.month - 1]} ${data.year}`

  const entryFor = (p: OverviewPerson, day: StripDay) => (day.date === todayDate ? entries.get(p.id) : undefined)
  const cellFor = (p: OverviewPerson, day: StripDay) => dayCell(day, entryFor(p, day))
  const times = view === 'times'

  // Times is wider than the screen, so it opens with today and the days before it in sight.
  useEffect(() => {
    const box = scrollRef.current
    const th = box?.querySelector<HTMLElement>('[data-today]')
    if (!box || !th) return
    box.scrollLeft = times ? Math.max(0, th.offsetLeft + th.offsetWidth - box.clientWidth + 3 * 46) : 0
  }, [times, todayDate])

  const download = async () => {
    setSaving(true)
    try {
      const XLSX = await import('xlsx')
      const head = ['Employee', 'Machine ID', ...dates.map(d => Number(d.slice(8))),
        'On time', 'Late', 'Left early', 'Missing punch', 'Half day', 'Absent', 'Leave', 'Score',
        ...NOTICES.flatMap(what => [`${NOTICE_WHAT_LABEL[what]}, informed`, `${NOTICE_WHAT_LABEL[what]}, uninformed`])]
      const rows = shown.map(p => {
        const t = p.tally
        return [p.name, p.machineId ?? '', ...p.strip.map(d => {
          const time = times ? timeCell(d, entryFor(p, d)) : null
          return time ? `${time.inAt}-${time.outAt}${time.hours ? ` ${time.hours}` : ''}` : cellFor(p, d).code
        }),
          t.ok, t.late, t.early, t.miss, t.half, t.absent, t.leave, p.score ?? '',
          ...NOTICES.flatMap(what => { const n = noticeTally(p.strip)[what]; return [n.informed, n.uninformed] })]
      })
      const book = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([head, ...rows]), monthName)
      XLSX.writeFile(book, `Attendance ${monthName}.xlsx`)
    } finally {
      setSaving(false)
    }
  }

  const openDay = (e: React.MouseEvent<HTMLButtonElement>, person: OverviewPerson, day: StripDay, cell: DayCell) => {
    const from = e.currentTarget
    if (open?.from === from) { setOpen(null); return }
    const r = from.getBoundingClientRect()
    setOpen({
      person, day, cell, entry: day.date === todayDate ? entries.get(person.id) : undefined,
      x: Math.max(8, Math.min(r.left - 12, window.innerWidth - 288)), y: r.bottom + 8, from,
    })
  }

  return (
    <>
      {line && (
        <section className={`${ui.surface} ${styles.band} ${line.stopped ? styles.bandBad : ''}`} aria-label="Right now">
          <span className={`${styles.dot} ${line.stopped ? styles.dotBad : ''}`} aria-hidden="true" />
          <p><strong>{line.lead}</strong> {line.detail}</p>
          <Link href="/attendance/today" className={styles.bandLink}>Open Today</Link>
        </section>
      )}

      <div className={styles.tiles}>
        <Tile label="Attendance score" value={data.company.score ?? '—'} sub="Company, this month so far" />
        {todayDate && (
          <Tile label="Here today" value={<>{punched}<small> of {expected.length}</small></>}
            sub={`${expected.length - punched} not punched yet`} />
        )}
        <Tile label="Late or left early" value={sum(p => p.tally.late + p.tally.early)} sub="days this month" />
        <Tile label="Missing punch" value={sum(p => p.tally.miss)} sub="fixed in Monthly Review" />
        <Tile label="Absent days" value={sum(p => p.tally.absent)} sub={`${sum(p => p.tally.half)} half days`} />
        <Tile label="On leave" value={sum(p => p.tally.leave)} sub="approved leave days" />
      </div>

      <section className={ui.surface} aria-label={`Everyone's attendance, ${monthName}`}>
        <div className={styles.tools}>
          {onViewChange && (
            <StatusFilter
              label="Each day shows"
              value={view}
              options={[{ key: 'times', label: 'In and out' }, { key: 'codes', label: 'Codes' }, { key: 'notice', label: 'Informed or not' }]}
              onChange={onViewChange}
            />
          )}
          <StatusFilter
            label="Show"
            value={filter}
            options={[{ key: 'all', label: 'All', count: everyone.length }, { key: 'attention', label: 'Needs attention', count: attention }]}
            onChange={setFilter}
          />
          <label className={styles.search}>
            <Search size={16} strokeWidth={1.8} aria-hidden="true" />
            <span className={ui.srOnly}>Find a person</span>
            <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find a person" />
          </label>
          <button type="button" className={`boe-btn boe-btn-ghost ${styles.download}`} onClick={download} disabled={saving || shown.length === 0}>
            <Download size={16} strokeWidth={1.8} aria-hidden="true" />
            {saving ? 'Preparing…' : 'Download Excel'}
          </button>
        </div>

        {view === 'notice' ? <NoticeTable people={shown} data={data} /> : (
        <div ref={scrollRef} className={styles.scroll}>
          <table className={`${styles.grid} ${times ? styles.timesMode : ''}`}>
            <thead>
              <tr>
                <th scope="col" className={styles.emp}>Employee</th>
                {dates.map(date => {
                  const sun = weekday(date) === SUNDAY
                  return (
                    <th key={date} scope="col" className={`${styles.day} ${sun ? styles.sun : ''}`} data-today={date === todayDate || undefined}
                      title={sun && times ? `Sunday ${Number(date.slice(8))}` : undefined}>
                      {/* In and out keeps Sundays a thin empty column. */}
                      {!(sun && times) && (
                        <span className={`${styles.dh} ${date === todayDate ? styles.dhToday : ''}`}>
                          <b>{Number(date.slice(8))}</b>
                          {'SMTWTFS'[weekday(date)]}
                        </span>
                      )}
                    </th>
                  )
                })}
                <th scope="col" className={`${styles.tot} ${styles.totFirst}`}>On<br />time</th>
                <th scope="col" className={styles.tot}>Late or<br />early</th>
                <th scope="col" className={styles.tot}>Miss<br />punch</th>
                <th scope="col" className={styles.tot}>Half<br />day</th>
                <th scope="col" className={styles.tot}>Absent</th>
                <th scope="col" className={styles.tot}>Leave</th>
                <th scope="col" className={styles.tot}>Score</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(p => {
                const t = p.tally
                return (
                  <tr key={p.id}>
                    <th scope="row" className={styles.emp}>
                      <Link href={reviewPath(p, data)} className={styles.name}>{p.name}</Link>
                      <span className={styles.mid}>{p.machineId ? `Machine ID ${p.machineId}` : 'No Machine ID'}</span>
                    </th>
                    {p.strip.map(day => {
                      const cell = cellFor(p, day)
                      const time = times ? timeCell(day, entryFor(p, day)) : null
                      const sun = weekday(day.date) === SUNDAY
                      const cls = `${styles.day} ${sun ? styles.sun : ''} ${day.date === todayDate ? styles.todayCol : ''}`
                      // A day with nothing to say is not a button: nothing would open.
                      if (cell.tone === 'off' || (cell.tone === 'blank' && cell.code === '')) {
                        return <td key={day.date} className={cls}><span className={`${styles.chip} ${TONE_CLASS[cell.tone]}`} title={cell.label} /></td>
                      }
                      return (
                        <td key={day.date} className={cls}>
                          <button
                            type="button"
                            className={`${time ? styles.tcell : `${styles.chip} ${TONE_CLASS[cell.tone]}`} ${open?.person.id === p.id && open.day.date === day.date ? styles.sel : ''}`}
                            aria-label={`${p.name}, ${longDate(day.date)}: ${cell.label}${time ? `, ${timeWords(time)}` : ''}`}
                            aria-haspopup="dialog"
                            onClick={e => openDay(e, p, day, cell)}
                          >
                            <DayInside cell={cell} time={time} />
                          </button>
                        </td>
                      )
                    })}
                    <td className={`${styles.tot} ${styles.totFirst}`}>{t.ok}</td>
                    <td className={styles.tot}>{t.late + t.early || <span className={styles.zero}>0</span>}</td>
                    <td className={styles.tot}>{t.miss || <span className={styles.zero}>0</span>}</td>
                    <td className={styles.tot}>{t.half || <span className={styles.zero}>0</span>}</td>
                    <td className={styles.tot}>{t.absent || <span className={styles.zero}>0</span>}</td>
                    <td className={styles.tot}>{t.leave || <span className={styles.zero}>0</span>}</td>
                    <td className={styles.tot}>
                      {p.score !== null && p.band
                        ? <span className={`${styles.score} ${BAND_CLASS[p.band]}`}>{p.score}</span>
                        : <span className={styles.zero} title={p.notRanked ?? undefined}>—</span>}
                    </td>
                  </tr>
                )
              })}
              {shown.length === 0 && (
                <tr><td colSpan={dates.length + 8} className={styles.none}>Nobody matches.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        )}

        {view === 'notice' && (
          <div className={styles.legend}>
            <span className={styles.legendNote}>
              Informed means told before the shift started. It changes no salary and no score. A break is counted only when it was requested.
            </span>
          </div>
        )}
        {view !== 'notice' && (
        <div className={styles.legend}>
          {times && (
            <>
              <span className={styles.legendItem}><b>10:13</b>over<b>18:20</b>in and out, 24-hour</span>
              <span className={styles.legendItem}><b className={styles.tWarn}>10:36</b>late in, left early or half day</span>
              <span className={styles.legendItem}><b className={styles.tWarn}>—</b>punch missing</span>
              <span className={styles.legendItem}><b className={styles.tNow}>now</b>still in office</span>
            </>
          )}
          {/* In and out draws a code only on a day with no punch, so it lists only those codes. */}
          {LEGEND.filter(l => !times || TIMES_CODES.has(l.code)).map(l => (
            <span key={l.code + l.label} className={styles.legendItem}>
              <span className={`${styles.chip} ${styles.legendChip} ${TONE_CLASS[l.tone]}`} aria-hidden="true">{l.code}</span>{l.label}
            </span>
          ))}
          <span className={styles.legendNote}>
            Click a day for its punches and hours. Click a name for the month in Monthly Review.
          </span>
        </div>
        )}
      </section>

      {open && <DayPopover open={open} data={data} onClose={() => setOpen(null)} />}
    </>
  )
}
