'use client'

// The owner's private corner of Incentives: a hub of private pages and the calculator, and one stored page. NOTHING
// here is a scheme value or a person's name: titles and content come from the database, and only the owner's account
// can read them (the doors check the incentives.owner_tools grant and the account). Anybody else, and anybody using
// View As, sees the same plain "not available" as for a page that does not exist.

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { Calculator, FileText } from 'lucide-react'
import { IncentivesLayout } from '@/components/layout/IncentivesLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useIncentiveSession } from '@/hooks/useIncentiveSession'
import { useOwnerTools } from '@/hooks/useOwnerTools'
import { FRAME_SANDBOX, frameHeightFrom, frameHtml } from '@/lib/incentive/senior/frame'
import { SENIOR_RULES_DOC_KEY } from '@/lib/incentive/senior/rules'
import { fetchOwnerDoc, fetchOwnerDocs, ownerKeys } from './ownerClient'
import s from './incentive.module.css'

export function NotAvailable() {
  return (
    <div className={s.panel}>
      <div className={s.stateBox}>
        <h2>This page is not available.</h2>
        <p>There is nothing here for you.</p>
      </div>
    </div>
  )
}

export function OwnerHubScreen() {
  const { profile, loading, signOut } = useIncentiveSession()
  const { previewing } = useOwnerTools()
  const router = useRouter()
  const q = useQuery({ queryKey: ownerKeys.docs, queryFn: fetchOwnerDocs, enabled: !!profile && !previewing, staleTime: 60_000, retry: false })
  if (loading) return <LoadingScreen />
  const docs = q.data ?? []
  const pages = docs.filter(d => d.kind === 'page')
  const hasCalculator = docs.some(d => d.doc_key === SENIOR_RULES_DOC_KEY && d.kind === 'rules')
  return (
    <IncentivesLayout profile={profile} title="Owner only" subtitle="Private to you" onSignOut={signOut}>
      <div className={s.page}>
        {(previewing || q.error) && <NotAvailable />}
        {!previewing && q.isLoading && <div className={s.panel} aria-busy="true"><div className={s.stateBox}><p>Opening…</p></div></div>}
        {!previewing && q.data && (
          <section className={s.panel} aria-label="Private pages">
            {docs.length === 0 && <div className={s.empty}>Nothing has been loaded here yet.</div>}
            <ul className={s.hubCards}>
              {pages.map(d => (
                <li key={d.doc_key}>
                  <button type="button" className={s.orderCard} onClick={() => router.push(`/my-incentive/owner/${d.doc_key}`)}>
                    <FileText size={18} aria-hidden />
                    <span className={s.orderBody}><span className={s.orderCode}>{d.title}</span><span className={s.orderMeta}>Workings, page by page</span></span>
                  </button>
                </li>
              ))}
              {hasCalculator && (
                <li>
                  <button type="button" className={s.orderCard} onClick={() => router.push('/my-incentive/owner/calculator')}>
                    <Calculator size={18} aria-hidden />
                    <span className={s.orderBody}><span className={s.orderCode}>Senior incentive calculator</span><span className={s.orderMeta}>A month&apos;s orders, today against the new structure</span></span>
                  </button>
                </li>
              )}
            </ul>
          </section>
        )}
      </div>
    </IncentivesLayout>
  )
}

export function OwnerPageScreen({ docKey }: { docKey: string }) {
  const { profile, loading, signOut } = useIncentiveSession()
  const { previewing } = useOwnerTools()
  const q = useQuery({ queryKey: ownerKeys.doc(docKey), queryFn: () => fetchOwnerDoc(docKey), enabled: !!profile && !previewing, staleTime: 60_000, retry: false })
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
  const doc = q.data && q.data.kind === 'page' && q.data.body ? q.data : null
  return (
    <IncentivesLayout profile={profile} title={doc?.title ?? 'Owner only'} subtitle="Private to you" onSignOut={signOut}>
      <div className={s.page}>
        {!previewing && q.isLoading && <div className={s.panel} aria-busy="true"><div className={s.stateBox}><p>Opening…</p></div></div>}
        {(previewing || q.error || (q.data && !doc)) && <NotAvailable />}
        {!previewing && doc && (
          <div className={s.frameBox}>
            <iframe ref={frame} title={doc.title} sandbox={FRAME_SANDBOX} srcDoc={frameHtml(doc.body ?? '')} style={{ height }} />
          </div>
        )}
      </div>
    </IncentivesLayout>
  )
}
