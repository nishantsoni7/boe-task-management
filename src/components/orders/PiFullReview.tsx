'use client'

// ── THE REVISED PI, READ IN FULL, WITH EVERY CHANGE PAINTED ──────────────────
//
// What the approver reads before passing a revision to Operations. A late
// change ("legs in MS") can be impossible once the design is seen, so the
// whole PI is on screen — photo, size, material, customisation, price, header
// facts — not only the lines that moved. A switch shows it three ways:
//   Revised PI (V2)      the PI as proposed, nothing painted
//   Changes highlighted  the proposed PI with each old → new value painted
//   Current PI (V1)      the PI in force
// There is no list of changes beside it, so EVERY change diffPi reports must be
// drawn here (a tick list stood here until 25 Dec 2026).
// Built from diffPi's own answer, so it cannot disagree with the history chips.

import { useState } from 'react'
import { colors } from '@/lib/tokens'
import { formatInr } from '@/lib/pi/previewView'
import { DIFF_FIELD_LABELS, parseAmount, type NormalizedLine, type NormalizedPi, type PiDiff } from '@/lib/orders/piEdit'
import { changedProductCode } from '@/lib/orders/orderProductCodes'

const GREEN = { bg: '#E6F4EC', fg: '#276247' }
const RED = { bg: '#FBE9EC', fg: '#A12438' }
const AMBER = { bg: '#FFF4D6', fg: '#805B0D' }

const money = (n: number | null) => (n === null ? '—' : formatInr(n))

export type PiReviewMode = 'revised' | 'changes' | 'current'

const SPEC_ROWS: { label: 'Size' | 'Material' | 'Customization'; key: 'dimensions' | 'material' | 'customization' }[] = [
  { label: 'Size', key: 'dimensions' }, { label: 'Material', key: 'material' }, { label: 'Customization', key: 'customization' },
]

const paint = (kind: 'old' | 'new'): React.CSSProperties => (kind === 'old'
  ? { background: RED.bg, color: RED.fg, textDecoration: 'line-through', borderRadius: '4px', padding: '1px 5px' }
  : { background: GREEN.bg, color: GREEN.fg, fontWeight: 700, borderRadius: '4px', padding: '1px 5px' })

function Photo({ path, urls }: { path: string | null; urls: Record<string, string> }) {
  const src = path ? urls[path] : null
  return (
    <div style={{ width: 150, height: 110, borderRadius: 8, background: '#F2F4F7', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flex: '0 0 auto' }}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
      ) : <span style={{ fontSize: 11, color: colors.muted }}>{path ? 'Loading photo…' : 'No photo'}</span>}
    </div>
  )
}

/** The approver's own rates, while a revision waits. Absent = the prices can only be read. */
export type PiPricing = {
  editing: boolean
  /** What is typed, by product id. */
  typed: Record<string, string>
  /** What Sales sent, by product id. */
  sent: Record<string, number | null>
  onStart: () => void
  onType: (id: string, value: string) => void
  onReset: () => void
}

export const badPrice = (typed: string | undefined): boolean => typed !== undefined && !((parseAmount(typed) ?? 0) > 0)

function RateInput({ line, pricing }: { line: NormalizedLine; pricing: PiPricing }) {
  const typed = pricing.typed[line.id]
  const sent = pricing.sent[line.id] ?? null
  const bad = badPrice(typed)
  return (
    <>
      <input value={typed ?? (sent === null ? '' : String(sent))} onChange={e => pricing.onType(line.id, e.target.value)} inputMode="decimal"
        aria-label={`Price per piece: ${line.name}`} aria-invalid={bad}
        style={{ width: 110, textAlign: 'right', border: `1px solid ${bad ? RED.fg : colors.border}`, borderRadius: 6, padding: '4px 6px', font: 'inherit', fontWeight: 600 }} />
      {bad ? <span role="alert" style={{ display: 'block', color: RED.fg }}>Enter a price more than 0</span>
        : typed !== undefined && line.rate !== sent && <span style={{ display: 'block', color: colors.muted }}>Sales sent {money(sent)}</span>}
    </>
  )
}

const TAG: Record<string, { text: string; bg: string }> = {
  changed: { text: 'CHANGED', bg: '#B8860B' }, added: { text: 'NEW', bg: '#276247' }, removed: { text: 'REMOVED', bg: '#A12438' },
}

/** Changes the card paints in their own place. Any other one (the fabric, the pictures) gets its own line, so none is lost. */
const PAINTED_IN_PLACE = new Set(['Name', 'Code', 'Size', 'Material', 'Customization', 'Quantity', 'Price', 'Line total', 'Photo'])

