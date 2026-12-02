'use client'

// ── The bank marker: a chip on the list, a panel in the payment window ──────
//
// Drawn only for a holder of finance.reconcile (the page decides; the bank tables
// are closed to everyone else by RLS anyway). An HDFC payment is VERIFIED HERE:
// verify_payment_with_bank matches the credit and verifies in one step, and the
// database refuses it without a credit covering the payment (20270516000000).
// Matching on its own stays a note beside the payment and verifies nothing.
//
// ONE QUESTION: WHICH BANK CREDIT IS THIS PAYMENT? (owner 2026-12-01)
// What Sales entered is the FIRST ROW of the same table as the bank credits, so each
// fact sits under its twin: Date, Name, Account, Amount. Never draw the two sides in
// two differently ordered layouts. One credit that fits and nothing to ask is one
// press. Anything else is picked by hand and then confirmed in words: two credits of
// the amount, another payment the credit fits as well, a far date, a bigger credit.
// Nothing is preselected when more than one credit fits.
//
// Not this one is a note, not a rule (20270517000000): the credit stops being
// suggested for this payment, and the search can still find it.

import { useContext, useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AppLink as Link } from '@/components/ui/AppLink'
import type { SupabaseClient } from '@supabase/supabase-js'
import { formatMoney, paymentModeLabel } from '@/lib/finance/piPaymentView'
import { BANK_ACCOUNT_LABEL, bankLineId, type BankAccountKey } from '@/lib/finance/bankStatement'
import { amountsClose, payerFromNarration } from '@/lib/finance/bankMatching'
import { toPaise } from '@/lib/finance/bankMoney'
import {
  bankMarkSummary, bankVerifyRefusal, candidateDoubts, creditHolderAdvice, fitTags, fitsExactly, isBankAccountMode, loadMatchHistory,
  loadPayerClients, markCandidates, matchState, needsSecondLook, searchBankCredits, searchCandidate,
  type BankCandidate, type BankMark, type BankMarkTone, type BankRival, type FitTag, type MatchEvent, type PayerClient, type SearchCredit,
} from '@/lib/finance/bankMarks'
import { PAYMENT_STATUS_LABEL, creditHref, formatBankDate, paymentHref, rpcMessage } from './bank/bankStatementsModel'
import { DuplicatePanel, useDuplicates, type DuplicatePayment } from './bankDuplicate'
import { mayBeSameMoney, type MergeResult } from '@/lib/finance/paymentDuplicates'
import { BankWindowFootContext, type BankWindowClarify } from './bankWindowBar'

/** What an admin usually means when a payment cannot wait for the next statement. They can change it. */
export const BANK_CHECK_DEFAULT_REASON = 'Seen in the bank app'
export const BANK_CHECK_ACTION = 'Verify, bank check pending'
const REASON_MIN = 3
const REASON_MAX = 200
const MATCH_LABEL = 'Match and verify'
const SEARCH_CAP = 50
/** Sales cannot see the bank, so the question names no credit: only what would settle it. */
const ASK_SALES: BankWindowClarify = {
  label: 'Ask Sales which one',
  note: 'More than one bank credit could be this payment. Please send the UTR, or the name on the account it was paid from.',
}

