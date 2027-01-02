// The employee's own salary advance on My Payroll: what is left, and the next EMI.
// Draws nothing for somebody without one.

import { formatRupees } from '@/lib/payroll/money'
import { periodLabel } from '@/lib/payroll/months'
import type { MyAdvance } from '@/lib/payroll/advances'
import styles from './myPayroll.module.css'

export function AdvanceCard({ advance }: { advance: MyAdvance | 'unavailable' | null }) {
  if (!advance) return null
  if (advance === 'unavailable') {
    return <div className={styles.advance} role="status">Your salary advance balance could not be loaded right now.</div>
  }
  const { amount, balance, emis_left, next } = advance
  return (
    <section className={styles.advance} aria-label="Salary advance">
      <h2 className={styles.advanceLabel}>Salary advance</h2>
      <p className={styles.advanceLeft}>{formatRupees(balance)} left</p>
      <p className={styles.advanceNote}>
        {formatRupees(amount - balance)} of {formatRupees(amount)} recovered.
        {next && ` Next EMI ${formatRupees(next.amount)} from the ${periodLabel(next.month, next.year)} salary, ${emis_left} ${emis_left === 1 ? 'EMI' : 'EMIs'} left.`}
      </p>
    </section>
  )
}
