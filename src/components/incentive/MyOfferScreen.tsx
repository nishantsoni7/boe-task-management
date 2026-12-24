'use client'

// The signed-in person's own structure page, once the owner has shared it with them. The database door answers for the
// caller alone (20271046000000): this screen sends no key and no id, so it can only ever show the reader's own page.
// The page is drawn by the same engine and body as the owner's (no "Adjust figures"), at the figures the owner saved.
// While View As is on nothing is asked: it would be the viewer's own page, never the previewed person's.

import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { IncentivesLayout } from '@/components/layout/IncentivesLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useIncentiveSession } from '@/hooks/useIncentiveSession'
import { useOwnerTools } from '@/hooks/useOwnerTools'
import { offerModel } from '@/lib/incentive/senior/offerView'
import { fetchMyOffer, ownerKeys } from './ownerClient'
import { NotAvailable } from './NotAvailable'
import { OfferAccept } from './OfferAccept'
import { OfferHistory, OfferStamp, OfferVersionView } from './OfferHistory'
import { BlocksBody } from './BlocksBody'
import { StructureBody } from './StructureBody'
import s from './incentive.module.css'

// A short guide above the person's own page, in the app, so nothing needs downloading. No figures: only where to look.
function HowTo({ blocks }: { blocks: boolean }) {
  return (
    <details className={`${s.panel} ${s.howTo}`} open>
      <summary>How to read this page</summary>
      <ul>
        <li>Read from the top, or use the row of tabs to jump to any part.</li>
        {!blocks && <li>Start with <b>What you can earn</b>: four example months, slow to exceptional, showing your salary + incentive + team reward = what you take home, with today beside it.</li>}
        <li>Note anything that looks different from what you expected, any question about a figure, a rule or your role, and what would help you most to reach your goal. We will go through it together.</li>
      </ul>
      <div className={`${s.hideOnPrint} ${s.howToRow}`}>
        <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => window.print()}>Download as PDF</button>
        <span>Choose &ldquo;Save as PDF&rdquo; as the printer, to keep the whole page on your own computer.</span>
      </div>
    </details>
  )
}

export function MyOfferScreen() {
  const { profile, loading, signOut } = useIncentiveSession()
  const { previewing } = useOwnerTools()
  const q = useQuery({ queryKey: ownerKeys.myOffer, queryFn: fetchMyOffer, enabled: !!profile && !previewing, staleTime: 60_000, retry: false })
  const model = useMemo(() => (q.data ? offerModel(q.data) : null), [q.data])
  const [open, setOpen] = useState<string | null>(null) // an earlier version, opened from the history
  const offer = q.data?.version_id ? q.data : null
  const history = offer?.history ?? []
  const current = history.find(e => e.id === offer?.version_id)
  const shown = !previewing && model && !open

  if (loading) return <LoadingScreen />
  return (
    <IncentivesLayout profile={profile} title="Salary and Incentive" subtitle={profile?.full_name ?? undefined} onSignOut={signOut}>
      <div className={s.page}>
      {(previewing || q.error || (q.data && !model)) && <NotAvailable />}
      {!previewing && q.isLoading && <div className={s.panel} aria-busy="true"><div className={s.stateBox}><p>Opening…</p></div></div>}
      {!previewing && q.data === null && (
        <div className={s.panel}><div className={s.stateBox}><h2>Nothing has been shared with you yet.</h2><p>When your page is ready, it will open here.</p></div></div>
      )}
      {!previewing && open && <OfferVersionView id={open} history={history} onBack={() => setOpen(null)} />}
      {shown && current && <OfferStamp e={current} newest />}
      {shown && current?.accepted_at && model.welcome && <p className={`${s.offerStamp} ${s.offerOk} ${s.offerWelcome}`}>{model.welcome}</p>}
      {shown && offer?.can_accept && (
        <div className={`${s.banner} ${s.bannerWarn} ${s.offerCall} ${s.hideOnPrint}`}>
          <span><b>Your final offer is ready.</b> Please read it to the end, then accept it.</span>
          <a className={`${s.btn} ${s.btnPrimary}`} href={model.invite ? '#offer-invite' : '#accept-offer'}>Go to accept</a>
        </div>
      )}
      {shown && <HowTo blocks={'layout' in model} />}
      {shown && ('layout' in model ? <BlocksBody page={model} /> : <StructureBody model={model} />)}
      {shown && offer?.can_accept && <OfferAccept versionId={offer.version_id!} version={offer.version!} />}
      {shown && <OfferHistory history={history} onOpen={id => { setOpen(id); window.scrollTo(0, 0) }} />}
      </div>
    </IncentivesLayout>
  )
}
