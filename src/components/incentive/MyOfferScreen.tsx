'use client'

// The signed-in person's own structure page, once the owner has shared it with them. The database door answers for the
// caller alone (20271046000000): this screen sends no key and no id, so it can only ever show the reader's own page.
// The page is drawn by the same engine and body as the owner's (no "Adjust figures"), at the figures the owner saved.
// While View As is on nothing is asked: it would be the viewer's own page, never the previewed person's.

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { IncentivesLayout } from '@/components/layout/IncentivesLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useIncentiveSession } from '@/hooks/useIncentiveSession'
import { useOwnerTools } from '@/hooks/useOwnerTools'
import { baseFigures, parseFigures } from '@/lib/incentive/senior/figures'
import { buildPage, type PageModel } from '@/lib/incentive/senior/page'
import { parseSeniorRules } from '@/lib/incentive/senior/rules'
import { parseStructureDoc } from '@/lib/incentive/senior/structure'
import type { MyOffer } from '@/lib/incentive/senior/offerApi'
import { fetchMyOffer, ownerKeys } from './ownerClient'
import { NotAvailable } from './NotAvailable'
import { StructureBody } from './StructureBody'
import s from './incentive.module.css'

function modelOf(o: MyOffer): PageModel | null {
  try {
    const rules = parseSeniorRules(o.rules)
    const doc = parseStructureDoc(o.payload, rules)
    const base = baseFigures(rules, doc)
    let figures = base
    if (o.figures != null) {
      try { figures = parseFigures(o.figures, base, rules) } catch { figures = base }
    }
    return buildPage(rules, doc, figures, o.title)
  } catch {
    return null
  }
}

// A short guide above the person's own page, in the app, so nothing needs downloading. No figures: only where to look.
function HowTo() {
  return (
    <details className={`${s.panel} ${s.howTo}`} open>
      <summary>How to read this page</summary>
      <ul>
        <li>Read from the top, or use the row of tabs to jump to any part.</li>
        <li>Start with <b>What you can earn</b>: four example months, slow to exceptional, showing your salary + incentive + team reward = what you take home, with today beside it.</li>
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
  const model = useMemo(() => (q.data ? modelOf(q.data) : null), [q.data])

  if (loading) return <LoadingScreen />
  return (
    <IncentivesLayout profile={profile} title="Salary and Incentive" subtitle={profile?.full_name ?? undefined} onSignOut={signOut}>
      <div className={s.page}>
      {(previewing || q.error || (q.data && !model)) && <NotAvailable />}
      {!previewing && q.isLoading && <div className={s.panel} aria-busy="true"><div className={s.stateBox}><p>Opening…</p></div></div>}
      {!previewing && q.data === null && (
        <div className={s.panel}><div className={s.stateBox}><h2>Nothing has been shared with you yet.</h2><p>When your page is ready, it will open here.</p></div></div>
      )}
      {!previewing && model && <HowTo />}
      {!previewing && model && <StructureBody model={model} />}
      </div>
    </IncentivesLayout>
  )
}
