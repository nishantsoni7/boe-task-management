'use client'

// ── The bank marker: a chip on the list, a panel in the payment window ──────
//
// Drawn only for a holder of finance.reconcile (the page decides; the bank tables
// are closed to everyone else by RLS anyway). An HDFC payment is VERIFIED HERE:
// verify_payment_with_bank links the credit and verifies in one step, and the
// database refuses it without a credit covering the payment (20270516000000).
// Linking on its own stays a note beside the payment and verifies nothing.
//
// COMPARE, THEN DECIDE. One credit at a time, what Sales entered beside what the bank
// shows. Not this one is a note, not a rule (20270517000000): the credit stops being
// suggested for this payment, and the search can still find it. A credit picked in
// the search gets the same comparison and the same doubts as a suggestion.

import { useState } from 'react'
import { AppLink as Link } from '@/components/ui/AppLink'
import type { SupabaseClient } from '@supabase/supabase-js'
import { formatMoney, paymentModeLabel } from '@/lib/finance/piPaymentView'
import { BANK_ACCOUNT_LABEL, bankLineId, type BankAccountKey } from '@/lib/finance/bankStatement'
import { amountsClose, payerFromNarration } from '@/lib/finance/bankMatching'
import { toPaise } from '@/lib/finance/bankMoney'
import {
  bankMarkSummary, bankVerifyRefusal, candidateDoubts, compareCandidate, creditHolderAdvice, isBankAccountMode, markCandidates,
  nameDiffers, searchBankCredits, searchCandidate,
  type BankCandidate, type BankMark, type BankMarkTone, type SearchCredit,
} from '@/lib/finance/bankMarks'
import { PAYMENT_STATUS_LABEL, creditHref, formatBankDate, paymentHref, rpcMessage } from './bank/bankStatementsModel'
import { DuplicatePanel, useDuplicates, type DuplicatePayment } from './bankDuplicate'
import type { MergeResult } from '@/lib/finance/paymentDuplicates'

/** What an admin usually means when a payment cannot wait for the next statement. They can change it. */
export const BANK_CHECK_DEFAULT_REASON = 'Seen in the bank app'
export const BANK_CHECK_ACTION = 'Verify, bank check pending'
const REASON_MIN = 3
const REASON_MAX = 200
const VERIFY_LABEL = 'Verify and link'
const SEARCH_CAP = 50

export function bankMarkText(mark: BankMark): { text: string; tone: BankMarkTone; title: string } {
  const { text, tone } = bankMarkSummary(mark)
  switch (mark.kind) {
    case 'linked':
      return { text, tone, title: mark.complete ? `Linked to the bank credit of ${formatBankDate(mark.links[0].lineDate)}` : 'Only part of this payment is linked to bank credits' }
    case 'suggested': {
      const best = mark.candidates[0]
      return { text, tone, title: `${formatMoney(best.deposit)} credited on ${formatBankDate(best.lineDate)} looks like this payment. Open the payment to verify it.` }
    }
    case 'lookalike':
      return { text, tone, title: `The bank credit of ${formatBankDate(mark.lineDate)} is already linked to another payment` }
    case 'none':
      return { text, tone, title: 'The statement covers this date, but no credit matches this payment' }
    case 'uncovered':
      return { text, tone, title: 'No bank statement stored for this date yet' }
  }
}

/** The small line under a payment's status in the list. */
export function BankMarkChip({ mark }: { mark: BankMark | undefined }) {
  if (!mark) return null
  const t = bankMarkText(mark)
  return <span className={`bank-mark bank-mark--${t.tone}`} title={t.title}>{t.text}</span>
}

/** A payment's PI is waiting for this decision before it can be approved. */
export function PiWaitingChip() {
  return <span className="bank-mark bank-mark--warn" title="This payment's PI cannot be approved until this payment is decided">PI waiting</span>
}

type PanelPayment = DuplicatePayment

