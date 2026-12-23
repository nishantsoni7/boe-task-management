'use client'

// The builder's top panel (owner, 25 Nov 2026, quotation page version 2): STATUS (the lead's stage, read only, changed only in Lead Management),
// LEAD (its name opens a brief), SENIOR (only when something was asked) and SHARE (the downloads, the client link, the logo switch | Ask a senior,
// Open the PI draft when there is one, a ⋯ menu). Nothing here changes a status: Confirm → PI draft, Confirmed no PI, Mark as lost, Archive, the
// Lost box and the "what is missing" row are gone; a PI draft is made from Lead Management (LeadQuotes.tsx). "Save first" while there are unsaved
// edits, as before. Reopen of a locked quotation sits in the builder's lock notice.

import { useEffect, useState } from 'react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { Check, Copy, FileCheck2, FileSpreadsheet, Link2, MessageCircle, Printer } from 'lucide-react'
import { MoreActionsMenu, type MoreActionItem } from '@/app/orders/[id]/MoreActionsMenu'
import type { createClient } from '@/lib/supabase/client'
import { draftDetailHref } from '@/lib/orders/draftsView'
import type { Quotation, QuotationStatus } from '@/lib/quotations/api'
import { whatsappLink } from '@/lib/quotations/math'
import { waitsFor } from '@/lib/quotations/piWorkbook'
import { fetchTrails, type TrailRow } from '@/lib/quotations/trail'
import { AskButton, AskNote } from './AskCard'
import { OrderTrail } from './OrderTrail'
import { LeadCard } from './LeadCard'
import s from './quotations.module.css'

type Supabase = ReturnType<typeof createClient>

export const LOCKED: QuotationStatus[] = ['confirmed', 'lost', 'archived']

/** The "what Orders still needs" line; it lives in piWorkbook.ts so Lead Management says the same words. */
export { waitsFor }

export type Outcome = 'unshare' | 'rename' | 'owner' | 'duplicate' | 'delete'

/**
 * ORDER: where this quotation's PI stands, from the PI draft to an aligned Order (owner, 8 Dec 2026; quotation_trails,
 * 20271002000000). Read once the quotation has a PI. It draws nothing until the read lands, and nothing when the database
 * does not have the function yet or the read fails: the "PI draft … · status" words beside Open the PI draft stay either way.
 */
function OrderRow({ supabase, id }: { supabase: Supabase; id: string }) {
  const [row, setRow] = useState<TrailRow | null>(null)
  useEffect(() => {
    let live = true
    void fetchTrails(supabase, [], [id]).then(rows => { if (live) setRow(rows[0] ?? null) })
    return () => { live = false }
  }, [supabase, id])
  return row && <OrderRowView row={row} />
}

export function OrderRowView({ row }: { row: TrailRow }) {
  return (
    <div className={s.prow} role="group" aria-label="Order progress">
      <span className={s.tileLab}>Order</span>
      <div className={s.prc}><OrderTrail row={row} /></div>
    </div>
  )
}

type Props = {
  supabase: Supabase; id: string; base: Quotation; dirty: boolean; busy: boolean
  /** The signed-in user: the one who asked a senior is never offered "Send back" on their own request. */
  me?: string
  lineCount: number; phone: string; waText: string; copied: boolean
  /** The logo on the pictures (20270806000200): undefined until it has loaded; changing it is for people who may edit. */
  markOn?: boolean | null; onMark?: (on: boolean) => void
  onCopy: () => void; onExcel: () => void; onShare: (on: boolean) => void
  /** 20270817000000: the database says this person may delete this quotation now; the item opens the confirm. */
  canDelete?: boolean; onDelete?: () => void
  /** Duplicate (10 Dec 2026): for anyone who may start quotations; it copies the saved quotation, so not while there are unsaved changes. */
  onDuplicate?: () => void
  /** Rename (11 Dec 2026, 20271007000000): for whoever may edit it, at any status and with unsaved changes too (the name is saved on its own). */
  onRename?: () => void
  /** Change sales person (12 Dec 2026, 20271013000000): for an administrator or the pricing desk. */
  onSalesPerson?: () => void
  /** The lead or the ask changed something the quotation shows: read it again. */
  onChanged: () => void; onSentBack?: () => void
  /** The quotation's documents, first in the panel so they are not missed (23 Dec 2026). */
  documents?: React.ReactNode
}

