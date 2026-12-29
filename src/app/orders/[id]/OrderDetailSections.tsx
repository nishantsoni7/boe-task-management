'use client'

// THE ORDER'S DETAILS UNDER THE PRODUCTS, ALL OPEN (owner-approved mock-up, 29 Dec 2026):
//
//   Payment  |  Approvals and pending      both change often, side by side, the same height
//   Price  |  Dates and terms  |  Client   looked up rather than worked on
//   Activity
//
// PRESENTATION ONLY. The bodies are the page's own cards, handed in and mounted from the first draw, so the cards
// that read on mount still read once.
//
// SCROLLING. The Advance on the facts line asks for Payment, and a link to #order-pendencies asks for Approvals.

import { useEffect, useState, type ReactNode } from 'react'
import styles from './orderPage.module.css'

export type SectionKey = 'pay' | 'approvals'

/** Which hash scrolls to which section. Only the one other screens already link to. */
const HASH_SECTION: Record<string, SectionKey> = { '#order-pendencies': 'approvals' }

export type SectionRequest = { key: SectionKey; nonce: number }

export function OrderDetailSections({ payment, approvals, between, reference, activity, request = null }: {
  /** The payment figures, the link beside the heading, and the controls on its right. */
  payment: { link: ReactNode; actions: ReactNode; body: ReactNode }
  approvals: ReactNode
  /** Drawn only on some Orders (packaging), between what is worked on and what is looked up. */
  between?: ReactNode
  reference: ReactNode
  activity: ReactNode
  /** Scrolls to a section. A new nonce asks again. */
  request?: SectionRequest | null
}) {
  // Read once, when this component first appears: the page draws a skeleton first, and nothing on it scrolls to a
  // hash by itself. Never during server rendering.
  const [fromHash] = useState<SectionKey | null>(() =>
    typeof window === 'undefined' ? null : HASH_SECTION[window.location.hash] ?? null)
  const [target, setTarget] = useState<SectionRequest | null>(fromHash ? { key: fromHash, nonce: 0 } : null)
  const [handled, setHandled] = useState<number | null>(null)

  // Done while rendering (React's way of adjusting state to a changed prop), not in an effect.
  if (request && request.nonce !== handled) {
    setHandled(request.nonce)
    setTarget(request)
  }

  useEffect(() => {
    if (!target) return
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    document.getElementById(`order-sec-${target.key}`)?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' })
  }, [target])

  return (
    <div className={styles.details}>
      <div className={styles.two}>
        <section className={`${styles.card} ${styles.pad}`} id="order-sec-pay" aria-label="Payment">
          <div className={styles.head}>
            <h2 className={styles.title}>Payment</h2>
            {payment.link}
            <div className={styles.right}>{payment.actions}</div>
          </div>
          {payment.body}
        </section>
        {approvals}
      </div>
      {between}
      {reference}
      {activity}
    </div>
  )
}
