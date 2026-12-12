'use client'

// Step one of every new quotation (owner, 20 Nov 2026): CHOOSE THE SALES LEAD. The quotation is then made FROM it: the client's name,
// phone, city, venue and requirement come from the lead, nothing is typed (quotation_start, 20270814000000). The list is the leads the
// person may see (their own; the whole team for a manager or Admin), newest first; typing searches name, number and phone.
//
// An administrator or the pricing desk is also asked "Who is this quotation for?" (owner, 12 Dec 2026): me, or a sales person, whose My
// quotations it then belongs to. Nothing is chosen beforehand, and it cannot be started until answered (WhoFor, SalesPerson.tsx).
//
// No lead yet (owner, 9 Dec 2026)? "New lead" adds it in this same window (NewLeadInline.tsx) and goes straight on with it. Coming back
// from Sales' full Add lead, `initialLeadId` arrives already chosen.
// Every quotation is named here (owner, 12 Dec 2026), differently from the others on the lead.

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus, Search } from 'lucide-react'
import type { createClient } from '@/lib/supabase/client'
import { fetchLead, fetchLeadPage, type SalesLead } from '@/lib/salesLeads/api'
import { errorText } from '@/lib/quotations/api'
import { formatPhone } from '@/lib/exhibitionLeads/phone'
import { useDialogFocus } from '@/components/salesLeads/useDialogFocus'
import { NewLeadInline } from './NewLeadInline'
import { WhoFor } from './SalesPerson'
import { QuoteNameField, useQuoteName } from './RenameQuotationDialog'
import s from './quotations.module.css'

type Supabase = ReturnType<typeof createClient>

export type StartChoice = { lead: SalesLead; name: string; ownerId: string | null; alreadySent: boolean }

export const leadName = (l: Pick<SalesLead, 'name' | 'lead_no'>) => l.name?.trim() || `Lead ${l.lead_no}`

