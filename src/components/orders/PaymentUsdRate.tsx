'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { formatInr } from '@/lib/pi/previewView'
import { parseUsdRate, toDollars } from '@/lib/pi/usdMoney'
import { colors } from '@/lib/tokens'

export const PAYMENT_RATE_FAILED = 'The rate could not be saved. Try again, or ask Finance.'

/** Saves the rupees per dollar of one payment (20271095000000). A sentence when it failed, else null. */
export async function savePaymentUsdRate(paymentId: string, rate: number | null): Promise<string | null> {
  const { error } = await createClient().rpc('set_payment_usd_rate', { p_payment_id: paymentId, p_rate: rate })
  return error ? PAYMENT_RATE_FAILED : null
}

/**
 * Under a payment on an EXPORT PI: the rupees that arrived and the rate that turned them into its dollars. Without a
 * rate of its own it counts at the PI's rate, and says so.
 */
export function PaymentUsdRate({ paymentId, rupees, rate, piRate, onSaved }: {
  paymentId: string
  rupees: number | null
  rate: number | null
  piRate: number
  /** Re-reads the payments after a change. Absent: the reader may not change the rate. */
  onSaved?: () => void | Promise<void>
}) {
  const [text, setText] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const typed = text === null ? null : parseUsdRate(text)
  const line = `${formatInr(rupees)} received at ${formatInr(rate ?? piRate)} per dollar${rate === null ? ' (the PI’s rate)' : ''}`

  const save = async () => {
    if (busy || typed === null) return
    setBusy(true)
    setError(null)
    const failed = await savePaymentUsdRate(paymentId, typed)
    if (failed) setError(failed)
    else {
      await onSaved?.()
      setText(null)
    }
    setBusy(false)
  }

  return (
    <div style={{ fontSize: '12px', color: colors.secondary, lineHeight: 1.5 }}>
      {line}
      {onSaved && text === null && (
        <button type="button" className="boe-btn boe-btn-text" style={{ fontSize: '12px', padding: '2px 6px' }}
          onClick={() => setText(rate === null ? '' : String(rate))}>
          {rate === null ? 'Set the bank’s rate' : 'Change rate'}
        </button>
      )}
      {text !== null && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', marginTop: '4px' }}>
          <input className="boe-input" inputMode="decimal" aria-label="Rupees per dollar" value={text} disabled={busy}
            style={{ width: '110px' }} onChange={e => setText(e.target.value)} />
          <button type="button" className="boe-btn boe-btn-primary" disabled={busy || typed === null} onClick={() => { void save() }}>
            {busy ? 'Saving…' : 'Save rate'}
          </button>
          <button type="button" className="boe-btn boe-btn-ghost" disabled={busy} onClick={() => { setText(null); setError(null) }}>Cancel</button>
          <span>
            {typed !== null && rupees !== null ? `= $${toDollars(rupees, typed).toLocaleString('en-US', { minimumFractionDigits: 2 })}`
              : text.trim() !== '' ? 'Type a number between 1 and 1,000.' : null}
          </span>
        </div>
      )}
      {error && <div role="alert" style={{ color: colors.red }}>{error}</div>}
    </div>
  )
}
