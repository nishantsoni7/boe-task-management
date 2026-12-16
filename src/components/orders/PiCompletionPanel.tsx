'use client'

// ── PI details, and the next steps above them ────────────────────────────────
//
// THE ONE PLACE (owner, 2026-10-30): everything Submit for approval needs sits
// together near the top of the PI Draft page. The left card holds the details —
// Client, Order details, Supporting details — each section with its own status
// and its own editor; the right column holds the payment. For whoever can
// submit, this file's next steps (owner, 2026-12-08) sit first on the page: the
// four steps in order, with the Submit control on the last one. They replaced
// the Submit card that stood beside the payment.
//
// It is presentation only: every field is still saved by the editor and the RPC
// that already owns it, and every requirement it names is one the code and the
// database already enforce (see piCompletion.ts). It decides nothing about
// authority — `canEdit`, `locked` and `submit` come from the page's own answers
// and each RPC re-derives them.

import { Check, ChevronDown, ClipboardCheck, FileText, Lock, Pencil } from 'lucide-react'
import { colors } from '@/lib/tokens'
import { RequiredMark, SectionChip } from './PiFormParts'
import {
  type CompletionFact,
  type CompletionItem,
  type NextStep,
} from '@/lib/orders/piCompletion'

export const COMPLETION_TITLE = 'PI details'
export const COMPLETION_LOCKED_TITLE = 'PI details'
export const COMPLETION_LOCKED_HINT = 'Locked while this PI is with management.'
export const COMPLETION_SUBTITLE = 'Everything Submit for approval needs'
export const COMPLETION_LOCKED_SUBTITLE = 'What Sales submitted'
export const COMPLETION_LOCKED_CHIP = 'Locked while with management'

/**
 * One read-out group (the client) with its single edit control.
 *
 * Each fact is a small label over its value, and the five facts share one row
 * on a wide card (see .pi-client-facts in globals.css), so no value sits a page
 * width away from its label. `chip` is the section's one status — "Complete" or
 * "1 needed" — drawn beside the title.
 */
export function PiCompletionFacts({ title, facts, editLabel, canEdit, locked, onEdit, chip = null, onOpenContact = null }: {
  title: string
  facts: readonly CompletionFact[]
  editLabel: string
  canEdit: boolean
  locked: boolean
  onEdit: () => void
  chip?: React.ReactNode
  /** Opens the client dialog (dial link, billing and shipping parties in full); its name is the page title now. */
  onOpenContact?: (() => void) | null
}) {
  const isAddress = (f: CompletionFact) => f.key === 'billing_address' || f.key === 'shipping_address'
  const details = facts.filter(f => !isAddress(f))
  const addresses = facts.filter(isAddress)
  const fact = (f: CompletionFact) => (
    <div key={f.key} data-fact={f.key} className="pi-client-fact">
      <dt>
        {f.label}
        {f.need === 'submission' && <RequiredMark />}
      </dt>
      <dd data-empty={f.value ? undefined : 'true'} data-required={!f.value && f.need === 'submission' ? 'true' : undefined}>
        {f.value ?? (f.need === 'submission' ? 'Not added yet' : 'Not given')}
      </dd>
    </div>
  )
  return (
    <section aria-label={title} className="pi-client-facts">
      <div className="pi-section-head">
        <h3 className="pi-section-title">{title}</h3>
        {chip}
        {onOpenContact && (
          <button type="button" className="boe-btn boe-btn-ghost pi-section-action" onClick={onOpenContact} aria-haspopup="dialog">
            Contact
          </button>
        )}
        {(canEdit || locked) && (
          <button
            type="button"
            className="boe-btn boe-btn-ghost pi-section-action"
            style={locked ? { opacity: 0.55, cursor: 'not-allowed' } : undefined}
            disabled={locked}
            title={locked ? COMPLETION_LOCKED_HINT : undefined}
            onClick={onEdit}
            aria-haspopup="dialog"
          >
            <Pencil size={12} aria-hidden="true" /> {editLabel}
          </button>
        )}
      </div>
      {/* The client's own details, then the billing address and the shipping
          address. Same five facts, same order, same words. */}
      <div className="pi-client-body" data-count={facts.length}>
        <dl className="pi-client-col pi-client-col--details">{details.map(fact)}</dl>
        {addresses.map(a => <dl key={a.key} className="pi-client-col pi-client-col--address">{fact(a)}</dl>)}
      </div>
    </section>
  )
}