function ProductCard({ line, orderCode, other, kind, mode, photoUrls, otherChanges = [], pricing }: {
  line: NormalizedLine
  /** The Order's own code for it (556-BE0001), or why there is none. */
  orderCode: string
  /** The same product in the other version, when it has one. */
  other: NormalizedLine | null
  kind: 'same' | 'changed' | 'added' | 'removed'
  mode: PiReviewMode
  photoUrls: Record<string, string>
  /** Who sends the fabric, and customisation pictures or their notes; the pictures themselves are in the PDF. */
  otherChanges?: PiDiff['changed'][number]['changes']
  pricing?: PiPricing
}) {
  const marked = mode === 'changes' && kind === 'changed' && other
  const differs = (label: string) => !!marked && ((): boolean => {
    switch (label) {
      case 'Size': return other.dimensions !== line.dimensions
      case 'Material': return other.material !== line.material
      case 'Customization': return other.customization !== line.customization
      case 'Quantity': return other.quantity !== line.quantity
      case 'Price': return other.rate !== line.rate
      case 'Line total': return other.total !== line.total
      case 'Name': return other.name !== line.name
      case 'Code': return other.code !== line.code
      default: return false
    }
  })()
  const prev = (label: string) => {
    if (!other) return ''
    return ({ Size: other.dimensions, Material: other.material, Customization: other.customization, Quantity: other.quantity, Price: other.rate === null ? '' : formatInr(other.rate), 'Line total': other.total === null ? '' : formatInr(other.total), Name: other.name, Code: other.code } as Record<string, unknown>)[label] as string
  }
  const val = (label: string, shown: string) => differs(label)
    ? <><span style={paint('old')}>{String(prev(label) || '—')}</span> → <span style={paint('new')}>{shown || '—'}</span></>
    : <>{shown || '—'}</>
  const tag = mode === 'changes' && kind !== 'same' ? TAG[kind] : null
  const edge = mode === 'changes' ? ({ changed: '#B8860B', added: '#276247', removed: '#A12438', same: 'transparent' })[kind] : 'transparent'
  const photoChanged = mode === 'changes' && kind === 'changed' && other && other.photo !== line.photo
  return (
    <div data-card-kind={kind}
      style={{ display: 'grid', gridTemplateColumns: '150px 1fr 190px', gap: 14, padding: '14px 16px', borderTop: `1px solid ${colors.border}`, borderLeft: `4px solid ${edge}`,
        background: mode === 'changes' && kind === 'changed' ? '#FFFDF6' : mode === 'changes' && kind === 'added' ? '#F6FBF8' : mode === 'changes' && kind === 'removed' ? '#FDF6F7' : undefined }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <Photo path={line.photo} urls={photoUrls} />
        {photoChanged && (
          <div style={{ fontSize: 11, color: AMBER.fg }}>Photo changed. Before:
            <div style={{ marginTop: 4, transform: 'scale(.6)', transformOrigin: 'top left', height: 66 }}><Photo path={other.photo} urls={photoUrls} /></div>
          </div>
        )}
      </div>
      <div style={{ minWidth: 0 }}>
        <div className="order-product-code">{orderCode}</div>
        <div style={{ fontSize: 14, fontWeight: 700 }}>{val('Name', line.name)}{' '}
          {tag && <span style={{ fontSize: 10.5, fontWeight: 700, color: '#fff', background: tag.bg, borderRadius: 4, padding: '2px 7px' }}>{tag.text}</span>}
        </div>
        {(line.code || differs('Code')) && <div style={{ fontSize: 12, color: colors.muted }}>Code in the PI: {val('Code', line.code)}</div>}
        <dl style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '2px 10px', margin: '8px 0 0', fontSize: 12.5 }}>
          {SPEC_ROWS.map(r => (
            <div key={r.label} style={{ display: 'contents' }}>
              <dt style={{ color: colors.muted }}>{r.label}</dt>
              <dd style={{ margin: 0, background: differs(r.label) ? AMBER.bg : undefined, borderRadius: 4, padding: differs(r.label) ? '0 4px' : 0 }}>{val(r.label, line[r.key])}</dd>
            </div>
          ))}
          {mode === 'changes' && otherChanges.map(c => (
            <div key={c.label} style={{ display: 'contents' }}>
              <dt style={{ color: colors.muted }}>{c.label}</dt>
              <dd style={{ margin: 0 }}>
                <span style={paint('old')}>{c.before}</span> → <span style={paint('new')}>{c.after}</span>
                {c.before === c.after && ' (reworded or replaced)'}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div style={{ textAlign: 'right', fontSize: 12.5 }}>
        Qty {val('Quantity', line.quantity === null ? '' : String(line.quantity))}<br />
        Rate {pricing?.editing ? <RateInput line={line} pricing={pricing} /> : val('Price', line.rate === null ? '' : formatInr(line.rate))}<br />
        <b style={{ fontSize: 14 }}>{val('Line total', line.total === null ? '' : formatInr(line.total))}</b>
      </div>
    </div>
  )
}

/** Every header fact that has a value in either version; with the changed ones painted when asked. */
function HeaderFacts({ shown, other, mode }: { shown: NormalizedPi; other: NormalizedPi; mode: PiReviewMode }) {
  const keys = Object.keys(DIFF_FIELD_LABELS).filter(k => (shown.fields[k] ?? '') !== '' || (other.fields[k] ?? '') !== '')
  return (
    <div style={{ padding: '12px 16px' }}>
      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '4px 18px', margin: 0, fontSize: 12.5 }}>
        {keys.map(k => {
          const now = shown.fields[k] ?? ''; const was = other.fields[k] ?? ''
          const hit = mode === 'changes' && now !== was
          return (
            <div key={k} style={{ display: 'flex', gap: 8 }}>
              <dt style={{ color: colors.muted, flex: '0 0 130px' }}>{DIFF_FIELD_LABELS[k]}</dt>
              <dd style={{ margin: 0, minWidth: 0 }}>{hit ? <><span style={paint('old')}>{was || '—'}</span> → <span style={paint('new')}>{now || '—'}</span></> : (now || '—')}</dd>
            </div>
          )
        })}
      </dl>
    </div>
  )
}

