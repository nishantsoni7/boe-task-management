'use client'

// "N PI DRAFTS TO FINISH" — the strip on the salesperson's Orders dashboard (owner, 2026-12-08: "nobody forgets").
//
// One line per PI draft the reader made and has not submitted: the reference and client, how long ago it was
// made, and Open PI. The page it opens says the next step by itself (the four next steps). The list is the
// reader's own drafts under their own RLS (lib/orders/unsentDrafts.ts), the same read as the For you card, so
// the two cannot disagree. It leaves by itself when the PI is submitted or deleted.
//
// It draws NOTHING when there is none, and nothing under View As (the read is the signed-in person's own).
// A read that fails says so in a line, never "nothing waits". It looks like the "returned to you" strip (the
// same classes), because it is the same kind of thing.

import { useEffect, useState } from 'react'
import { AppLink as Link } from '@/components/ui/AppLink'
import type { SupabaseClient } from '@supabase/supabase-js'
import { withReturnTo } from '@/lib/navigation/recordReturn'
import { draftDetailHref } from '@/lib/orders/draftsView'
import { SP_OPEN_PI } from '@/lib/orders/salespersonDashboard'
import {
  UNSENT_DRAFTS_HINT,
  UNSENT_DRAFTS_LOAD_FAILED,
  draftAgeSeconds,
  draftAgeText,
  draftClient,
  isDraftOverdue,
  unsentDraftsQuery,
  unsentDraftsTitle,
  type UnsentDraftRow,
} from '@/lib/orders/unsentDrafts'

/** How many drafts the strip lists; the title counts every one. */
const SHOWN = 5

export type UnsentDraftsState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  /** `now`: when the read landed, for the ages. */
  | { kind: 'ready'; rows: UnsentDraftRow[]; total: number; now: number }

export function UnsentDraftsStrip({ supabase, userId, viewingAs, reloadKey }: {
  supabase: SupabaseClient
  userId: string | null
  viewingAs: boolean
  /** Changes whenever the page re-reads the dashboard, so the strip is read again with it. */
  reloadKey: number
}) {
  const [state, setState] = useState<UnsentDraftsState>({ kind: 'loading' })

  useEffect(() => {
    if (viewingAs || !userId) return
    let live = true
    void unsentDraftsQuery(supabase, userId, SHOWN).then(({ data, count, error }) => {
      if (!live) return
      const rows = (data ?? []) as UnsentDraftRow[]
      setState(error ? { kind: 'failed' } : { kind: 'ready', rows, total: count ?? rows.length, now: Date.now() })
    })
    return () => { live = false }
  }, [supabase, userId, viewingAs, reloadKey])

  return viewingAs || !userId ? null : <UnsentDraftsStripView state={state} />
}

export function UnsentDraftsStripView({ state }: { state: UnsentDraftsState }) {
  if (state.kind === 'loading') return null
  if (state.kind === 'failed') return <p className="od-note" role="alert">{UNSENT_DRAFTS_LOAD_FAILED}</p>
  if (state.rows.length === 0) return null
  const more = state.total - state.rows.length
  return (
    <section className="spd-returned" aria-labelledby="unsent-drafts-title" data-unsent-drafts="true">
      <header className="spd-returned-head">
        <h2 id="unsent-drafts-title" className="spd-returned-title">{unsentDraftsTitle(state.total)}</h2>
        <span className="spd-returned-hint">{UNSENT_DRAFTS_HINT}</span>
      </header>
      <ul className="spd-returned-rows">
        {state.rows.map(r => {
          const age = draftAgeSeconds(r, state.now)
          return (
            <li key={r.id}>
              <Link href={withReturnTo(draftDetailHref(r.id), '/orders')} className="spd-returned-row" prefetch={false}>
                <span className="spd-who">
                  <span className="spd-num">{r.draft_reference ?? 'PI draft'}</span>
                  <span className="spd-client">{draftClient(r)}</span>
                </span>
                <span className="spd-ret-meta">
                  <span className="spd-meta">Not submitted yet</span>
                  <span className="spd-pill" data-tone={isDraftOverdue(age) ? 'alert' : 'warn'}>{draftAgeText(age)}</span>
                </span>
                <span className="spd-open" aria-hidden="true">{SP_OPEN_PI}</span>
              </Link>
            </li>
          )
        })}
      </ul>
      {more > 0 && <Link href="/orders/drafts" className="spd-meta" prefetch={false}>{more} more in PI Drafts →</Link>}
    </section>
  )
}
