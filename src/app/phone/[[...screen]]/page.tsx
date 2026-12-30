import { Suspense } from 'react'
import { PhoneApp } from '@/components/phone/PhoneApp'

// The phone version: Home, Attendance, Tasks, Money, Orders and one attendance request. All of it is one small page,
// built once, so moving between screens loads no page, only that screen's data (/api/phone/[screen]).
export const dynamicParams = false

export function generateStaticParams() {
  return [[], ['attendance'], ['tasks'], ['money'], ['orders'], ['request']].map(screen => ({ screen }))
}

export default function PhonePage() {
  // useSearchParams needs a boundary on a page built in advance.
  return <Suspense><PhoneApp /></Suspense>
}