export function PiFullReview({ current, revised, diff, codes, revisedLabel, photoUrls, pricing }: {
  current: NormalizedPi
  revised: NormalizedPi
  diff: PiDiff
  /** The Order's product codes by line id; null when they could not be read. */
  codes: ReadonlyMap<string, string> | null
  revisedLabel: string
  photoUrls: Record<string, string>
  pricing?: PiPricing
}) {
  const [mode, setMode] = useState<PiReviewMode>('changes')
  const byId = new Map(current.lines.map(l => [l.id, l]))
  const newIds = new Set(diff.added.map(l => l.id))
  const changesById = new Map(diff.changed.map(c => [c.id, c.changes]))
  const kindOf = (l: NormalizedLine) => (newIds.has(l.id) ? 'added' : changesById.has(l.id) ? 'changed' : 'same') as 'added' | 'changed' | 'same'
  const codeOf = (l: NormalizedLine) => changedProductCode(codes, l.id, newIds.has(l.id))
  const shown = mode === 'current' ? current : revised
  const other = mode === 'current' ? revised : current
  const seg = (m: PiReviewMode, text: string) => (
    <button type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className="boe-btn"
      style={{ border: 0, borderRadius: 0, background: mode === m ? '#1F4E8C' : '#fff', color: mode === m ? '#fff' : undefined, fontWeight: 600 }}>{text}</button>
  )
  return (
    <div style={{ border: `1px solid ${colors.border}`, borderRadius: 10, overflow: 'hidden' }} aria-label="Revised PI in full">
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 16px', borderBottom: `1px solid ${colors.border}`, flexWrap: 'wrap' }}>
        <span style={{ color: colors.muted }}>Showing:</span>
        <span role="group" aria-label="View" style={{ display: 'inline-flex', border: `1px solid ${colors.border}`, borderRadius: 8, overflow: 'hidden' }}>
          {seg('revised', `Revised PI (${revisedLabel})`)}{seg('changes', 'Changes highlighted')}{seg('current', 'Current PI (in force)')}
        </span>
        {pricing && mode !== 'current' && (
          <button type="button" className="boe-btn boe-btn-secondary" style={{ marginLeft: 'auto' }}
            onClick={pricing.editing ? pricing.onReset : pricing.onStart}>{pricing.editing ? 'Undo price changes' : 'Edit prices'}</button>
        )}
      </div>
      <HeaderFacts shown={shown} other={other} mode={mode} />
      {mode === 'current'
        ? current.lines.map(l => <ProductCard key={l.id} line={l} orderCode={codeOf(l)} other={null} kind="same" mode={mode} photoUrls={photoUrls} />)
        : <>
            {revised.lines.map(l => <ProductCard key={l.id} line={l} orderCode={codeOf(l)} other={byId.get(l.id) ?? null} kind={kindOf(l)} mode={mode} photoUrls={photoUrls}
              otherChanges={changesById.get(l.id)?.filter(c => !PAINTED_IN_PLACE.has(c.label))} pricing={pricing} />)}
            {mode === 'changes' && diff.removed.map(l => <ProductCard key={l.id} line={l} orderCode={codeOf(l)} other={null} kind="removed" mode={mode} photoUrls={photoUrls} />)}
          </>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 24, fontWeight: 700, padding: '12px 16px', borderTop: `1px solid ${colors.border}`, flexWrap: 'wrap' }}>
        <span>Current grand total {current.grandTotal === null ? 'not recorded' : formatInr(current.grandTotal)}</span>
        <span>{revisedLabel} grand total {revised.grandTotal === null ? 'not recorded' : formatInr(revised.grandTotal)}
          {diff.grandTotalDelta !== null && <span style={{ marginLeft: 6, color: diff.grandTotalDelta > 0 ? GREEN.fg : RED.fg }}>({diff.grandTotalDelta > 0 ? '+' : '−'}{formatInr(Math.abs(diff.grandTotalDelta))})</span>}
        </span>
      </div>
    </div>
  )
}