/**
 * THE DETAILS CARD. Header first — the title, one line on what the card is for,
 * and the card's one status — then the grouped sections separated by thin rules.
 *
 *   complete  the viewer can submit: "N needed to submit" or "Ready to submit"
 *   locked    the PI is with management: every section legible, editing muted
 *   read      anybody else: the same sections, read-only, no status
 *
 * The Submit control is NOT here: it is the last of the next steps (PiNextSteps).
 *
 * FOLDED (Phase 2, 2026-12-09): once nothing required is missing, the card can
 * fold to its header and one line naming what it holds (`fold`). The sections are
 * HIDDEN, never unmounted: they read their own data and report some of it back to
 * the page (the order highlight), which the Submit checks use.
 */
export function PiCompletionPanel({ mode, neededCount, groups, fold = null }: {
  mode: 'complete' | 'locked' | 'read'
  /** Items Submit still waits for, from piCompletion's requiredMissing. */
  neededCount: number
  /** The grouped sections: Client, Order details, Supporting details. */
  groups: React.ReactNode
  /** Null where the card never folds (a reviewer, a locked PI, something still needed). */
  fold?: { folded: boolean; summary: string; onToggle: () => void } | null
}) {
  const locked = mode === 'locked'
  const title = locked ? COMPLETION_LOCKED_TITLE : COMPLETION_TITLE
  const Icon = locked ? Lock : mode === 'complete' ? ClipboardCheck : FileText
  return (
    <section
      id="pi-complete-details"
      aria-label={title}
      data-locked={locked ? 'true' : 'false'}
      className="pi-completion"
    >
      <div className="pi-completion-head">
        <Icon size={18} aria-hidden="true" style={{ color: locked ? colors.blue : mode === 'complete' ? colors.brand : colors.secondary }} />
        <h2 className="pi-completion-title">{title}</h2>
        {mode !== 'read' && (
          <span className="pi-completion-subtitle">{locked ? COMPLETION_LOCKED_SUBTITLE : COMPLETION_SUBTITLE}</span>
        )}
        {locked && <SectionChip tone="blue">{COMPLETION_LOCKED_CHIP}</SectionChip>}
        {mode === 'complete' && (neededCount > 0
          ? <SectionChip tone="amber">{neededCount} needed to submit</SectionChip>
          : <SectionChip tone="green">Ready to submit</SectionChip>)}
        {fold && (
          <button type="button" className="boe-btn boe-btn-text pi-completion-fold" aria-expanded={!fold.folded} aria-controls="pi-complete-groups" onClick={fold.onToggle}>
            {fold.folded ? 'Show details' : 'Hide details'}
            <ChevronDown size={15} aria-hidden="true" style={{ transform: fold.folded ? undefined : 'rotate(180deg)' }} />
          </button>
        )}
      </div>
      {fold?.folded && <p className="pi-completion-summary">{fold.summary}</p>}

      <div id="pi-complete-groups" className="pi-completion-groups" hidden={fold?.folded ?? false}>{groups}</div>
    </section>
  )
}

/** Where pressing a step takes the reader; Submit has no section of its own. */
const STEP_SECTION: Record<NextStep['key'], string | null> = {
  pi: '#pi-products',
  details: '#pi-complete-details',
  payment: '.pi-zone-rail',
  submit: null,
}

/**
 * THE NEXT STEPS, first thing on a draft for whoever can submit it (owner,
 * 2026-12-08), drawn as one slim bar (Phase 2, 2026-12-09): the four steps in
 * order, one of them "now", and at the bar's end the page's one solid button,
 * the next step's own. Beside it, quiet, only the two doors nothing else on the
 * page offers: Change PI and Submit with a reason. A later step's own button
 * (Add payment, Fill order details) is in its section, which pressing the step
 * scrolls to. Every button runs a door the page already has.
 */
