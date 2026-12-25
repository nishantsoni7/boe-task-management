'use client'

// The owner's private corner of Incentives: a hub that lists every private page (one structure page per person, or a
// stored page) and the calculator, and the page itself. NOTHING here is a scheme value or a person's name: titles and
// content come from the database, and only the owner's account can read them (the doors check the
// incentives.owner_tools grant and the account). Anybody else, and anybody using View As, sees the same plain "not
// available" as for a page that does not exist. The hub draws one row for every page the database lists, so another
// person's page appears by loading one more row.

import { useEffect, useRef, useState } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { Calculator } from 'lucide-react'
import { IncentivesLayout } from '@/components/layout/IncentivesLayout'
import { AppLink } from '@/components/ui/AppLink'
import { LoadingScreen } from '@/components/ui/atoms'
import { useIncentiveSession } from '@/hooks/useIncentiveSession'
import { useOwnerTools } from '@/hooks/useOwnerTools'
import { FRAME_SANDBOX, frameHeightFrom, frameHtml } from '@/lib/incentive/senior/frame'
import { hubCards } from '@/lib/incentive/senior/ownerApi'
import { freePeople, offerRow } from '@/lib/incentive/senior/offerBoard'
import { fetchOfferState, fetchOwnerDoc, fetchOwnerDocs, fetchSharePeople, ownerKeys } from './ownerClient'
import { OwnerOfferBoard } from './OwnerOfferBoard'
import { ShareControl } from './ShareControl'
import { NotAvailable } from './NotAvailable'
import { StructureView } from './OwnerStructureScreen'
import s from './incentive.module.css'
import h from './ownerHub.module.css'

export { NotAvailable }

export function OwnerHubScreen() {
  const { profile, loading, signOut } = useIncentiveSession()
  const { previewing } = useOwnerTools()
  const q = useQuery({ queryKey: ownerKeys.docs, queryFn: fetchOwnerDocs, enabled: !!profile && !previewing, staleTime: 60_000, retry: false })
  const docs = q.data ?? []
  const { pages, calculator: hasCalculator } = hubCards(docs)
  const offers = pages.filter(d => d.kind === 'structure')
  const people = useQuery({ queryKey: ownerKeys.people, queryFn: fetchSharePeople, enabled: !!profile && !previewing && offers.length > 0, staleTime: 5 * 60_000, retry: false })
  // Where each offer stands: the same answer its own page shows. A person may accept at any moment, so it is asked again on every visit.
  const states = useQueries({ queries: offers.map(d => ({ queryKey: ownerKeys.offerState(d.doc_key), queryFn: () => fetchOfferState(d.doc_key), enabled: !!profile && !previewing, staleTime: 0, retry: false })) })
  if (loading) return <LoadingScreen />
  const opening = q.isLoading || states.some(x => x.isLoading)
  const calculator = !previewing && hasCalculator && (
    <AppLink href="/my-incentive/owner/calculator" className={s.btn}><Calculator size={18} aria-hidden /><span className={h.calcWord}>Senior incentive calculator</span></AppLink>
  )
  return (
    <IncentivesLayout profile={profile} title="Owner only" subtitle="Private to you" actions={calculator || undefined} onSignOut={signOut}>
      <div className={`${s.page} ${h.page}`}>
        {(previewing || q.error) && <NotAvailable />}
        {!previewing && opening && <div className={s.panel} aria-busy="true"><div className={s.stateBox}><p>Opening…</p></div></div>}
        {!previewing && people.error && <div className={`${s.banner} ${s.bannerErr}`} role="alert">The list of people could not be read, so nothing can be shared now. Reload the page to try again.</div>}
        {!previewing && q.data && !opening && (pages.length === 0
          ? <section className={s.panel} aria-label="Private pages"><div className={s.empty}>Nothing has been loaded here yet.</div></section>
          : <OwnerOfferBoard rows={offers.map((d, i) => offerRow(d, states[i].data))} pages={pages.filter(d => d.kind === 'page')} people={people.data && freePeople(people.data, docs)} />)}
      </div>
    </IncentivesLayout>
  )
}

export function OwnerPageScreen({ docKey }: { docKey: string }) {
  const { profile, loading, signOut } = useIncentiveSession()
  const { previewing } = useOwnerTools()
  const q = useQuery({ queryKey: ownerKeys.doc(docKey), queryFn: () => fetchOwnerDoc(docKey), enabled: !!profile && !previewing, staleTime: 60_000, retry: false })
  // Sharing is also offered at the top of a structure page, where the owner reads it (the same box as on the hub).
  const isStructure = q.data?.kind === 'structure'
  const list = useQuery({ queryKey: ownerKeys.docs, queryFn: fetchOwnerDocs, enabled: !!profile && !previewing && isStructure, staleTime: 60_000, retry: false })
  const people = useQuery({ queryKey: ownerKeys.people, queryFn: fetchSharePeople, enabled: !!profile && !previewing && isStructure, staleTime: 5 * 60_000, retry: false })
  const listed = list.data?.find(d => d.doc_key === docKey && d.kind === 'structure')
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(900)

  // The stored page reports its own height; only a message from THIS frame is believed.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return
      const h = frameHeightFrom(e.data)
      if (h !== null) setHeight(h)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  if (loading) return <LoadingScreen />
  const doc = q.data && (q.data.kind === 'page' ? !!q.data.body : q.data.kind === 'structure' && q.data.payload != null) ? q.data : null
  return (
    <IncentivesLayout profile={profile} title={doc?.title ?? 'Owner only'} subtitle="Private to you" onSignOut={signOut}>
      <div className={s.page}>
        {!previewing && q.isLoading && <div className={s.panel} aria-busy="true"><div className={s.stateBox}><p>Opening…</p></div></div>}
        {(previewing || q.error || (q.data && !doc)) && <NotAvailable />}
        {!previewing && doc && doc.kind === 'structure' && <StructureView docKey={docKey} title={doc.title} payload={doc.payload} figures={doc.figures ?? null} figuresUpdatedAt={doc.figures_updated_at ?? null} pageAt={doc.updated_at} person={listed?.shared_with ? listed.shared_name ?? 'this person' : null} bar={listed && people.data ? <ShareControl doc={listed} people={freePeople(people.data, list.data ?? [])} /> : undefined} />}
        {!previewing && doc && doc.kind === 'page' && (
          <div className={s.frameBox}>
            <iframe ref={frame} title={doc.title} sandbox={FRAME_SANDBOX} srcDoc={frameHtml(doc.body ?? '')} style={{ height }} />
          </div>
        )}
      </div>
    </IncentivesLayout>
  )
}