function CreditCard({ payment, credit, remaining, best, canVerify, confirmLabel, busy, onVerify, onLink, onSwitchAccount, onReject, onBack, onSearch }: {
  payment: PanelPayment
  credit: BankCandidate
  /** What this payment still needs covered. */
  remaining: number
  /** The first suggestion, and the only one that may carry the red Verify. */
  best: boolean
  canVerify: boolean
  confirmLabel: string
  busy: boolean
  onVerify: () => void
  onLink: () => void
  /** Move the payment to this credit's HDFC account. Absent where the payment may not be moved. */
  onSwitchAccount?: () => void
  /** Not this one. Absent for a credit picked in the search. */
  onReject?: () => void
  /** Back to the search results, for a credit picked there. */
  onBack?: () => void
  /** Leave the suggestions for the search. */
  onSearch?: () => void
}) {
  const [asking, setAsking] = useState(false)
  const doubts = candidateDoubts(credit)
  const covers = toPaise(credit.remaining) >= toPaise(remaining)
  const sure = doubts.length === 0 && best
  const short = !covers && amountsClose(remaining, credit.remaining)
  // What the whole payment would be with this credit, beside anything already linked.
  const bankAmount = (toPaise(payment.amount) - toPaise(remaining) + toPaise(credit.remaining)) / 100
  // When something does not fit, the safe answer is the easy one.
  const rejectFirst = canVerify && covers && credit.sameAccount && !sure && !asking
  // One transfer can pay for several requests: only this payment's share is linked.
  const leftOver = (toPaise(credit.remaining) - toPaise(remaining)) / 100
  return (
    <div className="bank-compare">
      <table className="bank-compare-table">
        <thead><tr><th scope="col" /><th scope="col">Sales entered</th><th scope="col">Bank statement · {bankLineId(credit.statementNo)}</th><th scope="col" /></tr></thead>
        <tbody>
          {compareCandidate(payment, credit, remaining).map(r => (
            <tr key={r.label} className={r.tone === 'differs' ? 'is-differs' : undefined}>
              <th scope="row">{r.label}</th>
              <td>{r.request}</td>
              <td>{r.bank}</td>
              <td className={`is-${r.tone}`}>{r.verdict}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="fin-sub" title={credit.narration}>{credit.narration}</div>
      {doubts.length > 0 && <p className="bank-warn" style={{ fontSize: 13, margin: 0 }}><strong>Check first:</strong> {doubts.join(' and ')}.</p>}
      {nameDiffers(credit, payment.client_name) && <p className="fin-muted" style={{ fontSize: 13, margin: 0 }}>The name is different. That is normal when the client&apos;s company pays.</p>}
      {leftOver > 0 && <p className="fin-muted" style={{ fontSize: 13, margin: 0 }}>This links {formatMoney(remaining)}. The other {formatMoney(leftOver)} of this credit stays free for another payment.</p>}
      {short && <p className="fin-muted" style={{ fontSize: 12, margin: 0 }}>If the bank amount is right, edit this payment to {formatMoney(bankAmount)}, then verify it.</p>}
      {!credit.sameAccount && <p className="fin-muted" style={{ fontSize: 12, margin: 0 }}>This credit is in {BANK_ACCOUNT_LABEL[credit.account]}. To use it, {onSwitchAccount ? 'change the payment to that account.' : "correct the payment's account first."}</p>}
      <div className="bank-compare-actions">
        {!credit.sameAccount && onSwitchAccount && (
          <button className="boe-btn boe-btn-ghost" disabled={busy} onClick={onSwitchAccount}>Change this payment to {BANK_ACCOUNT_LABEL[credit.account]}</button>
        )}
        {credit.sameAccount && (
          !canVerify ? (
            <button className="boe-btn boe-btn-ghost" disabled={busy} onClick={onLink}>{confirmLabel}</button>
          ) : !covers ? (
            <button className="boe-btn boe-btn-ghost" disabled={busy} onClick={onLink}>Link this part</button>
          ) : asking ? (
            <>
              <button className="boe-btn boe-btn-ghost" disabled={busy} onClick={() => setAsking(false)}>Keep it waiting</button>
              <button className="boe-btn boe-btn-ghost" disabled={busy} onClick={onVerify}>Yes, verify with this credit</button>
            </>
          ) : sure ? (
            <button className="boe-btn boe-btn-primary" disabled={busy} onClick={onVerify}>{VERIFY_LABEL}</button>
          ) : null
        )}
        {onReject && <button className={`boe-btn ${rejectFirst ? 'boe-btn-primary' : 'boe-btn-ghost'}`} disabled={busy} onClick={onReject}>Not this one</button>}
        {onBack && <button className="boe-btn boe-btn-ghost" disabled={busy} onClick={onBack}>Back to the results</button>}
        {rejectFirst && <button className="boe-btn boe-btn-ghost" disabled={busy} onClick={() => setAsking(true)}>Use this one anyway</button>}
        {onSearch && <button className="bank-link-button bank-compare-search" disabled={busy} onClick={onSearch}>Search the bank statement</button>}
      </div>
    </div>
  )
}

/** Every credit with money left, found by hand, beside what Sales entered. */
function BankSearch({ supabase, payment, need, dismissed, onPick }: {
  supabase: SupabaseClient
  payment: PanelPayment
  need: number
  /** Credits answered Not this one, marked in the results. */
  dismissed: Set<string>
  onPick: (credit: SearchCredit) => void
}) {
  const [text, setText] = useState('')
  const [found, setFound] = useState<SearchCredit[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const run = async () => {
    setBusy(true)
    setFailed(false)
    try {
      setFound(await searchBankCredits(supabase, text.trim()))
    } catch {
      setFound(null)
      setFailed(true)
    }
    setBusy(false)
  }

  return (
    <div className="bank-search">
      <div className="bank-search-side">
        {need !== payment.amount && <span><small>Still needed</small>{formatMoney(need)}</span>}
        <span><small>Date</small>{formatBankDate(payment.payment_date)}</span>
        <span><small>Account</small>{paymentModeLabel(payment.payment_mode)}</span>
        <span><small>UTR</small>{payment.proof_note ?? 'Not entered'}</span>
      </div>
      <div className="bank-search-main">
        <label className="bank-field"><span>Search the bank statement</span>
          <span className="bank-search-box">
            <input className="boe-input" value={text} placeholder="Bank Statements ID, name, amount, UTR or date" onChange={e => setText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && text.trim().length >= 2) { e.preventDefault(); void run() } }} />
            <button className="boe-btn boe-btn-ghost" disabled={busy || text.trim().length < 2} onClick={run}>{busy ? 'Searching…' : 'Search'}</button>
          </span>
        </label>
        <p className="fin-muted" style={{ fontSize: 12, margin: 0 }}>Only credits with money not matched yet, in both HDFC accounts.</p>
        {failed && <div role="alert" className="bank-error">The bank statement could not be searched. Try again.</div>}
        {found?.length === 0 && <p className="fin-muted bank-panel-note">No credit with money left fits that.</p>}
        {found && found.length > 0 && (
          <div className="bank-others">
            {found.map(c => (
              <div key={c.lineId} className={`bank-result${c.account === payment.payment_mode ? '' : ' is-other'}`}>
                <strong>{bankLineId(c.statementNo)}</strong>
                <span>{formatBankDate(c.lineDate)}</span>
                <span>{BANK_ACCOUNT_LABEL[c.account]}</span>
                <span style={{ minWidth: 0 }}>{payerFromNarration(c.narration) ?? c.narration}</span>
                <strong>{formatMoney(c.remaining)}</strong>
                {dismissed.has(c.lineId) && <span className="fin-muted">Not this one earlier</span>}
                <button className="boe-btn boe-btn-ghost" onClick={() => onPick(c)}>Compare</button>
              </div>
            ))}
            {found.length >= SEARCH_CAP && <p className="fin-muted bank-panel-note">Showing the newest {SEARCH_CAP}. Narrow the search to see older credits.</p>}
          </div>
        )}
      </div>
    </div>
  )
}

/** What the bank shows for this payment, and where an HDFC payment is verified. */
export function BankMatchPanel({ supabase, payment, mark, markFailed = false, canVerify, canVerifyUrgent, confirmLabel = 'Link', onChanged, onReread, onVerified, onMerged, onAccountChanged }: {
  supabase: SupabaseClient
  payment: PanelPayment
  /** Undefined while it is being read. */
  mark: BankMark | undefined
  /** The read failed: nobody can tell from this what the bank shows. */
  markFailed?: boolean
  /** May verify: finance.approve, pending, and not their own unless they may verify their own. */
  canVerify: boolean
  /** An active admin, on a pending HDFC payment: may verify before the credit is seen. */
  canVerifyUrgent: boolean
  /** What the button on a card says when it only links. */
  confirmLabel?: string
  onChanged: () => void
  /** Read the marks again, keeping this window where it is. Defaults to onChanged. */
  onReread?: () => void
  onVerified: () => void
  /**
   * A pending request was merged into the payment already confirmed (merge_payment_request).
   * Absent where merging is not offered (the Bank check pending list, whose payments are verified).
   */
  onMerged?: (result: MergeResult) => void
  /**
   * The payment was moved to the other HDFC account (switch_payment_bank_account). The page puts the
   * new account on its copy of the payment, which reads the bank again. Absent where the payment
   * may not be moved (the Bank check pending list, whose payments are already verified): no button.
   */
  onAccountChanged?: (account: BankAccountKey) => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [urgentOpen, setUrgentOpen] = useState(false)
  const [reason, setReason] = useState(BANK_CHECK_DEFAULT_REASON)
  const [focusId, setFocusId] = useState<string | null>(null)
  const [searching, setSearching] = useState(false)
  const [picked, setPicked] = useState<SearchCredit | null>(null)
  // Earlier payments that look like the same money (only for a pending HDFC request). A failed or
  // empty read leaves the panel exactly as it was.
  const dup = useDuplicates(supabase, payment, mark, isBankAccountMode(payment.payment_mode))
  if (!isBankAccountMode(payment.payment_mode)) return null
  if (!mark) {
    return (
      <div className="bank-panel">
        <div className="bank-panel-title">Bank statement</div>
        {markFailed
          ? <div role="alert" className="bank-error">The bank statement could not be read, so this payment cannot be checked yet. Close this window and open it again.</div>
          : <p className="fin-muted bank-panel-note">Reading the bank statement…</p>}
      </div>
    )
  }

  const candidates = markCandidates(mark)
  const remaining = mark.kind === 'suggested' || mark.kind === 'linked' ? mark.remaining : 0
  const fits = candidates.filter(c => c.amountExact).length
  const covered = mark.kind === 'linked' && mark.complete
  // A payment already confirmed that looks like this request, found by its details or by the credit it holds.
  const hasDuplicate = dup.status === 'ready' && dup.candidates.length > 0
  const mayBeDuplicate = mark.kind === 'lookalike' || hasDuplicate
  const need = mark.kind === 'suggested' || mark.kind === 'linked' ? mark.remaining : payment.amount
  const focused = candidates.find(c => c.lineId === focusId) ?? candidates[0]
  const others = candidates.filter(c => c !== focused)
  const position = focused ? candidates.indexOf(focused) + 1 : 0
  const dismissedLines = mark.dismissed ?? []
  // With a duplicate on screen the search waits behind a link: the comparison is the decision.
  const showSearch = !covered && (searching || (candidates.length === 0 && !hasDuplicate))

  // On a possible second record the sentence is theirs to write: the usual reason
  // says the money was seen, and that is true of a credit already recorded too.
  const openUrgent = () => {
    if (mayBeDuplicate) setReason('')
    setUrgentOpen(true)
  }

  const refused = (message: string | undefined, fallback: string) => {
    setBusy(null)
    setError(bankVerifyRefusal(message) ?? fallback)
  }

  const link = async (lineId: string) => {
    setBusy(lineId)
    setError(null)
    const { error: err } = await supabase.rpc('link_bank_line_to_payment', { p_line_id: lineId, p_payment_id: payment.id })
    if (err) { refused(err.message, rpcMessage(err, 'That did not link. Try again.')); return }
    setBusy(null)
    onChanged()
  }

  const verify = async (lineIds: string[]) => {
    setBusy(lineIds[0] ?? 'verify')
    setError(null)
    const { error: err } = await supabase.rpc('verify_payment_with_bank', { p_payment_id: payment.id, p_line_ids: lineIds })
    if (err) { refused(err.message, 'The payment could not be verified. Try again.'); return }
    onVerified()
  }

  const reread = onReread ?? onChanged

  const reject = async (lineId: string) => {
    setBusy(lineId)
    setError(null)
    const { error: err } = await supabase.rpc('dismiss_bank_match', { p_payment_id: payment.id, p_line_id: lineId })
    if (err) { refused(err.message, 'That did not save. Try again.'); return }
    setBusy(null)
    setFocusId(null)
    reread()
  }

  const undoReject = async (lineId: string) => {
    setBusy(lineId)
    setError(null)
    const { error: err } = await supabase.rpc('restore_bank_match', { p_payment_id: payment.id, p_line_id: lineId })
    if (err) { refused(err.message, 'That did not save. Try again.'); return }
    setBusy(null)
    reread()
  }

  // Only the person who may decide this payment moves it; the database asks for the same.
  const switchAccount = async (account: BankAccountKey) => {
    setBusy(account)
    setError(null)
    const { error: err } = await supabase.rpc('switch_payment_bank_account', { p_payment_id: payment.id, p_account: account })
    if (err) { refused(err.message, 'The account could not be changed. Try again.'); return }
    setBusy(null)
    onAccountChanged?.(account)
  }
  const mayMove = canVerify && !!onAccountChanged

  const verifyUrgent = async () => {
    setBusy('urgent')
    setError(null)
    const { error: err } = await supabase.rpc('verify_payment_bank_check_pending', { p_payment_id: payment.id, p_reason: reason.trim() })
    if (err) { refused(err.message, 'The payment could not be verified. Try again.'); return }
    onVerified()
  }

  return (
    <div className="bank-panel">
      {dup.status === 'ready' && dup.candidates.length > 0 && (
        <DuplicatePanel supabase={supabase} payment={payment} request={dup.request} candidates={dup.candidates} mark={mark}
          canMerge={canVerify && !!onMerged} busyElsewhere={busy !== null} onMerged={r => onMerged?.(r)} />
      )}

      {!picked && !searching && candidates.length > 1 && (
        <div className="bank-panel-head">
          <span className="fin-muted" style={{ fontSize: 13 }}>{fits > 1 ? 'More than one credit fits this payment. Compare them and pick the right one.' : ''}</span>
          <span className="fin-muted" style={{ fontSize: 13 }}>Suggestion {position} of {candidates.length}</span>
        </div>
      )}

      {mark.kind === 'linked' && mark.links.map(l => (
        <div key={l.lineId} className="bank-panel-line">
          <strong>{formatMoney(l.amount)}</strong> linked to the bank credit of {formatBankDate(l.lineDate)}
          <div className="fin-sub">{l.narration}</div>
        </div>
      ))}
      {mark.kind === 'linked' && !covered && (
        <p className="fin-muted bank-panel-note">{formatMoney(mark.remaining)} of this payment still needs a bank credit.</p>
      )}
      {mark.kind === 'linked' && mark.otherAccount && (
        <p className="bank-warn" style={{ fontSize: 12, margin: 0 }}>A linked credit is in the other HDFC account, so it does not count. Correct this payment&apos;s account, or unlink that credit on Bank Statements.</p>
      )}
      {covered && canVerify && (
        <div><button className="boe-btn boe-btn-primary" disabled={busy !== null} onClick={() => verify([])}>Verify</button></div>
      )}

      {picked ? (
        <CreditCard key={picked.lineId} payment={payment} credit={searchCandidate(payment, need, picked)} remaining={need} best canVerify={canVerify}
          confirmLabel={confirmLabel} busy={busy !== null} onVerify={() => verify([picked.lineId])} onLink={() => link(picked.lineId)}
          onSwitchAccount={mayMove ? () => switchAccount(picked.account) : undefined} onBack={() => setPicked(null)} />
      ) : focused && !searching && (
        <>
          <CreditCard key={focused.lineId} payment={payment} credit={focused} remaining={remaining} best={focused === candidates[0]} canVerify={canVerify}
            confirmLabel={confirmLabel} busy={busy !== null} onVerify={() => verify([focused.lineId])} onLink={() => link(focused.lineId)}
            onSwitchAccount={mayMove ? () => switchAccount(focused.account) : undefined}
            onReject={() => reject(focused.lineId)} onSearch={() => setSearching(true)} />
          {others.length > 0 && (
            <div className="bank-others">
              <strong style={{ fontSize: 13, paddingBottom: 6 }}>Also possible</strong>
              {others.map(c => (
                <div key={c.lineId} className="bank-other-row">
                  <strong>{bankLineId(c.statementNo)}</strong>
                  <span>{formatBankDate(c.lineDate)}</span>
                  <span>{payerFromNarration(c.narration) ?? c.narration}</span>
                  <strong>{formatMoney(c.remaining)}</strong>
                  <button className="boe-btn boe-btn-ghost" disabled={busy !== null} onClick={() => setFocusId(c.lineId)}>Compare</button>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {mark.kind === 'lookalike' && !hasDuplicate && (
        <div className="bank-twin">
          <p className="bank-panel-lead"><strong>May be a duplicate.</strong> {formatMoney(mark.deposit)} credited on {formatBankDate(mark.lineDate)} is already on another payment.</p>
          {mark.holders.map(h => (
            <div key={h.paymentId} className="bank-twin-holder">
              <strong>{h.humanId ?? 'Payment'}</strong> · {h.clientName || 'Suspense payment (no client)'} · {PAYMENT_STATUS_LABEL[h.status] ?? h.status}
            </div>
          ))}
          <div className="fin-sub" title={mark.narration}>{mark.narration}</div>
          <p className="fin-muted bank-panel-note">{creditHolderAdvice(mark.holders, payment.client_name)}</p>
          <div className="bank-compare-actions">
            {mark.holders.map(h => <Link key={h.paymentId} className="boe-btn boe-btn-ghost" href={paymentHref(h.paymentId, h.status)} target="_blank">Open payment</Link>)}
            <Link className="boe-btn boe-btn-ghost" href={creditHref(mark.lineId, mark.lineDate)} target="_blank">Open this credit</Link>
          </div>
        </div>
      )}
      {mark.kind === 'none' && <p className="bank-panel-lead"><strong>No bank credit matches this payment.</strong> <span className="fin-muted">If it came as part of a bigger transfer in another name, add the UTR to this payment and it will show here.</span></p>}
      {mark.kind === 'uncovered' && <p className="bank-panel-lead"><strong>No bank statement is stored for this date yet.</strong> <span className="fin-muted">Upload it on the Bank Statements page.</span></p>}

      {!picked && showSearch && (
        <BankSearch supabase={supabase} payment={payment} need={need} dismissed={new Set(dismissedLines.map(d => d.lineId))} onPick={setPicked} />
      )}
      {!picked && searching && (candidates.length > 0 || hasDuplicate) && (
        <div><button className="bank-link-button" disabled={busy !== null} onClick={() => setSearching(false)}>{candidates.length > 0 ? 'Back to the suggestions' : 'Close the search'}</button></div>
      )}
      {!picked && !searching && !covered && hasDuplicate && candidates.length === 0 && (
        <div><button className="bank-link-button" disabled={busy !== null} onClick={() => setSearching(true)}>Look for a different credit</button></div>
      )}

      {dismissedLines.map(d => (
        <div key={d.lineId} className="bank-dismissed">
          <span>Not this one: <strong>{bankLineId(d.statementNo)}</strong></span>
          <button className="bank-link-button" disabled={busy !== null} onClick={() => undoReject(d.lineId)}>Undo</button>
        </div>
      ))}

      {error && <div role="alert" className="bank-error">{error}</div>}

      {canVerifyUrgent && !covered && ((candidates.length === 0 && !mayBeDuplicate) || urgentOpen ? (
        <div className="bank-form">
          {mayBeDuplicate && <p className="bank-warn" style={{ fontSize: 12, margin: 0 }}>Only if this is different money. If it is the credit above, verifying here counts the same money twice.</p>}
          <label className="bank-field"><span>Why can this not wait for the statement? *</span>
            <input className="boe-input" value={reason} onChange={e => setReason(e.target.value)} maxLength={REASON_MAX} />
          </label>
          <p className="fin-muted" style={{ fontSize: 12, margin: 0 }}>It counts now. You confirm the match after your next upload.</p>
          <div>
            <button className="boe-btn boe-btn-ghost" disabled={busy !== null || reason.trim().length < REASON_MIN} onClick={verifyUrgent}>
              {busy === 'urgent' ? 'Verifying…' : BANK_CHECK_ACTION}
            </button>
          </div>
        </div>
      ) : (
        <div><button className="bank-link-button" disabled={busy !== null} onClick={openUrgent}>{mayBeDuplicate ? 'This is different money, and it cannot wait' : 'The money is in the bank but not on a statement yet'}</button></div>
      ))}
    </div>
  )
}