export function PiNextSteps({ steps, onFix, onAddPayment, onChangePi, submit, disabled, phoneEdit = null }: {
  steps: readonly NextStep[]
  onFix: ((item: CompletionItem) => void) | null
  /** Null when this viewer may not record a payment. */
  onAddPayment: (() => void) | null
  /** A corrected workbook: step 1's control once it is done, and while only a corrected workbook can finish it. Null when this viewer may not change the PI. */
  onChangePi: (() => void) | null
  /** reasonLabel: the below-advance door's words when they are not "Submit with a reason" ("Take back", 20271030000000). */
  submit: { label: string; disabled: boolean; onSubmit: () => void; reasonLabel?: string }
  disabled: boolean
  /** The page's Edit PI button, drawn again in the phone bar, where it shows its words. */
  phoneEdit?: React.ReactNode
}) {
  const action = (step: NextStep): { label: string; run: () => void; off: boolean } | null => {
    if (step.key === 'submit') return step.canSubmit ? { label: step.state === 'now' ? submit.label : submit.reasonLabel ?? 'Submit with a reason', run: submit.onSubmit, off: submit.disabled } : null
    if (step.key === 'pi' && (step.state === 'done' || !step.fix)) return onChangePi ? { label: 'Change PI', run: onChangePi, off: disabled } : null
    if (step.state === 'done') return null
    if (step.key === 'payment') return onAddPayment ? { label: 'Add payment', run: onAddPayment, off: disabled } : null
    const fix = step.fix
    return fix && onFix ? { label: step.key === 'details' ? 'Fill order details' : 'Add it', run: () => onFix(fix), off: disabled } : null
  }
  /** The quiet doors first, the next step's solid one last, at the bar's end. */
  const quiet = steps
    .filter(step => step.state !== 'now' && (step.key === 'pi' || step.key === 'submit'))
    .map(step => action(step))
    .filter(act => act !== null)
  const nowStep = steps.find(step => step.state === 'now')
  const next = nowStep ? action(nowStep) : null
  /** The client lives in the details card; anything else about the PI is its products. */
  const sectionOf = (step: NextStep) =>
    step.key === 'pi' && step.fix?.where === 'client' ? STEP_SECTION.details : STEP_SECTION[step.key]
  const jump = (selector: string) =>
    document.querySelector(selector)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  return (
    <>
    <section aria-label="Next steps" className="pi-stepbar-zone"><div className="pi-stepbar">
      <ol className="pi-steps-list">
        {steps.map((step, i) => {
          const target = sectionOf(step)
          const body = <>
            <span className="pi-step-mark" aria-hidden="true">{step.state === 'done' ? <Check size={13} strokeWidth={3} /> : i + 1}</span>
            <span className="pi-step-words">
              <strong className="pi-step-title">{step.title}</strong>
              <span className="pi-step-text">{step.text}</span>
            </span>
          </>
          return (
            <li key={step.key} className={`pi-step pi-step--${step.state}`} data-step={step.key} aria-current={step.state === 'now' ? 'step' : undefined}>
              {target
                ? <button type="button" className="pi-step-jump" onClick={() => jump(target)}>{body}</button>
                : <span className="pi-step-jump">{body}</span>}
            </li>
          )
        })}
      </ol>
      {(quiet.length > 0 || next) && (
        <div className="pi-stepbar-actions">
          {quiet.map(act => (
            <button key={act.label} type="button" className="boe-btn boe-btn-ghost" disabled={act.off} onClick={act.run}>{act.label}</button>
          ))}
          {next && (
            <button type="button" className="boe-btn boe-btn-primary" disabled={next.off} onClick={next.run}>{next.label}</button>
          )}
        </div>
      )}
    </div></section>
    {/* On a phone only: the same solid button, with Edit PI, in a bar at the bottom of the screen (Phase 4, 2026-12-09). */}
    {(phoneEdit || next) && (
      <div className="pi-phonebar">
        {phoneEdit}
        {next && <button type="button" className="boe-btn boe-btn-primary" disabled={next.off} onClick={next.run}>{next.label}</button>}
      </div>
    )}
    </>
  )
}

/**
 * THE STATUS NOTICE for a PI that is with management: prominent, plain, and with
 * the one route back. Shown to everybody who opens it — a reviewer reads it as
 * "this is locked for its owner", the owner as "ask management to unlock it".
 */
export function PiLockedNotice({ title, body, onRequestChange }: {
  title: string
  body: string
  onRequestChange: (() => void) | null
}) {
  return (
    <div
      role="status"
      data-testid="pi-locked-notice"
      style={{
        display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap',
        border: '1px solid rgba(51,90,134,0.45)', background: colors.brandTint,
        borderRadius: '12px', padding: '12px 16px',
      }}
    >
      <Lock size={18} aria-hidden="true" style={{ color: colors.brand, flexShrink: 0 }} />
      <div style={{ flex: '1 1 260px', minWidth: 0 }}>
        <div style={{ fontSize: '14px', fontWeight: 700, color: colors.primary }}>{title}</div>
        <div style={{ fontSize: '12.5px', color: colors.secondary, lineHeight: 1.5, marginTop: '2px' }}>{body}</div>
      </div>
      {onRequestChange && (
        <button type="button" className="boe-btn boe-btn-primary" onClick={onRequestChange} aria-haspopup="dialog">
          Request change
        </button>
      )}
    </div>
  )
}
