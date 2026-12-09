'use client'

// "Where does the lead go now?" (owner, 8 Dec 2026, decision 4). Shown after a PI made from a quotation is deleted while
// its lead is still Converted: the client backed out, or the PI was made by mistake. The quotation is already open
// again (the database did it, 20271003000000). Two answers: back to Negotiation, or Dead with a reason (the quotation is
// then marked Lost with the same reason). "Decide later" leaves the lead in Converted. The mirror of "Client confirmed
// the order?" (ConvertDialog.tsx), drawn with the same pieces.

import { useState } from 'react'
import { DEAD_REASONS, type DeadReason } from '@/lib/salesLeads/board'
import type { BackOutChoice, BackOutContext, BackOutLead } from '@/lib/quotations/backOut'
import { useDialogFocus } from './useDialogFocus'
import s from './leadBoard.module.css'

export function BackOutDialog({ ctx, busy, error, onLater, onMove }: {
  ctx: BackOutContext & { lead: BackOutLead }
  busy: boolean
  error: string
  onLater: () => void
  onMove: (choice: BackOutChoice) => void
}) {
  const ref = useDialogFocus<HTMLDivElement>(() => { if (!busy) onLater() })
  const [to, setTo] = useState<'negotiation' | 'dead'>('negotiation')
  const [reason, setReason] = useState<DeadReason | null>(null)
  const [note, setNote] = useState('')
  const ready = to === 'negotiation' || (!!reason && (reason !== 'other' || note.trim().length >= 3))
  const go = () => { if (ready && !busy) onMove(to === 'negotiation' ? { to } : { to, reason: reason!, note: note.trim() }) }

  return (
    <div className="boe-modal-overlay" role="dialog" aria-modal="true" aria-label="Where does the lead go now?">
      <div ref={ref} className="boe-modal-sheet" style={{ maxWidth: 480 }} tabIndex={-1}>
        <div className="boe-modal-header"><h2 className={s.dialogTitle}>Where does the lead go now?</h2></div>
        <div className="boe-modal-body">
          <div className={s.dialogLead}>
            The PI draft is deleted and <b>{ctx.quoteNo}</b> is open again. <b>{ctx.lead.name}</b> is still marked Converted.
          </div>
          <div className={s.cvList} role="radiogroup" aria-label="Where does the lead go?">
            <label className={`${s.cvQuote} ${to === 'negotiation' ? s.cvQuoteOn : ''}`}>
              <input type="radio" name="back-out-to" checked={to === 'negotiation'} onChange={() => setTo('negotiation')} />
              <span className={s.cvMain}><b>Back to Negotiation</b>The client is still talking. Change the quotation and make the PI again when they confirm.</span>
            </label>
            <label className={`${s.cvQuote} ${to === 'dead' ? s.cvQuoteOn : ''}`}>
              <input type="radio" name="back-out-to" checked={to === 'dead'} onChange={() => setTo('dead')} />
              <span className={s.cvMain}><b>Dead</b>The client is not going ahead. {ctx.quoteNo} is marked Lost with the same reason.</span>
            </label>
          </div>
          {to === 'dead' && (
            <div className={s.reasons} role="radiogroup" aria-label="Why is the lead dead?">
              <span className={s.label}>Why?</span>
              {DEAD_REASONS.map(r => (
                <label key={r.value} className={s.reason}>
                  <input type="radio" name="back-out-reason" checked={reason === r.value} onChange={() => setReason(r.value)} />{r.label}
                </label>
              ))}
              {reason === 'other' && <textarea className={s.input} aria-label="Why" placeholder="Say why" value={note} onChange={e => setNote(e.target.value)} />}
            </div>
          )}
          {error && <p className={s.qErr} role="alert">{error}</p>}
        </div>
        <div className={s.dialogFoot}>
          <button type="button" className="boe-btn boe-btn-secondary" disabled={busy} onClick={onLater}>Decide later</button>
          <button type="button" className="boe-btn boe-btn-primary" disabled={!ready || busy} onClick={go}>
            {busy ? 'Saving…' : to === 'negotiation' ? 'Move to Negotiation' : 'Move to Dead'}
          </button>
        </div>
      </div>
    </div>
  )
}