export function bankMarkText(mark: BankMark): { text: string; tone: BankMarkTone; title: string } {
  const { text, tone } = bankMarkSummary(mark)
  switch (mark.kind) {
    case 'linked':
      return { text, tone, title: mark.complete ? `Matched to the bank credit of ${formatBankDate(mark.links[0].lineDate)}` : 'Only part of this payment is matched to bank credits' }
    case 'suggested': {
      const best = mark.candidates[0]
      return { text, tone, title: `${formatMoney(best.deposit)} credited on ${formatBankDate(best.lineDate)} looks like this payment. Open the payment to match it.` }
    }
    case 'lookalike':
      return { text, tone, title: `The bank credit of ${formatBankDate(mark.lineDate)} is already matched to another payment` }
    case 'none':
      return { text, tone, title: 'The statement covers this date, but no credit fits this payment' }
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

const ICON = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const
const Tick = () => <svg {...ICON} strokeWidth={2.5}><path d="M20 6 9 17l-5-5" /></svg>
const Clock = () => <svg {...ICON}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
const People = () => <svg {...ICON}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8" /><path d="M18.5 14.4a6.5 6.5 0 0 1 3 5.6" /></svg>
const Before = () => <svg {...ICON}><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /><path d="M12 8v4l3 2" /></svg>
const Warn = () => <svg {...ICON}><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /><path d="M12 9v4" /><path d="M12 17h.01" /></svg>
const Round = () => <svg {...ICON}><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" /></svg>
const Info = () => <svg {...ICON}><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><path d="M12 8h.01" /></svg>

/** A tag never speaks by colour alone: the words say it, and the icon repeats the tone. */
function FitIcon({ tag }: { tag: FitTag }) {
  if (tag.key.startsWith('rival')) return <People />
  if (tag.key === 'paid') return <Before />
  if (tag.tone === 'ok') return <Tick />
  if (tag.key === 'date') return <Clock />
  return null
}

const payerOf = (c: { narration: string }) => payerFromNarration(c.narration) ?? c.narration

/** One bank credit, in the columns of the row Sales entered above it. */
function CreditRow({ credit, tags, group, picked, onPick, children }: {
  credit: BankCandidate
  tags: FitTag[]
  /** The radio group's name. */
  group: string
  picked: boolean
  /** Absent while the window is working: the row cannot be picked. */
  onPick?: () => void
  /** What is said under the row once it is picked. */
  children?: ReactNode
}) {
  return (
    <div className={`bank-pick${picked ? ' is-picked' : ''}`}>
      <label className="bank-match-row">
        <input type="radio" name={group} checked={picked} disabled={!onPick} onChange={() => onPick?.()}
          aria-label={`${bankLineId(credit.statementNo)}, ${formatBankDate(credit.lineDate)}, ${payerOf(credit)}, ${formatMoney(credit.remaining)}`} />
        <span className="bank-side bank-side--bank">Bank</span>
        <span><b>{formatBankDate(credit.lineDate)}</b><small>{bankLineId(credit.statementNo)}</small></span>
        <span className="bank-match-name"><b>{payerOf(credit)}</b><small title={credit.narration}>{credit.narration}</small></span>
        <span>{BANK_ACCOUNT_LABEL[credit.account]}</span>
        <span className="bank-match-amount">{formatMoney(credit.remaining)}{toPaise(credit.remaining) !== toPaise(credit.deposit) && <small>left of {formatMoney(credit.deposit)}</small>}</span>
        <span className="bank-fits">
          {tags.map(t => <span key={t.key} className={`bank-fit bank-fit--${t.tone}`}><FitIcon tag={t} />{t.text}</span>)}
        </span>
      </label>
      {children && <div className="bank-match-more">{children}</div>}
    </div>
  )
}

/** Every credit with money left, found by hand. */
function BankSearch({ supabase, payment, dismissed, onPick }: {
  supabase: SupabaseClient
  payment: PanelPayment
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
              <span style={{ minWidth: 0 }}>{payerOf(c)}</span>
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

const historyTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

/** What the bank shows for this payment, and where an HDFC payment is verified. */
export function BankMatchPanel({ supabase, payment, mark, markFailed = false, canVerify, canVerifyUrgent, confirmLabel = 'Match', runsTo = null, onChanged, onReread, onVerified, onMerged, onAccountChanged }: {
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
  /** What the button says when it only matches. */
  confirmLabel?: string
  /** The last day this payment's account has a stored statement for, in words. */
  runsTo?: string | null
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
  const foot = useContext(BankWindowFootContext)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [urgentOpen, setUrgentOpen] = useState(false)
  const [reason, setReason] = useState(BANK_CHECK_DEFAULT_REASON)
  const [chosen, setChosen] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [searching, setSearching] = useState(false)
  const [picked, setPicked] = useState<SearchCredit | null>(null)
  const [different, setDifferent] = useState(false)
  const [history, setHistory] = useState<MatchEvent[]>([])
  const [paidFor, setPaidFor] = useState<Map<string, PayerClient[]>>(new Map())
  const bank = isBankAccountMode(payment.payment_mode)
  // Earlier payments that look like the same money (only for a pending HDFC request). A failed or
  // empty read leaves the panel exactly as it was.
  const dup = useDuplicates(supabase, payment, mark, bank)

  // THE SAME MONEY, OR ONLY THE SAME AMOUNT? A payment in the same name, with no name, with the same
  // UTR or holding the credit is a question to answer first. Another client's payment of the amount
  // is a rival for the credit, named on the row it fits.
  const holderIds = mark?.kind === 'lookalike' ? mark.holders.map(h => h.paymentId) : []
  const lookAlikes = dup.status === 'ready' ? dup.candidates : []
  const sameMoney = dup.status === 'ready' ? lookAlikes.filter(c => mayBeSameMoney(dup.request, c, holderIds)) : []
  const strangers: BankRival[] = dup.status === 'ready'
    ? lookAlikes.filter(c => !mayBeSameMoney(dup.request, c, holderIds)).map(c => ({ paymentId: c.id, humanId: c.humanId, clientName: c.clientName, paymentDate: c.paymentDate }))
    : []
  const need = mark?.kind === 'suggested' || mark?.kind === 'linked' ? mark.remaining : payment.amount
  const withStrangers = (c: BankCandidate): BankCandidate => (!fitsExactly(c) || strangers.length === 0 ? c : {
    ...c, rivals: [...(c.rivals ?? []), ...strangers.filter(s => !(c.rivals ?? []).some(r => r.paymentId === s.paymentId))],
  })
  const suggestions = markCandidates(mark)
  const rows = (picked ? [searchCandidate(payment, need, picked)] : suggestions).map(withStrangers)
  const creditKey = JSON.stringify(rows.map(c => [c.lineId, c.narration]))
  const fits = rows.filter(fitsExactly).length
  // More than one credit fits: nobody can tell from here, so Sales can be asked in one press.
  const tie = !picked && fits > 1

  useEffect(() => {
    if (!bank) return
    let live = true
    loadMatchHistory(supabase, payment.id).then(h => { if (live) setHistory(h) }).catch(() => { if (live) setHistory([]) })
    return () => { live = false }
  }, [supabase, payment.id, bank, mark])

  useEffect(() => {
    const credits = (JSON.parse(creditKey) as [string, string][]).map(([lineId, narration]) => ({ lineId, narration }))
    if (credits.length === 0) return
    let live = true
    // Help beside a credit: without it the rows simply carry one tag fewer.
    loadPayerClients(supabase, credits, payment.id).then(m => { if (live) setPaidFor(m) }).catch(() => undefined)
    return () => { live = false }
  }, [supabase, payment.id, creditKey])

  useEffect(() => {
    if (!foot) return
    foot.setClarify(tie ? ASK_SALES : null)
    return () => foot.setClarify(null)
  }, [foot, tie])

  useEffect(() => {
    if (!foot) return
    foot.setAsking(confirming)
    return () => foot.setAsking(false)
  }, [foot, confirming])

  if (!bank) return null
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

  const covered = mark.kind === 'linked' && mark.complete
  const mayBeDuplicate = mark.kind === 'lookalike' || sameMoney.length > 0
  // The question comes first: until it is answered, no credit is offered for money that may be recorded already.
  const questioning = sameMoney.length > 0 && !different && !covered
  const dismissedLines = mark.dismissed ?? []
  const showSearch = !covered && !picked && (searching || suggestions.length === 0)
  const state = matchState(rows)
  // One credit that fits is ready to press. Several are never chosen for anybody.
  const auto = rows.length === 1 ? rows[0] : fits === 1 ? rows.find(fitsExactly) ?? null : null
  const sel = rows.find(c => c.lineId === chosen) ?? auto
  const covers = !!sel && toPaise(sel.remaining) >= toPaise(need)
  const leftOver = sel ? (toPaise(sel.remaining) - toPaise(need)) / 100 : 0
  const payId = payment.human_payment_id ?? 'this payment'
  const working = busy !== null
  // Another payment for the same money may still be on its way: no match is sent while it is being read.
  const checking = dup.status === 'loading'

  // On a possible second record the sentence is theirs to write: the usual reason
  // says the money was seen, and that is true of a credit already recorded too.
  const openUrgent = () => {
    if (mayBeDuplicate) setReason('')
    setUrgentOpen(true)
  }

  const refused = (message: string | undefined, fallback: string) => {
    setBusy(null)
    setConfirming(false)
    setError(bankVerifyRefusal(message) ?? fallback)
  }

  const link = async (lineId: string) => {
    setBusy(lineId)
    setError(null)
    const { error: err } = await supabase.rpc('link_bank_line_to_payment', { p_line_id: lineId, p_payment_id: payment.id })
    if (err) { refused(err.message, rpcMessage(err, 'That did not match. Try again.')); return }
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
    setChosen(null)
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

  // ── What the pinned bar carries for the match: one button, or one question ──
  const asking = confirming && !!sel && !questioning
  let actions: ReactNode = null
  if (questioning) actions = null
  else if (covered) actions = canVerify ? <button className="boe-btn boe-btn-primary" disabled={working} onClick={() => verify([])}>Verify</button> : null
  else if (rows.length === 0) actions = null
  else if (!sel) {
    actions = <><span className="bank-foot-hint">Pick a credit to continue</span><button className="boe-btn boe-btn-primary" disabled>{canVerify ? MATCH_LABEL : confirmLabel}</button></>
  } else if (!sel.sameAccount) {
    actions = <><span className="bank-foot-hint">Change the account first</span><button className="boe-btn boe-btn-primary" disabled>{canVerify ? MATCH_LABEL : confirmLabel}</button></>
  } else if (!canVerify) {
    actions = <button className="boe-btn boe-btn-ghost" disabled={working} onClick={() => link(sel.lineId)}>{confirmLabel}</button>
  } else if (!covers) {
    actions = <button className="boe-btn boe-btn-ghost" disabled={working} onClick={() => link(sel.lineId)}>Match this part</button>
  } else {
    actions = (
      <>
        {checking && <span className="bank-foot-hint">Checking for other payments…</span>}
        <button className="boe-btn boe-btn-primary" disabled={working || checking}
          onClick={() => { if (needsSecondLook(sel, rows)) setConfirming(true); else void verify([sel.lineId]) }}>{MATCH_LABEL}</button>
      </>
    )
  }

  const question: ReactNode = asking && sel ? (
    <div className="bank-confirm">
      <h3>Match {payId} to {bankLineId(sel.statementNo)}?</h3>
      <ul className="bank-dup-steps">
        <li><Tick /><span>{formatMoney(Math.min(need, sel.remaining))} from <strong>{payerOf(sel)}</strong>, credited on {formatBankDate(sel.lineDate)} in {BANK_ACCOUNT_LABEL[sel.account]}.</span></li>
        <li><Tick /><span>{payId} becomes Verified.</span></li>
        {leftOver > 0 && <li className="is-note"><Info /><span>The other {formatMoney(leftOver)} of this credit stays free for another payment.</span></li>}
        {candidateDoubts(sel).map(d => <li key={d} className="is-note"><Warn /><span>Check first: {d}.</span></li>)}
        {rows.filter(c => c !== sel && fitsExactly(c)).map(c => (
          <li key={c.lineId} className="is-note"><Info /><span>You did not pick {bankLineId(c.statementNo)} ({formatBankDate(c.lineDate)}, {payerOf(c)}). It stays free.</span></li>
        ))}
        {(sel.rivals ?? []).map(r => (
          <li key={r.paymentId} className="is-note"><Warn /><span>{r.humanId ?? 'Another payment'} · {r.clientName?.trim() || 'no client'} fits this credit too, and will still need one.</span></li>
        ))}
      </ul>
      <div className="bank-window-bar">
        <span className="bank-foot-hint">A wrong match can be removed later on Bank Statements.</span>
        <span className="bank-window-gap" />
        <button className="boe-btn boe-btn-ghost" disabled={working} onClick={() => setConfirming(false)}>Back</button>
        <button className="boe-btn boe-btn-primary" disabled={working} onClick={() => verify([sel.lineId])}>Yes, match and verify</button>
      </div>
    </div>
  ) : null

  // In the window both are drawn in its pinned bar; with no window around the match, right here.
  const place = (node: ReactNode, where: 'actions' | 'ask') => {
    if (node === null) return null
    if (!foot) return where === 'actions' ? <div className="bank-compare-actions">{node}</div> : node
    const target = foot[where]
    return target ? createPortal(node, target) : null
  }

  let lead: ReactNode
  if (covered) lead = <><Round /><span><strong>Matched to its bank credit.</strong>{canVerify ? ' Verify it to finish.' : ''}</span></>
  else if (mark.kind === 'uncovered' && rows.length === 0) lead = <><Clock /><span><strong>No bank statement is stored for this date yet.</strong> Upload it on the Bank Statements page.</span></>
  else if (rows.length === 0) lead = <><Clock /><span><strong>Nothing in the bank fits yet.</strong> This payment stays waiting. It cannot be verified without its credit.</span></>
  else if (state === 'one') lead = <><Round /><span><strong>One credit fits.</strong> No other free credit and no other payment has this amount near this date.</span></>
  else if (fits > 1) lead = <><Warn /><span><strong>{fits} credits fit.</strong> Pick the right one{foot ? ', or ask Sales' : ''}.</span></>
  else if (fits === 1) lead = <><Warn /><span><strong>One credit fits, with something to check.</strong> Read the amber notes before you match.</span></>
  else lead = <><Warn /><span><strong>Nothing fits exactly.</strong> The amber notes say what differs.</span></>
  const leadTone = covered || state === 'one' ? 'one' : rows.length === 0 ? 'none' : 'pick'

  return (
    <div className="bank-panel">
      {sameMoney.length > 0 && dup.status === 'ready' && !covered && (questioning ? (
        <DuplicatePanel supabase={supabase} payment={payment} request={dup.request} candidates={sameMoney} mark={mark}
          canMerge={canVerify && !!onMerged} busyElsewhere={working} onMerged={r => onMerged?.(r)} onDifferent={() => setDifferent(true)} />
      ) : (
        <p className="bank-more">You said this is different money from {sameMoney.map(c => c.humanId ?? 'the earlier payment').join(', ')}.{' '}
          <button className="bank-link-button" disabled={working} onClick={() => setDifferent(false)}>Compare again</button></p>
      ))}

      {!questioning && (
        <>
          <div className="bank-ask">
            <h2>Which bank credit is this payment?</h2>
            <p className={`bank-state bank-state--${leadTone}`}>{lead}</p>
          </div>

          {mark.kind === 'linked' && mark.links.map(l => (
            <div key={l.lineId} className="bank-panel-line">
              <strong>{formatMoney(l.amount)}</strong> matched to the bank credit of {formatBankDate(l.lineDate)}
              <div className="fin-sub">{l.narration}</div>
            </div>
          ))}
          {mark.kind === 'linked' && !covered && (
            <p className="fin-muted bank-panel-note">{formatMoney(mark.remaining)} of this payment still needs a bank credit.</p>
          )}
          {mark.kind === 'linked' && mark.otherAccount && (
            <p className="bank-warn" style={{ fontSize: 12, margin: 0 }}>A matched credit is in the other HDFC account, so it does not count. Correct this payment&apos;s account, or unlink that credit on Bank Statements.</p>
          )}

          {!covered && (
            <div className="bank-match" role="radiogroup" aria-label="Bank credits that fit this payment">
              <div className="bank-match-head" aria-hidden="true"><span /><span /><span>Date</span><span>Name</span><span>Account</span><span>Amount</span></div>
              <div className="bank-pick bank-pick--sales">
                <div className="bank-match-row">
                  <span />
                  <span className="bank-side bank-side--sales">Sales entered</span>
                  <span><b>{formatBankDate(payment.payment_date)}</b><small>{payment.human_payment_id ?? ''}</small></span>
                  <span className="bank-match-name"><b>{payment.client_name?.trim() || 'Not identified'}</b><small>{payment.proof_note?.trim() ? `UTR ${payment.proof_note.trim()}` : 'UTR not entered'}</small></span>
                  <span>{paymentModeLabel(payment.payment_mode)}</span>
                  <span className="bank-match-amount">{formatMoney(payment.amount)}{toPaise(need) !== toPaise(payment.amount) && <small>{formatMoney(need)} still needed</small>}</span>
                </div>
              </div>
              {rows.map(c => {
                const isSel = c === sel
                const short = isSel && !covers && amountsClose(need, c.remaining)
                // What the whole payment would be with this credit, beside anything already matched.
                const bankAmount = (toPaise(payment.amount) - toPaise(need) + toPaise(c.remaining)) / 100
                return (
                  <CreditRow key={c.lineId} credit={c} tags={fitTags(payment, c, need, paidFor.get(c.lineId))} group={`credit-${payment.id}`}
                    picked={isSel} onPick={working ? undefined : () => { setChosen(c.lineId); setConfirming(false) }}>
                    {isSel && (
                      <>
                        {covers && leftOver > 0 && <p>This matches {formatMoney(need)}. The other {formatMoney(leftOver)} of this credit stays free for another payment.</p>}
                        {short && <p>If the bank amount is right, edit this payment to {formatMoney(bankAmount)}, then match it.</p>}
                        {!c.sameAccount && <p>This credit is in {BANK_ACCOUNT_LABEL[c.account]}. To use it, {mayMove ? 'change the payment to that account.' : "correct the payment's account first."}</p>}
                        <span className="bank-compare-actions">
                          {!c.sameAccount && mayMove && (
                            <button className="boe-btn boe-btn-ghost" disabled={working} onClick={() => switchAccount(c.account)}>Change this payment to {BANK_ACCOUNT_LABEL[c.account]}</button>
                          )}
                          {picked
                            ? <button className="bank-link-button" disabled={working} onClick={() => { setPicked(null); setChosen(null); setConfirming(false) }}>Back to the results</button>
                            : <button className="bank-link-button" disabled={working} onClick={() => reject(c.lineId)}>Not this one</button>}
                        </span>
                      </>
                    )}
                  </CreditRow>
                )
              })}
            </div>
          )}

          {mark.kind === 'none' && rows.length === 0 && (
            <p className="fin-muted bank-panel-note">{runsTo ? `${runsTo}. ` : ''}If it came as part of a bigger transfer in another name, add the UTR to this payment and it will show here.</p>
          )}

          {mark.kind === 'lookalike' && sameMoney.length === 0 && (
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

          {showSearch && <BankSearch supabase={supabase} payment={payment} dismissed={new Set(dismissedLines.map(d => d.lineId))} onPick={c => { setPicked(c); setChosen(c.lineId); setConfirming(false) }} />}
          {!covered && !picked && suggestions.length > 0 && (
            <p className="bank-more">
              {searching
                ? <button className="bank-link-button" disabled={working} onClick={() => setSearching(false)}>Back to the suggestions</button>
                : <>{suggestions.length > 1 ? 'None of these?' : 'Not this one?'} <button className="bank-link-button" disabled={working} onClick={() => setSearching(true)}>Search the bank statement</button></>}
            </p>
          )}

          {dismissedLines.map(d => (
            <div key={d.lineId} className="bank-dismissed">
              <span>Not this one: <strong>{bankLineId(d.statementNo)}</strong></span>
              <button className="bank-link-button" disabled={working} onClick={() => undoReject(d.lineId)}>Undo</button>
            </div>
          ))}
        </>
      )}

      {error && <div role="alert" className="bank-error">{error}</div>}

      {!questioning && canVerifyUrgent && !covered && ((suggestions.length === 0 && !mayBeDuplicate) || urgentOpen ? (
        <div className="bank-form">
          {mayBeDuplicate && <p className="bank-warn" style={{ fontSize: 12, margin: 0 }}>Only if this is different money. If it is the credit above, verifying here counts the same money twice.</p>}
          <label className="bank-field"><span>Why can this not wait for the statement? *</span>
            <input className="boe-input" value={reason} onChange={e => setReason(e.target.value)} maxLength={REASON_MAX} />
          </label>
          <p className="fin-muted" style={{ fontSize: 12, margin: 0 }}>It counts now. You confirm the match after your next upload.</p>
          <div>
            <button className="boe-btn boe-btn-ghost" disabled={working || reason.trim().length < REASON_MIN} onClick={verifyUrgent}>
              {busy === 'urgent' ? 'Verifying…' : BANK_CHECK_ACTION}
            </button>
          </div>
        </div>
      ) : (
        <div><button className="bank-link-button" disabled={working} onClick={openUrgent}>{mayBeDuplicate ? 'This is different money, and it cannot wait' : 'The money is in the bank but not on a statement yet'}</button></div>
      ))}

      {history.length > 0 && (
        <div className="bank-history">
          <strong>Bank match history</strong>
          {history.map(e => <div key={`${e.at}-${e.text}`}><span>{historyTime(e.at)}</span><span>{e.who ?? 'Somebody'} {e.text}.</span></div>)}
        </div>
      )}

      {asking ? place(question, 'ask') : place(actions, 'actions')}
    </div>
  )
}
