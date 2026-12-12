'use client'

// The lead's quotations in the popup (owner approved 2026-11-19, after the Lead card on the quotation): ONE slim line between the update
// box and the activity: the newest quotation (number, version, status, value), "+N more" to open the rest, and "Make quotation", which
// starts one from the lead. Read from quotation_for_lead (20270812000000); nothing shows to somebody with no Quotations access, and a lead
// with no quotation and nobody who may make one shows nothing at all. It is one line because the popup is short on a laptop: the first
// build listed three rows and left the activity 29 px (measured with the real popup and stylesheet). The left side of the popup is
// measured to fit without scrolling, so this lives on the right, where the activity scrolls.

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { FileCheck2, FileText, Plus } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { errorText, fetchAccess, fetchLeadQuotations, fetchQuotation, leadQuotationsKey, mayAssign, newQuotationHref, quotationKeys, startQuotation, STATUS_LABEL, type LeadQuotation, type LeadQuotations } from '@/lib/quotations/api'
import { draftDetailHref } from '@/lib/orders/draftsView'
import { OrderTrail } from '@/components/quotations/OrderTrail'
import { fetchTrails } from '@/lib/quotations/trail'
import { valueLabel } from '@/lib/salesLeads/board'
import { SALES_KEY, type WorkLead } from '@/lib/salesLeads/api'
import type { LeadWork } from './useLeadWork'
import s from './leadBoard.module.css'

export function LeadQuotes({ lead, work, canMake, filling }: { lead: WorkLead; work: LeadWork; canMake: boolean; filling: boolean }) {
  // Read at once, beside the record (the lead's id is known from the card), instead of after it: that was a second 0.25 s on every
  // popup (2026-11-23). Nothing is drawn until the record has arrived, as before.
  const q = useQuery({
    queryKey: leadQuotationsKey(lead.id), queryFn: () => fetchLeadQuotations(work.supabase, lead.id),
    retry: false, staleTime: 60_000,
  })
  const d = q.data
  // Not set up yet, no Quotations access, or nothing to show and nothing to offer: no band.
  if (filling || !d || !d.open) return null
  const mayMake = canMake && d.may_create
  if (d.quotations.length === 0 && !mayMake) return null
  return <Band lead={lead} work={work} data={d} mayMake={mayMake} />
}

/** "QT-MS-01001" (a link), its name when it has one (11 Dec 2026), "v2 · Sent", "₹ 4.5 L". */
function Item({ x }: { x: LeadQuotation }) {
  return (
    <>
      <Link href={`/quotations/${x.id}`} className={s.qNo}>{x.quote_no}</Link>
      {x.quote_name && <span className={s.qName} title={x.quote_name}>{x.quote_name}</span>}
      <span className={s.qMeta}>{x.version_no ? `v${x.version_no} · ` : ''}{STATUS_LABEL[x.status] ?? x.status}</span>
      <span className={s.qVal}>{valueLabel(Math.round(x.value) * 100)}</span>
    </>
  )
}

/**
 * Create PI draft (owner, 25 Nov 2026: the PI is made from Lead Management, not from the quotation page). Since 8 Dec 2026 it is the
 * same door as moving the lead to Converted: it opens "Client confirmed the order?" with this quotation picked, which makes the PI draft
 * and then moves the lead (ConvertDialog.tsx). A Confirmed quotation only opens the PI it already has.
 */
function PiAction({ x, lead, work, onErr }: { x: LeadQuotation; lead: WorkLead; work: LeadWork; onErr: (text: string) => void }) {
  const router = useRouter()
  const [opening, setOpening] = useState(false)
  const make = x.status === 'draft' || x.status === 'sent' || x.status === 'negotiating'
  if (!make && x.status !== 'confirmed') return null
  // Nothing is made or moved while previewing somebody else.
  if (make && work.readOnly) return null

  async function open() {
    setOpening(true); onErr('')
    try {
      const q = await fetchQuotation(work.supabase, x.id)
      if (q.pi) router.push(draftDetailHref(q.pi.id))
      else onErr(`${x.quote_no} was confirmed without a PI.`)
    } catch (e) {
      onErr(errorText(e))
    } finally { setOpening(false) }
  }

  return (
    <button type="button" className={s.qPi} disabled={opening} onClick={() => (make ? work.openConvert(lead, x.id) : void open())}
      title={make ? 'Makes a PI draft in Orders from the saved quotation and moves this lead to Converted. Nothing is sent to anyone: the PI stays a Draft until you submit it there.' : undefined}>
      <FileCheck2 aria-hidden="true" />{opening ? 'Opening…' : make ? 'Create PI draft' : 'Open the PI draft'}
    </button>
  )
}

// Its own component so that only a lead that really shows the band needs the router.
function Band({ lead, work, data, mayMake }: { lead: WorkLead; work: LeadWork; data: LeadQuotations; mayMake: boolean }) {
  const router = useRouter()
  const qc = useQueryClient()
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [first, ...rest] = data.quotations
  // Where the confirmed quotation's PI stands (20271002000000). Asked only when a quotation is Confirmed, the one status that has a PI,
  // so the popup of every other lead makes no extra read. Under SALES_KEY, so whatever refreshes the lead refreshes it.
  const trails = useQuery({
    queryKey: [SALES_KEY, 'trail', lead.id], queryFn: () => fetchTrails(work.supabase, [lead.id], []),
    enabled: data.quotations.some(x => x.status === 'confirmed'), retry: false, staleTime: 60_000,
  })

  async function make() {
    setBusy(true); setErr('')
    try {
      // An administrator or the pricing desk must say who it is for first: the New quotation window asks, with this lead chosen (12 Dec 2026).
      const access = await qc.fetchQuery({ queryKey: quotationKeys.access, queryFn: () => fetchAccess(work.supabase), staleTime: 300_000 })
      if (mayAssign(access)) return router.push(newQuotationHref(lead.id))
      // The database copies the lead's name, phone, city, venue and requirement into the quotation and links it in one step (20270814000000).
      const id = await startQuotation(work.supabase, lead.id)
      void qc.invalidateQueries({ queryKey: leadQuotationsKey(lead.id) })
      router.push(`/quotations/${id}`)
    } catch (e) {
      setErr(errorText(e))
      setBusy(false)
    }
  }

  return (
    <section className={s.qBand} aria-label="Quotations">
      <div className={s.qHead}>
        <FileText aria-hidden="true" />
        <span className={s.eyebrow}>Quotations</span>
        {first ? <Item x={first} /> : <span className={s.qNone}>none yet</span>}
        {rest.length > 0 && (
          <button type="button" className={s.qMore} aria-expanded={more} onClick={() => setMore(v => !v)}>{more ? 'Show less' : `+${rest.length} more`}</button>
        )}
        {(first || mayMake) && (
          <span className={s.qActs}>
            {first && <PiAction x={first} lead={lead} work={work} onErr={setErr} />}
            {mayMake && (
              <button type="button" className={s.qMake} disabled={busy} onClick={() => void make()}>
                <Plus aria-hidden="true" />{busy ? 'Making…' : 'Make quotation'}
              </button>
            )}
          </span>
        )}
      </div>
      {err && <p className={s.qErr} role="alert">{err}</p>}
      {trails.data?.map(t => <OrderTrail key={t.quotation_id} row={t} showQuote={trails.data.length > 1} />)}
      {more && (
        <ul className={s.qList}>
          {rest.map(x => (
            <li key={x.id} className={s.qRow}>
              <Item x={x} />
              {x.owner_name && <span className={s.qBy}>{x.owner_name}</span>}
              <PiAction x={x} lead={lead} work={work} onErr={setErr} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
