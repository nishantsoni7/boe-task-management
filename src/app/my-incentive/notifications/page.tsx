'use client'

import { IncentivesLayout } from '@/components/layout/IncentivesLayout'
import { NotificationsView } from '@/components/notifications/NotificationsView'

// Incentives notifications: the same shared list as every other module's feed, narrowed to the `incentive_*` types. The
// rows are written by the database in the transaction of the change (20270903000100): a help request to the senior, and
// the senior's answer, a return and an approval to the salesperson. No title or body carries a rupee figure. Every
// endpoint pins rows to the caller, so a person sees only what was addressed to them.
export default function IncentiveNotificationsPage() {
  return <NotificationsView category="incentive" Layout={IncentivesLayout} />
}
