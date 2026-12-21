'use client'

// On My Incentive, a card that opens the reader's own structure page (/my-offer) once the owner has shared one. It asks
// the same no-argument door as that page, so it only ever knows about the reader's own page; with nothing shared, or
// any error, it draws nothing. Under View As nothing is asked (it would be the viewer's page, not the previewed person's).

import { useQuery } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { useOwnerTools } from '@/hooks/useOwnerTools'
import { fetchMyOffer, ownerKeys } from './ownerClient'
import { MY_OFFER_PATH } from './ShareControl'
import s from './incentive.module.css'

export function OfferCard({ signedIn }: { signedIn: boolean }) {
  const { previewing } = useOwnerTools()
  const q = useQuery({ queryKey: ownerKeys.myOffer, queryFn: fetchMyOffer, enabled: signedIn && !previewing, staleTime: 60_000, retry: false })
  if (previewing || !q.data) return null
  return (
    <section className={`${s.panel} ${s.offerCard}`} aria-label="Salary and Incentive">
      <div>
        <div className={s.heroLabel}>Salary and Incentive</div>
        <h2 className={s.offerCardTitle}>Your role, salary and incentive</h2>
        <p className={s.small}>Your role, fixed salary and incentive structure, with what you can earn each month.</p>
      </div>
      <Link href={MY_OFFER_PATH} className={`${s.btn} ${s.btnPrimary}`}>Open <ArrowRight size={16} aria-hidden /></Link>
    </section>
  )
}
