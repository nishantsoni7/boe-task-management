'use client'

// "Client confirmed the order?" (owner, 8 Dec 2026). Moving a lead to Converted used to write the stage and nothing else. Now it asks
// which quotation the client accepted, makes that quotation's PI draft in Orders, and only then moves the lead: a failure on the way
// leaves the lead where it was. ConvertDialog is the drawing; ConvertLead reads the quotations and runs the steps. useLeadWork opens it
// for every way of marking a lead Converted, and for "Create PI draft" on the lead's quotation line.

import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { AlertTriangle, Check, FileCheck2, FileText, Loader2, Plus, X } from 'lucide-react'
import { formatINR } from '@/lib/currency'
import { draftDetailHref, draftMadeHref } from '@/lib/orders/draftsView'
import {
  errorText, fetchAccess, fetchLeadQuotations, fetchQuotation, leadQuotationsKey, mayAssign, newQuotationHref, quotationKeys, startQuotation, STATUS_LABEL,
  type LeadQuotation, type QuotationStatus,
} from '@/lib/quotations/api'
import { moveLead, SalesRequestError, type WorkLead } from '@/lib/salesLeads/api'
import { stageLabel, type NeededFact, type Stage } from '@/lib/salesLeads/board'
import type { createClient } from '@/lib/supabase/client'
import { leadTitle } from './LeadBits'
import { useDialogFocus } from './useDialogFocus'
import s from './leadBoard.module.css'

type Supabase = ReturnType<typeof createClient>

/** One line about the picked quotation: fine, a warning that does not stop, or a reason it cannot become a PI yet. */
export type ConvertCheck = { state: 'ok' | 'warn' | 'stop'; text: string }

const CHECK_ICON = { ok: Check, warn: AlertTriangle, stop: X } as const
/** A Lost or Archived quotation is not offered. A Confirmed one is: it has its PI, and only the lead is left to move. */
const CAN_BE_PI: readonly QuotationStatus[] = ['draft', 'sent', 'negotiating', 'confirmed']

/**
 * What the pop-up says about the picked quotation, from the saved copy just read. `fixable`: what stops it is fixed on the
 * quotation itself, so the pop-up offers to open it.
 */
export function convertChecks(i: {
  quoteNo: string; status: QuotationStatus; hasPi: boolean; mayEdit: boolean
  /** The one line that says what Orders still needs (waitsFor), or null. */
  waits: string | null
  products: number; mayMakePi: boolean
  /** The sent version the saved copy no longer matches, or null. */
  changedSince: number | null
}): { checks: ConvertCheck[]; fixable: boolean } {
  if (i.hasPi) return { checks: [{ state: 'ok', text: `${i.quoteNo} already has its PI draft` }], fixable: false }
  if (i.status === 'confirmed') return { checks: [{ state: 'stop', text: `${i.quoteNo} was confirmed without a PI. Pick another quotation, or make a new one for this order.` }], fixable: false }
  if (!i.mayEdit) return { checks: [{ state: 'stop', text: `Only the owner of ${i.quoteNo}, or someone with Edit and See all, can make its PI draft.` }], fixable: false }
  const checks: ConvertCheck[] = [
    i.waits ? { state: 'stop', text: i.waits } : { state: 'ok', text: `${i.products} ${i.products === 1 ? 'product' : 'products'}, each with a name, quantity, price and picture` },
    i.mayMakePi ? { state: 'ok', text: 'You can make PIs in Order Management' } : { state: 'stop', text: 'Making a PI needs Order Management → Create. Ask an administrator for it.' },
  ]
  if (!i.waits && i.changedSince) checks.push({ state: 'warn', text: `The saved quotation was changed after v${i.changedSince} was sent. The PI is made from the saved copy, so check the client has seen the changes.` })
  return { checks, fixable: !!i.waits }
}

