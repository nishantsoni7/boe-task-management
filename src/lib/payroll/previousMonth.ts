// "Last month" on the admin payslip page: one sentence that answers the usual
// complaint, "something is pending from last month and was not considered".
//
// Pure, and it computes no money: both figures arrive already settled, the
// previous month's closing balance and this month's Previous Balance.

import { formatRupees } from './money'
import { sameMoney } from './settlement'

export type PreviousMonthVerdict = {
  /** 'warn' when the two months do not agree, or last month's balance is unknown. */
  tone: 'ok' | 'warn'
  text: string
}

export function previousMonthVerdict({
  previousLabel, currentLabel, closingBalance, carriedForward,
}: {
  previousLabel: string
  currentLabel: string
  /** Last month's closing balance. Null: its payment was never recorded. */
  closingBalance: number | null
  /** This month's Previous Balance. Null: this month has no settlement to read. */
  carriedForward: number | null
}): PreviousMonthVerdict {
  const left =
    closingBalance == null       ? `${previousLabel}'s payment is not recorded, so its balance is not known.`
    : sameMoney(closingBalance, 0) ? `${previousLabel} was paid in full.`
    : closingBalance > 0           ? `${formatRupees(closingBalance)} of ${previousLabel}'s salary is still unpaid.`
    :                                `${previousLabel} was overpaid by ${formatRupees(-closingBalance)}.`

  if (carriedForward == null) return { tone: closingBalance == null ? 'warn' : 'ok', text: left }

  const carried = sameMoney(carriedForward, 0)
    ? `Nothing is carried into ${currentLabel}.`
    : `${currentLabel} carries ${carriedForward > 0 ? '+' : '−'}${formatRupees(Math.abs(carriedForward))} as Previous Balance.`

  // An unknown balance carries nothing, so it is compared as zero: what matters
  // is whether this month holds a figure last month does not explain.
  const agrees = closingBalance != null && sameMoney(closingBalance, carriedForward)
  return { tone: agrees ? 'ok' : 'warn', text: `${left} ${carried}` }
}