export function TopPanel({
  supabase, id, base, me, dirty, busy, lineCount, phone, waText, copied, markOn, onMark, onCopy, onExcel, onShare, canDelete, onDelete, onDuplicate, onRename, onSalesPerson, onChanged, onSentBack, documents,
}: Props) {
  const status = base.status
  const may = base.may_edit
  const off = busy || dirty
  const saveFirst = dirty ? 'Save first' : undefined

  // Turning the client link off, Rename, Duplicate and Delete, behind the ⋯ menu (it draws nothing when none applies).
  const items: MoreActionItem<Outcome>[] = []
  if (may && base.share_token) items.push({ key: 'unshare', label: 'Turn the client link off', disabled: off, title: saveFirst })
  if (may && onRename) items.push({ key: 'rename', label: 'Rename…', disabled: busy })
  if (onSalesPerson) items.push({ key: 'owner', label: 'Change sales person…', disabled: off, title: saveFirst })
  if (onDuplicate) items.push({ key: 'duplicate', label: 'Duplicate…', disabled: off, title: saveFirst })
  if (canDelete && onDelete) items.push({ key: 'delete', label: 'Delete…', disabled: busy, danger: true })
  const pick = (k: Outcome) => (k === 'unshare' ? onShare(false) : k === 'rename' ? onRename?.() : k === 'owner' ? onSalesPerson?.() : k === 'duplicate' ? onDuplicate?.() : onDelete?.())

  const logoOn = markOn !== false

  return (
    <section className={s.panel} aria-label="Status, lead and sharing">
      {documents}
      <LeadCard supabase={supabase} base={base} dirty={dirty} onChanged={onChanged} />
      <AskNote supabase={supabase} base={base} me={me} />
      {base.pi && <OrderRow key={`${base.pi.id}:${base.pi.status}`} supabase={supabase} id={id} />}

      <div className={`${s.prow} ${s.pbar}`} role="group" aria-label="Share">
        <span className={s.tileLab}>Share</span>
        <div className={s.prc}>
          <div className={s.pgrp}>
            {dirty
              ? <button type="button" className={s.btn} disabled title="Save first"><Printer size={15} aria-hidden /> Download PDF</button>
              : <Link className={s.btn} href={`/quotations/${id}/print`} target="_blank"><Printer size={15} aria-hidden /> Download PDF</Link>}
            <button type="button" className={s.btn} onClick={onExcel} disabled={dirty || busy || lineCount === 0} title={saveFirst}><FileSpreadsheet size={15} aria-hidden /> Download Excel</button>
            {base.share_token ? (
              <>
                <button type="button" className={s.btn} onClick={onCopy}>{copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />} {copied ? 'Copied' : 'Copy link'}</button>
                {dirty
                  ? <button type="button" className={s.btn} disabled title="Save first"><MessageCircle size={15} aria-hidden /> WhatsApp</button>
                  : <a className={s.btn} href={whatsappLink(phone, waText)} target="_blank" rel="noreferrer"
                    title={`WhatsApp opens with the text ready${phone ? ` for ${phone}` : ''}; you press send. The link shows the version you last sent (before one is sent, the saved copy): after changing prices, use Send as new version below.`}><MessageCircle size={15} aria-hidden /> WhatsApp</a>}
              </>
            ) : may && (
              <button type="button" className={s.btn} disabled={off || lineCount === 0 || status === 'archived'} title={saveFirst ?? 'One link with the pictures and a Save as PDF button; no login. Turning it on marks a draft as Sent.'} onClick={() => onShare(true)}><Link2 size={15} aria-hidden /> Create client link</button>
            )}
          </div>
          {onMark && (
            <label className={s.psw} title={logoOn ? 'Best of Exports strip on each picture' : 'Clean pictures, no strip'}>
              <input type="checkbox" role="switch" id="q-mark" checked={logoOn} onChange={e => onMark(e.target.checked)}
                disabled={busy || !may || status === 'archived' || markOn === undefined || markOn === null} />
              <span>Logo on pictures</span>
            </label>
          )}

          <div className={s.pright}>
            {dirty && may && <span className={s.dirty}>Save first</span>}
            <AskButton supabase={supabase} base={base} me={me} dirty={dirty} onChanged={onChanged} onSentBack={onSentBack} onRename={base.may_edit ? onRename : undefined} />
            {base.pi && <span className={s.leadMeta}>PI draft <b>{base.pi.draft_reference ?? ''}</b> · {base.pi.status.replace(/_/g, ' ')}</span>}
            {base.pi && <Link className={`${s.btn} ${s.btnPrimary} ${s.pnext}`} href={draftDetailHref(base.pi.id)}><FileCheck2 size={15} aria-hidden /> Open the PI draft</Link>}
            <span className={s.pmore}><MoreActionsMenu items={items} onSelect={pick} ariaLabel="More actions" triggerClassName={s.iconBox} /></span>
          </div>
        </div>
      </div>
    </section>
  )
}