export function ConvertDialog({ lead, quotes, picked, checks, hasPi, done, closedOnly, blank, mayMakeQuotation, running, steps = [], error, onPick, onClose, onGo, onMakeQuotation, onOpenQuotation }: {
  lead: WorkLead
  /** The lead's quotations that can become a PI, or already did. */
  quotes: readonly LeadQuotation[]
  picked: string | null
  /** Null while the picked quotation is being read. */
  checks: readonly ConvertCheck[] | null
  /** The picked quotation already has its PI draft: only the lead is left to move. */
  hasPi: boolean
  /** The PI draft exists and the lead is Converted: the button only opens the draft. */
  done: boolean
  /** The lead has quotations, but every one is Lost or Archived. */
  closedOnly: boolean
  /** Said instead of everything else (still reading, or no Quotations access), with nothing to press but the way out. */
  blank: string | null
  mayMakeQuotation: boolean
  /** What is being done right now ("Storing the PI…"), or null. Nothing can be pressed while it runs. */
  running: string | null
  /** The steps of the press so far, in order: every one finished but the last, which is under way while `running`. */
  steps?: readonly string[]
  error: string
  onPick: (id: string) => void
  onClose: () => void
  onGo: () => void
  onMakeQuotation: () => void
  /** Opens the picked quotation. Given only when a check stops the PI and the quotation is where it is fixed. */
  onOpenQuotation: (() => void) | null
}) {
  const ref = useDialogFocus<HTMLDivElement>(running ? () => {} : onClose)
  const none = quotes.length === 0
  const moves = lead.stage !== 'converted'
  const stopped = !!checks && checks.some(c => c.state === 'stop')
  const ready = done || (!!picked && !!checks && !stopped)
  return (
    <div className="boe-modal-overlay" role="dialog" aria-modal="true" aria-label="Client confirmed the order?">
      <div ref={ref} className="boe-modal-sheet" style={{ maxWidth: 480 }} tabIndex={-1}>
        <div className="boe-modal-header"><h2 className={s.dialogTitle}>Client confirmed the order?</h2></div>
        <div className="boe-modal-body">
          {blank ? <div className={s.dialogLead}>{blank}</div> : none ? (
            <div className={s.dialogLead}>
              <b>{leadTitle(lead)}</b> {closedOnly ? 'has only Lost or Archived quotations' : 'has no quotation yet'}. The PI draft is made from the quotation the client accepted, so make the quotation first. A PI you already have in Excel can be imported into it.
            </div>
          ) : (
            <>
              <div className={s.dialogLead}>
                <b>{leadTitle(lead)}</b> {moves ? `moves from ${stageLabel(lead.stage)} to Converted once its PI draft is made.` : 'is already Converted. Its PI draft is made from the quotation the client accepted.'}
              </div>
              <div className={s.cvList} role="radiogroup" aria-label="Which quotation did the client accept?">
                <span className={s.label}>Which quotation did the client accept?</span>
                {quotes.map(x => (
                  <label key={x.id} className={`${s.cvQuote} ${picked === x.id ? s.cvQuoteOn : ''}`}>
                    <input type="radio" name="convert-quote" checked={picked === x.id} disabled={!!running} onChange={() => onPick(x.id)} />
                    <span className={s.cvMain}>
                      <b>{x.quote_no}{x.quote_name ? ` · ${x.quote_name}` : ''}</b>
                      <span>{x.version_no ? `v${x.version_no} · ` : ''}{STATUS_LABEL[x.status] ?? x.status}{x.owner_name ? ` · ${x.owner_name}` : ''}</span>
                    </span>
                    <span className={s.cvVal}>{formatINR(Math.round(x.value))}<small>before GST</small></span>
                  </label>
                ))}
              </div>
              {running && steps.length > 0 ? (
                <ol className={s.cvSteps} aria-live="polite" aria-label="Making the PI draft">
                  {steps.map((t, i) => {
                    const now = i === steps.length - 1
                    return <li key={t} className={now ? s.cvStepNow : undefined}>{now ? <Loader2 aria-hidden="true" /> : <Check aria-hidden="true" />}{t}</li>
                  })}
                </ol>
              ) : picked && (checks ? (
                <ul className={s.cvChecks}>
                  {checks.map(c => {
                    const Icon = CHECK_ICON[c.state]
                    return <li key={c.text} className={s[`cv_${c.state}`]}><Icon aria-hidden="true" />{c.text}</li>
                  })}
                </ul>
              ) : <p className={s.cvNote}>Checking the quotation…</p>)}
              {!stopped && !done && !(running && steps.length > 0) && <p className={s.cvNote}>
                {hasPi
                  ? 'This quotation already has its PI draft. The lead moves to Converted and the draft opens.'
                  : `Makes a PI draft in Orders from the saved quotation${moves ? ', then moves this lead to Converted' : ''}. Nothing is sent to anyone: the PI stays a Draft until you submit it there.`}
              </p>}
            </>
          )}
          {error && <p className={s.qErr} role="alert">{error}</p>}
        </div>
        <div className={s.dialogFoot}>
          <button type="button" className="boe-btn boe-btn-secondary" disabled={!!running} onClick={onClose}>{done ? 'Close' : 'Keep it where it is'}</button>
          {blank ? null : none ? mayMakeQuotation && (
            <button type="button" className="boe-btn boe-btn-primary" disabled={!!running} onClick={onMakeQuotation}>
              <Plus size={15} aria-hidden="true" /> {running ?? 'Make quotation'}
            </button>
          ) : stopped && onOpenQuotation ? (
            <button type="button" className="boe-btn boe-btn-primary" onClick={onOpenQuotation}>
              <FileText size={15} aria-hidden="true" /> Open the quotation
            </button>
          ) : (
            <button type="button" className="boe-btn boe-btn-primary" disabled={!ready || !!running} onClick={onGo}>
              <FileCheck2 size={15} aria-hidden="true" /> {running ?? (done ? 'Open the PI draft' : hasPi ? 'Move to Converted' : 'Make PI draft')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/** The saved quotation as it is now, and what the pop-up says about it. The PI workbook and compare code load here, not with the board. */
async function readPicked(supabase: Supabase, x: LeadQuotation) {
  const q = await fetchQuotation(supabase, x.id)
  if (q.pi) return { q, waits: null, products: 0, changedSince: null }
  const { conversionProblems, piLines, waitsFor } = await import('@/lib/quotations/piWorkbook')
  const problems = conversionProblems(q.areas, q.lines)
  let changedSince: number | null = null
  if (x.version_no) {
    try {
      const { compareDocs, fetchVersionDoc } = await import('@/lib/quotations/versions')
      const [sent, saved] = await Promise.all([fetchVersionDoc(supabase, x.id, x.version_no), fetchVersionDoc(supabase, x.id, 0)])
      const c = compareDocs(sent, saved)
      if (c.header.length + c.added.length + c.removed.length + c.changed.length > 0) changedSince = x.version_no
    } catch { /* The warning is a courtesy: failing to read it is never a reason to stop the PI. */ }
  }
  return { q, waits: problems.length > 0 ? waitsFor(problems) : null, products: piLines(q.lines).length, changedSince }
}

/**
 * The pop-up at work. The order is the safety (owner, 8 Dec 2026): the PI draft is made first, through the same Upload PI path as
 * every PI, and the lead is moved only once it is saved. Pressing again never makes a second PI: a quotation holds one PI, and the
 * saved quotation is read again at the press.
 */
export function ConvertLead({ lead, pick, supabase, mayMakePi, mayMakeQuotation, onClose, onMoved, onNeeds }: {
  lead: WorkLead
  /** The quotation whose "Create PI draft" opened this; null from a move to Converted. */
  pick: string | null
  supabase: Supabase
  /** Order Management → Create, to say so before anything is tried. The database decides. */
  mayMakePi: boolean
  mayMakeQuotation: boolean
  onClose: () => void
  /** The database moved the lead: show it on every screen. */
  onMoved: (lead: WorkLead, from: Stage) => void
  /** The database wants a fact on the lead first (the usual box asks for it, then this opens again). */
  onNeeds: (lead: WorkLead, missing: NeededFact[], quoteId: string) => void
}) {
  const router = useRouter()
  const qc = useQueryClient()
  const list = useQuery({ queryKey: leadQuotationsKey(lead.id), queryFn: () => fetchLeadQuotations(supabase, lead.id), retry: false, staleTime: 60_000 })
  const all = list.data?.quotations ?? []
  const quotes = all.filter(x => CAN_BE_PI.includes(x.status))
  const [chosen, setChosen] = useState(pick)
  const x = quotes.find(q => q.id === chosen) ?? (quotes.length === 1 ? quotes[0] : null)
  const read = useQuery({ queryKey: ['quotations', 'convert', x?.id ?? null], queryFn: () => readPicked(supabase, x as LeadQuotation), enabled: !!x, retry: false, staleTime: 0, gcTime: 0 })
  const [running, setRunning] = useState<string | null>(null)
  const [steps, setSteps] = useState<string[]>([])
  // A second press in the same instant, before the button has redrawn as disabled, must not start a second run.
  const busy = useRef(false)
  const [error, setError] = useState('')
  /** The PI draft this pop-up made. */
  const [made, setMade] = useState<string | null>(null)
  const [moved, setMoved] = useState(lead.stage === 'converted')
  const piId = made ?? read.data?.q.pi?.id ?? null

  const view = !x ? null
    : piId ? convertChecks({ quoteNo: x.quote_no, status: x.status, hasPi: true, mayEdit: true, waits: null, products: 0, mayMakePi, changedSince: null })
    : read.data ? convertChecks({ quoteNo: x.quote_no, status: read.data.q.status, hasPi: false, mayEdit: read.data.q.may_edit, waits: read.data.waits, products: read.data.products, mayMakePi, changedSince: read.data.changedSince })
    : read.isError ? { checks: [{ state: 'stop' as const, text: errorText(read.error) }], fixable: false }
    : null

  const leave = (href: string) => { router.push(href); onClose() }

  async function makeQuotation() {
    setRunning('Making…'); setError('')
    try {
      // An administrator or the pricing desk must say who it is for first (12 Dec 2026): the New quotation window asks.
      const access = await qc.fetchQuery({ queryKey: quotationKeys.access, queryFn: () => fetchAccess(supabase), staleTime: 300_000 })
      if (mayAssign(access)) return leave(newQuotationHref(lead.id))
      const id = await startQuotation(supabase, lead.id)
      void qc.invalidateQueries({ queryKey: leadQuotationsKey(lead.id) })
      leave(`/quotations/${id}`)
    } catch (e) { setError(errorText(e)); setRunning(null) }
  }

  async function go() {
    if (!x || busy.current) return
    if (moved && piId) return leave(draftDetailHref(piId))
    busy.current = true
    setError(''); setSteps([])
    const step = (label: string) => { setRunning(label); setSteps(p => (p[p.length - 1] === label ? p : [...p, label])) }
    let id = piId
    let madeHere = false
    let extrasLeftOut = 0
    let linkError: string | null = null
    try {
      if (!id) {
        // ON THE SERVER (2026-12-09): it reads the saved quotation at the press, makes the workbook and runs Orders' own
        // checks next to the database, in one request instead of the browser's five (/api/quotations/make-pi).
        step('Making the PI draft…')
        let res: Response
        try {
          res = await fetch('/api/quotations/make-pi', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ quotationId: x.id }) })
        } catch {
          throw new Error('No answer from the server. Look in Orders → PI Drafts before trying again, so you do not make it twice.')
        }
        const r = await res.json().catch(() => ({})) as { error?: string; message?: string; submissionId?: string; linkError?: string | null; extrasLeftOut?: number; existed?: boolean }
        // It changed under the pop-up: show what it says now instead of making anything.
        if (res.status === 409 && r.error === 'CHANGED') { await read.refetch(); return }
        // No usable answer (a timeout) may still have saved it, so the person is sent to look first.
        if (!res.ok || !r.submissionId) throw new Error(r.message ?? 'The PI draft may not have been made. Look in Orders → PI Drafts before trying again, so you do not make it twice.')
        id = r.submissionId
        madeHere = !r.existed
        linkError = r.linkError ?? null
        extrasLeftOut = r.extrasLeftOut ?? 0
        setMade(id)
      }
      if (!moved) {
        step('Moving the lead to Converted…')
        const m = await moveLead(supabase, lead.id, 'converted', lead.stage)
        if (m.status === 'needs') return onNeeds(m.lead, m.missing, x.id)
        onMoved(m.lead, lead.stage)
        setMoved(true)
      }
      // A failed link must be read here: the quotation stays open and could make a second PI. Left-off pictures are said on the PI.
      if (linkError) setError(`The PI draft is made (Orders → PI Drafts). ${x.quote_no} could not be linked to it: ${linkError}`)
      else leave(madeHere ? draftMadeHref(id, x.quote_no, extrasLeftOut) : draftDetailHref(id))
    } catch (e) {
      const text = e instanceof SalesRequestError ? e.message : errorText(e)
      setError(id ? `The PI draft is made (Orders → PI Drafts), but the lead was not moved to Converted: ${text}` : text)
    } finally {
      busy.current = false
      setRunning(null)
      void qc.invalidateQueries({ queryKey: leadQuotationsKey(lead.id) }) // a Draft may now be Negotiating, or Confirmed with its PI
    }
  }

  const blank = list.isPending ? 'Reading this lead’s quotations…'
    : list.isError ? errorText(list.error)
    : !list.data.open ? 'A lead is marked Converted by making the PI draft from the quotation the client accepted, and you do not have Quotations access. Ask an administrator for it.'
    : null

  return (
    <ConvertDialog
      lead={lead} quotes={quotes} picked={x?.id ?? null} checks={view?.checks ?? null} hasPi={!!piId} done={moved && !!piId}
      closedOnly={all.length > 0} blank={blank} mayMakeQuotation={mayMakeQuotation && !!list.data?.may_create} running={running} steps={steps} error={error}
      onPick={id => { if (!made) { setChosen(id); setError('') } }} onClose={onClose} onGo={() => void go()} onMakeQuotation={() => void makeQuotation()}
      onOpenQuotation={x && view?.fixable ? () => leave(`/quotations/${x.id}`) : null}
    />
  )
}
