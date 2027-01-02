'use client'

// BOE One on a phone (owner, 2026-12-30): five buttons and only what is needed at a glance. The desktop pages are
// untouched; whatever is not here opens in the full version.

import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { usePathname, useSearchParams } from 'next/navigation'
import { ChevronLeft, ChevronRight, Clock, House, IndianRupee, Package, Settings, SquareCheckBig, type LucideIcon } from 'lucide-react'
import { PunchStrip } from '@/app/modules/PunchStrip'
import { DayStrip } from '@/app/modules/DayStrip'
import { AppLink } from '@/components/ui/AppLink'
import { dayWord, weekdayDate } from '@/lib/attendance/requestWords'
import { openFullVersion } from '@/lib/phone/fullVersion'
import type {
  PhoneAttendanceScreen, PhoneHome, PhoneMe, PhoneMoney, PhoneOrders, PhoneRequest as PhoneRequestData, PhoneTasks,
} from '@/lib/phone/types'
import { istAddDays, istMinutesOfDay, istToday } from '@/lib/istDate'
import { Figures, GroupList, PhoneLink, Rows, Screen, Section, Top } from './parts'
import { PhoneRequest } from './PhoneRequest'
import { usePhoneMe, usePhoneScreen } from './usePhoneScreen'
import styles from './phone.module.css'

const AttendanceRequestFlow = dynamic(() => import('@/components/attendanceRequests/AttendanceRequestFlow').then(m => m.AttendanceRequestFlow), { ssr: false })

const TABS: { key: keyof PhoneMe['tabs'] | 'home'; label: string; href: string; Icon: LucideIcon }[] = [
  { key: 'home', label: 'Home', href: '/phone', Icon: House },
  { key: 'attendance', label: 'Attendance', href: '/phone/attendance', Icon: Clock },
  { key: 'tasks', label: 'Tasks', href: '/phone/tasks', Icon: SquareCheckBig },
  { key: 'money', label: 'Money', href: '/phone/money', Icon: IndianRupee },
  { key: 'orders', label: 'Orders', href: '/phone/orders', Icon: Package },
]

export function PhoneApp() {
  const screen = usePathname().split('/')[2] ?? 'home'
  const params = useSearchParams()
  const toOperations = (usePhoneMe()?.operations ?? false) && params.has('start')
  useEffect(() => { if (toOperations) window.location.replace('/tasks/work') }, [toOperations])
  return (
    <div className={`${styles.app} boe-phone`}>
      <main className={styles.main}>
        {screen === 'attendance' ? <AttendanceScreen />
          : screen === 'tasks' ? <TasksScreen />
          : screen === 'money' ? <MoneyScreen />
          : screen === 'orders' ? <OrdersScreen />
          : screen === 'request' ? <RequestScreen id={params.get('request') ?? ''} rejecting={params.get('decide') === 'reject'} />
          : <HomeScreen />}
      </main>
      <BottomBar current={screen === 'request' ? 'attendance' : screen} />
    </div>
  )
}

function BottomBar({ current }: { current: string }) {
  const me = usePhoneMe()
  const tabs = TABS.filter(t => t.key === 'home' || t.key === current || me?.tabs[t.key])
  return (
    <nav aria-label="Main" className={styles.bar}>
      {tabs.map(({ key, label, href, Icon }) => (
        <PhoneLink key={key} href={href} current={key === current}><Icon size={22} strokeWidth={1.8} aria-hidden="true" />{label}</PhoneLink>
      ))}
    </nav>
  )
}

/** The person's own request form, the same one the desktop opens. Its code loads when it is asked for. */
function AskButton({ onSent }: { onSent?: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={`${styles.button} ${styles.primary} ${styles.wide}`} onClick={() => setOpen(true)}>Ask for leave, late or early</button>
      {open && <AttendanceRequestFlow onClose={() => setOpen(false)} onSent={onSent} />}
    </>
  )
}

function greeting() {
  const hour = istMinutesOfDay(Date.now()) / 60
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
}

function HomeScreen() {
  const query = usePhoneScreen<PhoneHome>('home')
  return (
    <Screen query={query}>
      {({ me, attendance, waiting, tasks, failed }) => (
        <>
          <Top title={[greeting(), me.firstName].filter(Boolean).join(', ')} sub={weekdayDate(istToday())}>
            <AppLink href="/account" className={styles.iconLink} aria-label="Account settings and phone alerts"><Settings size={22} strokeWidth={1.8} aria-hidden="true" /></AppLink>
          </Top>
          <PunchStrip userId={me.id} enabled />
          <DayStrip userId={me.id} enabled />
          {failed.length > 0 && (
            <div role="alert" className={`${styles.card} ${styles.problem}`}>
              <p>Could not load: {failed.join(', ')}.</p>
              <button type="button" className={styles.button} onClick={() => void query.refetch()}>Try again</button>
            </div>
          )}
          {attendance && (
            <Section title="Attendance today" link={{ href: '/phone/attendance', label: 'See everyone' }}>
              {attendance.note && <p className={styles.note}>{attendance.note}</p>}
              <Figures groups={attendance.groups} href="/phone/attendance" />
            </Section>
          )}
          {(waiting.length > 0 || me.isAdmin) && (
            <Section title="Waiting for you"><Rows rows={waiting} empty={failed.length ? undefined : 'Nothing is waiting for you.'} /></Section>
          )}
          {me.tabs.tasks && !failed.includes('Tasks') && (
            <Section title="My tasks" link={{ href: '/phone/tasks', label: 'All tasks' }}><Rows rows={tasks} empty="Nothing is overdue or due today." /></Section>
          )}
          {!me.isAdmin && me.tabs.attendance && <AskButton />}
          <p className={styles.note}>
            Everything else is in the full version.<br />
            <button type="button" className={styles.textLink} onClick={() => openFullVersion()}>Open the full version</button>
          </p>
        </>
      )}
    </Screen>
  )
}

