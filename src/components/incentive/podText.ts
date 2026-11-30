// The words for a junior whose month cannot be shown to their senior (one place, so the pod and member screens agree).
import type { OrderState } from '@/lib/incentive/monthView'
import type { UnavailableReason } from '@/lib/incentive/podView'

export const UNAVAILABLE_TEXT: Record<UnavailableReason, string> = {
  not_on_scheme: 'Not on the incentive scheme this month.',
  no_joining_date: 'Their joining date is not on file, so their target and band cannot be worked out. Ask the administrator to add it.',
  cannot_work_out: 'Their month cannot be worked out yet because of a gap in the rules. Please tell the administrator.',
}

// An order's state as a SENIOR reads it about a junior: where it stands, never what it pays (a senior sees progress,
// not the junior's incentive), and never "your".
export const MEMBER_STATE: Record<OrderState, { label: string; hint: string }> = {
  details_needed: { label: 'Details needed', hint: 'Counts for their band and target' },
  returned: { label: 'Sent back to them', hint: 'Counts for their band and target' },
  not_final: { label: 'With the approver', hint: 'Waiting for the approver' },
  coming: { label: 'Approved', hint: 'Approved, not shipped yet' },
  ready: { label: 'Approved and shipped', hint: 'Shipped, details approved' },
  cancelled: { label: 'Cancelled', hint: 'Not counted' },
  no_incentive: { label: 'Counted', hint: 'Counts for their band and target' },
  needs_checking: { label: 'Being checked', hint: 'Left out until the order’s value or stage is sorted out' },
}