export function LeadStep({ supabase, userId, canAssign, canAddLead, initialLeadId, initialOwner, initialName, title, action, askSent, hint, alt, onClose, onPick }: {
  supabase: Supabase; userId: string
  /** An administrator or the pricing desk: may put the quotation on a salesperson's page. */
  canAssign: boolean
  /** Holds Sales' Create right: may add the lead here when it is not in the list. */
  canAddLead?: boolean
  /** A lead to start on already chosen (the way back from Sales' Add lead). */
  initialLeadId?: string | null
  /** "Who is this quotation for?" already answered (the Duplicate window). */
  initialOwner?: string
  /** A name already typed (the Duplicate window). */
  initialName?: string
  title: string
  /** The primary button. */
  action: string
  /** Offer "Already sent to the client" (an Excel quotation that has already gone out). */
  askSent?: boolean
  /** A highlighted line at the top (New quotation: read the client's message or file instead of typing the products). */
  hint?: string
  /** A second, quieter way on with the chosen lead (New quotation: "Start empty"). */
  alt?: { label: string; onPick: (c: StartChoice) => Promise<void> }
  onClose: () => void
  onPick: (c: StartChoice) => Promise<void>
}) {
  const [typed, setTyped] = useState('')
  const [term, setTerm] = useState('')
  /** undefined = nothing chosen by hand yet: the lead from `initialLeadId`, if any, stands. */
  const [chosen, setLead] = useState<SalesLead | null | undefined>(undefined)
  const [adding, setAdding] = useState(false)
  const [owner, setOwner] = useState(initialOwner ?? '')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => { const t = setTimeout(() => setTerm(typed.trim()), 250); return () => clearTimeout(t) }, [typed])

  const found = useQuery({
    queryKey: ['quotations', 'lead-pick', term], staleTime: 30_000, retry: false,
    queryFn: () => fetchLeadPage(supabase, { period: 'all', from: '', to: '', holder: '', source: '', q: term, limit: 8, offset: 0 }),
  })
  const pre = useQuery({
    queryKey: ['quotations', 'lead-pre', initialLeadId], enabled: !!initialLeadId, staleTime: 30_000, retry: false,
    queryFn: () => fetchLead(supabase, initialLeadId!),
  })
  const lead = chosen === undefined ? (pre.data?.lead ?? null) : chosen
  const unanswered = canAssign && !owner
  const qname = useQuoteName(supabase, lead?.id ?? null, initialName)
  const notReady = !lead || unanswered || !qname.ok

  const go = async (pick: (c: StartChoice) => Promise<void>) => {
    if (!lead) { setErr('Choose the lead first.'); return }
    if (unanswered) { setErr('Say who this quotation is for.'); return }
    if (!qname.ok) { setErr(qname.taken ? 'This lead already has a quotation with that name.' : 'Give this quotation a name.'); return }
    setBusy(true); setErr('')
    try { await pick({ lead, name: qname.name.trim(), ownerId: canAssign && owner !== userId ? owner : null, alreadySent: !!askSent && sent }) }
    catch (x) { setErr(errorText(x)); setBusy(false) }
  }
  // Enter inside the New lead fields must not start the quotation.
  const submit = (e: React.FormEvent) => { e.preventDefault(); if (!adding) void go(onPick) }

  // A tap outside or Escape closes it only while nothing is chosen.
  const holding = busy || !!lead || adding
  const dialogRef = useDialogFocus<HTMLFormElement>(() => { if (!holding) onClose() })

  return (
    <div className={s.scrim} onClick={holding ? undefined : onClose}>
      <form ref={dialogRef} tabIndex={-1} className={s.modal} onClick={e => e.stopPropagation()} onSubmit={submit} aria-labelledby="leadstep-title">
        <div className={s.cardHead}><h2 id="leadstep-title">{title}</h2><span className={s.spacer} /><button type="button" className={s.iconBtn} onClick={onClose} aria-label="Close">×</button></div>
        <div className={s.cardBody} style={{ display: 'grid', gap: 12 }}>
          {hint && <div className={s.notice}>{hint}</div>}
          <p className={`${s.small} ${s.muted}`} style={{ margin: 0 }}>Every quotation starts from a lead in Sales. Choose it and the client&apos;s details come across by themselves.</p>

          {!lead && adding && (
            <NewLeadInline supabase={supabase} typed={typed} onBack={() => setAdding(false)} onLead={l => { setAdding(false); setLead(l); setErr('') }} />
          )}

          {!lead && !adding && (
            <>
              <label className={s.search} style={{ position: 'relative' }}>
                <Search size={15} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--boe-text-muted)' }} aria-hidden />
                <input id="leadstep-search" className={s.input} style={{ paddingLeft: 32 }} value={typed} onChange={e => setTyped(e.target.value)} placeholder="Search a lead by name, number or phone" aria-label="Search leads" autoFocus autoComplete="off" />
              </label>
              {found.isLoading && <div className={`${s.small} ${s.muted}`}>Loading leads…</div>}
              {found.isError && <div className={`${s.notice} ${s.noticeBad}`} role="alert">{errorText(found.error)}</div>}
              {found.data && (canAddLead
                ? (
                  <div className={s.addLeadRow}>
                    <span className={`${s.small} ${s.muted}`}>{found.data.rows.length === 0 ? (term ? 'No lead you can see matches that.' : 'No leads to show yet.') : 'Client not in the list?'}</span>
                    <button type="button" className={`${s.btn} ${s.btnSm}${found.data.rows.length === 0 ? ` ${s.btnPrimary}` : ''}`} onClick={() => { setAdding(true); setErr('') }}><Plus size={14} aria-hidden /> New lead</button>
                  </div>
                )
                : found.data.rows.length === 0 && <div className={`${s.small} ${s.muted}`}>{term ? 'No lead you can see matches that.' : 'No leads to show yet.'} Adding a lead needs the Create right on Sales: ask an administrator, or whoever adds leads.</div>)}
              {found.data && found.data.rows.length > 0 && (
                <ul className={s.pickList}>
                  {found.data.rows.map(l => (
                    <li key={l.id}>
                      <button type="button" className={s.pickRow} onClick={() => { setLead(l); setErr('') }}>
                        <span className={s.pickName}>{leadName(l)}</span>
                        <span className={`${s.small} ${s.muted}`}>Lead {l.lead_no} · {formatPhone(l.phone)}{l.location ? ` · ${l.location}` : ''}</span>
                        <span className={`${s.small} ${s.muted}`}>Held by {l.holder_name ?? 'nobody yet'}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {lead && (
            <>
              <div className={s.fromLead}>
                <div className={s.row}><b>{leadName(lead)}</b><span className={`${s.small} ${s.muted}`}>Lead {lead.lead_no}</span><span className={s.spacer} />
                  <button type="button" className={`${s.btn} ${s.btnSm}`} disabled={busy} onClick={() => { setLead(null); setOwner('') }}>Change lead</button></div>
                <dl className={s.fromLeadList}>
                  <dt>Phone</dt><dd>{formatPhone(lead.phone)}</dd>
                  {lead.email && <><dt>E-mail</dt><dd>{lead.email}</dd></>}
                  {lead.location && <><dt>City</dt><dd>{lead.location}</dd></>}
                  {lead.requirement && <><dt>Needs</dt><dd className={s.clamp}>{lead.requirement}</dd></>}
                  <dt>Held by</dt><dd>{lead.holder_name ?? 'nobody yet'}</dd>
                </dl>
                <p className={`${s.small} ${s.muted}`} style={{ margin: 0 }}>These are copied into the quotation. You can still correct them in the builder.</p>
              </div>
              {canAssign && <WhoFor supabase={supabase} userId={userId} holderId={lead.assigned_to} value={owner} disabled={busy} onChange={id => { setOwner(id); setErr('') }} />}
              <QuoteNameField field={qname} disabled={busy} autoFocus={!canAssign} />
              {askSent && (
                <label className={s.row} style={{ gap: 8 }}><input type="checkbox" checked={sent} onChange={e => setSent(e.target.checked)} disabled={busy} /><span>Already sent to the client</span></label>
              )}
            </>
          )}
          {err && <div className={`${s.notice} ${s.noticeBad}`} role="alert">{err}</div>}
        </div>
        <div className={s.cardHead} style={{ borderTop: '1px solid var(--boe-border)', borderBottom: 0, justifyContent: 'flex-end' }}>
          <button type="button" className={s.btn} onClick={onClose} disabled={busy}>Cancel</button>
          {alt && !adding && <button type="button" className={s.btn} disabled={busy || notReady} onClick={() => void go(alt.onPick)}>{alt.label}</button>}
          {!adding && <button type="submit" className={`${s.btn} ${s.btnPrimary}`} disabled={busy || notReady}>{busy ? 'Starting…' : action}</button>}
        </div>
      </form>
    </div>
  )
}
