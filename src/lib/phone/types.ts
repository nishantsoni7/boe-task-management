// What the phone screens (/phone/...) are sent. One request fills one screen, already worded, so the phone
// downloads and works out as little as possible. Built in phoneServer.ts; drawn by src/components/phone.

import type { QueueRow, Shift } from '@/components/attendanceRequests/RequestReviewDrawer'

export const PHONE_SCREENS = ['home', 'attendance', 'tasks', 'money', 'orders', 'request'] as const
export type PhoneScreen = (typeof PHONE_SCREENS)[number]

export type PhoneTone = 'good' | 'warn' | 'bad' | 'plain'

export type PhoneRow = {
  id: string
  title: string
  sub?: string
  /** A short coloured word on the right. */
  tag?: string
  tone?: PhoneTone
  /** An amount on the right, already formatted. */
  amount?: string
  href?: string
}

/** A figure at the top of a screen; choosing it shows its rows. */
export type PhoneGroup = {
  key: string
  label: string
  count: number
  tone: PhoneTone
  rows: PhoneRow[]
  /** Said when there are no rows. */
  empty: string
}

export type PhoneMe = {
  id: string
  firstName: string
  isAdmin: boolean
  /** Works on the Operations screen: opening the app goes there. */
  operations: boolean
  /** Which buttons the bottom bar offers. The records themselves are decided by the database. */
  tabs: { attendance: boolean; tasks: boolean; money: boolean; orders: boolean }
}

export type PhoneAttendance =
  | {
      kind: 'team'
      date: string
      today: string
      earliest: string
      /** Said above the list when nobody can fairly be called absent. */
      note: string | null
      groups: PhoneGroup[]
      requests: PhoneRow[]
    }
  | { kind: 'own'; requests: PhoneRow[] }

export type PhoneHome = {
  me: PhoneMe
  attendance: Extract<PhoneAttendance, { kind: 'team' }> | null
  waiting: PhoneRow[]
  tasks: PhoneRow[]
  /** Parts that could not be read, named, so an empty list is never mistaken for "nothing waiting". */
  failed: string[]
}

export type PhoneTasks = { me: PhoneMe; groups: PhoneGroup[] }
export type PhoneOrders = { me: PhoneMe; groups: PhoneGroup[] }
export type PhoneMoney = {
  me: PhoneMe
  canAddExpense: boolean
  expenses: { month: string; today: string; company: string; personal: string; rows: PhoneRow[] } | null
  payments: { title: string; count: number; rows: PhoneRow[] } | null
}
export type PhoneAttendanceScreen = { me: PhoneMe; attendance: PhoneAttendance }
export type PhoneRequest = {
  me: PhoneMe
  request: QueueRow
  shift: Shift | null
  /** The signed-in admin raised it, so another admin decides. */
  own: boolean
  workPending: string | null
  month: { informed: number; uninformed: number }
}