function AttendanceScreen() {
  const [day, setDay] = useState<string | null>(null)
  const query = usePhoneScreen<PhoneAttendanceScreen>('attendance', day ? `?date=${day}` : '')
  return (
    <>
      <Top title="Attendance" />
      <Screen query={query}>
        {({ attendance: a }) => a.kind === 'own' ? (
          <>
            <AskButton onSent={() => void query.refetch()} />
            <Section title="My requests" link={{ href: '/my-attendance', label: 'My full record' }}><Rows rows={a.requests} empty="You have not sent any request." /></Section>
          </>
        ) : (
          <>
            <div className={styles.days}>
              <button type="button" aria-label="Day before" disabled={a.date <= a.earliest} onClick={() => setDay(istAddDays(a.date, -1))}><ChevronLeft aria-hidden="true" /></button>
              <b>{dayWord(a.date, a.today)}{a.date >= istAddDays(a.today, -1) && <small>{weekdayDate(a.date)}</small>}</b>
              <button type="button" aria-label="Day after" disabled={a.date >= a.today} onClick={() => setDay(istAddDays(a.date, 1) >= a.today ? null : istAddDays(a.date, 1))}><ChevronRight aria-hidden="true" /></button>
            </div>
            {a.note && <p className={styles.note}>{a.note}</p>}
            <GroupList groups={a.groups} />
            <Section title="Requests waiting"><Rows rows={a.requests} empty="No request is waiting." /></Section>
          </>
        )}
      </Screen>
    </>
  )
}

function RequestScreen({ id, rejecting }: { id: string; rejecting: boolean }) {
  const query = usePhoneScreen<PhoneRequestData>('request', `?request=${encodeURIComponent(id)}`)
  return (
    <>
      <PhoneLink href="/phone/attendance" className={styles.back}><ChevronLeft size={20} aria-hidden="true" />Attendance</PhoneLink>
      <Screen query={query}>{data => <PhoneRequest key={data.request.id} data={data} rejecting={rejecting} />}</Screen>
    </>
  )
}

function TasksScreen() {
  const query = usePhoneScreen<PhoneTasks>('tasks')
  return (
    <>
      <Top title="Tasks"><AppLink href="/tasks/create" className={`${styles.button} ${styles.primary}`}>+ New</AppLink></Top>
      <Screen query={query}>{({ groups }) => <GroupList groups={groups} />}</Screen>
    </>
  )
}

function MoneyScreen() {
  const query = usePhoneScreen<PhoneMoney>('money')
  return (
    <>
      <Top title="Money">{query.data?.canAddExpense && <AppLink href="/finance/expenses/new" className={`${styles.button} ${styles.primary}`}>+ Expense</AppLink>}</Top>
      <Screen query={query}>
        {({ expenses, payments }) => (
          <>
            {expenses && (
              <div className={`${styles.card} ${styles.pad}`}>
                <small className={styles.quiet}>Expenses this month</small>
                <p className={styles.total}>{expenses.month}</p>
                <small className={styles.quiet}>{[`Today ${expenses.today}`, `Company ${expenses.company}`, `Personal ${expenses.personal}`].map(t => t.replace(' ', '\u00a0')).join(' · ')}</small>
              </div>
            )}
            {payments && (
              <Section title={payments.title} link={{ href: '/finance', label: 'See all' }}>
                <Rows rows={payments.rows} empty="No payment is waiting." />
                {payments.count > payments.rows.length && <p className={styles.note}>The oldest {payments.rows.length} of {payments.count} are shown here.</p>}
              </Section>
            )}
            {expenses && <Section title="Latest expenses" link={{ href: '/finance/expenses', label: 'See all' }}><Rows rows={expenses.rows} empty="No expense this month." /></Section>}
          </>
        )}
      </Screen>
    </>
  )
}

function OrdersScreen() {
  const query = usePhoneScreen<PhoneOrders>('orders')
  return (
    <>
      <Top title="Orders"><AppLink href="/orders/all" className={styles.textLink}>All orders</AppLink></Top>
      <Screen query={query}>{({ groups }) => <GroupList groups={groups} />}</Screen>
    </>
  )
}
