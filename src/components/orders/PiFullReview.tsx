'use client'

// ── THE REVISED PI, READ IN FULL, EARLIER BESIDE CHANGED ─────────────────────
//
// What the approver reads before passing a revision to Operations. A late
// change ("legs in MS") can be impossible once the design is seen, so every
// product is on screen, not only the ones that moved. A switch shows it three ways:
//   Revised PI (V7)   the PI as proposed
//   Changes           how the total changed, then each product; what changed in
//                     two columns, earlier on the left and changed on the right
//   Current PI (V2)   the PI in force
// The client's details, dates and terms are not repeated here (owner, 30 Dec
// 2026); one that this revision CHANGES is still shown, or it would be approved
// unseen. There is no list of changes beside it, so EVERY change diffPi reports
// must be drawn here: the rows are diffPi's own.

import { useState } from 'react'
import { colors } from '@/lib/tokens'
import { ownMoney, type MoneyFormat } from '@/lib/pi/usdMoney'
import { PiMoneyProvider, usePiMoney } from './PiMoney'
import { DIFF_FIELD_LABELS, parseAmount, type NormalizedLine, type NormalizedPi, type PiCharge, type PiDiff } from '@/lib/orders/piEdit'
import { changedProductCode } from '@/lib/orders/orderProductCodes'
import styles from './PiFullReview.module.css'

const RED = { fg: '#A12438' }

export type PiReviewMode = 'revised' | 'changes' | 'current'

const SPEC_ROWS: { label: 'Size' | 'Material' | 'Customization'; key: 'dimensions' | 'material' | 'customization' }[] = [
  { label: 'Size', key: 'dimensions' }, { label: 'Material', key: 'material' }, { label: 'Customization', key: 'customization' },
]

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
  const money = usePiMoney()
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

const TAG = { changed: 'Changed', added: 'New', removed: 'Removed', same: 'No change' } as const

type Change = PiDiff['changed'][number]['changes'][number]

const CHANGE_LABELS: Record<string, string> = { Code: 'Code in the PI', Price: 'Price per piece' }
const changeText = (label: string, v: string, money: MoneyFormat) => (v === '' ? '—' : label === 'Price' || label === 'Line total' ? money(Number(v)) : v)

/** Earlier on the left, changed on the right. */
function ChangeTable({ title, rows, currentLabel, revisedLabel }: {
  title: string
  rows: { label: string; was: React.ReactNode; now: React.ReactNode }[]
  currentLabel: string
  revisedLabel: string
}) {
  return (
    <table className={styles.table}>
      <thead><tr><th scope="col" className={styles.label}>{title}</th><th scope="col">Earlier ({currentLabel})</th><th scope="col">Changed ({revisedLabel})</th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.label}><th scope="row">{r.label}</th><td>{r.was}</td><td className={styles.now}>{r.now}</td></tr>)}</tbody>
    </table>
  )
}

function ProductCard({ line, orderCode, other = null, kind, mode, photoUrls, changes = [], currentLabel, revisedLabel, pricing }: {
  line: NormalizedLine
  /** The Order's own code for it (556-BE0001), or why there is none. */
  orderCode: string
  /** The same product in the PI in force, when it has one. */
  other?: NormalizedLine | null
  kind: 'same' | 'changed' | 'added' | 'removed'
  mode: PiReviewMode
  photoUrls: Record<string, string>
  changes?: Change[]
  currentLabel: string
  revisedLabel: string
  pricing?: PiPricing
}) {
  const money = usePiMoney()
  const listed = mode === 'changes' ? changes : []
  // A changed fact is said once, in the two columns; the rest of the card is what stays.
  const stays = (label: string) => !listed.some(c => c.label === label)
  const rows = [...listed].sort((a, b) => Number(b.label === 'Photo') - Number(a.label === 'Photo')).map(c => ({
    label: CHANGE_LABELS[c.label] ?? c.label,
    was: c.label === 'Photo' ? <Photo path={other?.photo ?? null} urls={photoUrls} /> : changeText(c.label, c.before, money),
    now: c.label === 'Photo' ? <Photo path={line.photo} urls={photoUrls} /> : <>{changeText(c.label, c.after, money)}{c.before === c.after && ' (reworded or replaced)'}</>,
  }))
  return (
    <div data-card-kind={kind} className={styles.card}>
      <div className={styles.cardTop}>
        {stays('Photo') && <Photo path={line.photo} urls={photoUrls} />}
        <div className={styles.facts}>
          <div className="order-product-code">{orderCode}</div>
          <div className={styles.name}>{line.name || '—'}{mode === 'changes' && <span className={styles.tag} data-kind={kind}>{TAG[kind]}</span>}</div>
          {line.code && stays('Code') && <div className={styles.quiet}>Code in the PI: {line.code}</div>}
          <dl>
            {SPEC_ROWS.filter(r => stays(r.label)).map(r => <div key={r.label}><dt>{r.label}</dt><dd>{line[r.key] || '—'}</dd></div>)}
          </dl>
        </div>
        <div className={styles.money}>
          {stays('Quantity') && <div>Qty {line.quantity ?? '—'}</div>}
          {(pricing?.editing || stays('Price')) && <div>Rate {pricing?.editing ? <RateInput line={line} pricing={pricing} /> : money(line.rate)}</div>}
          {stays('Line total') && <b>{money(line.total)}</b>}
        </div>
      </div>
      {rows.length > 0 && <ChangeTable title="What changed" rows={rows} currentLabel={currentLabel} revisedLabel={revisedLabel} />}
    </div>
  )
}

/** The figures of the calculation, top to bottom. `always`: said even when this revision leaves it alone. */
const FIGURES: { label: string; always: boolean; read: (pi: NormalizedPi) => { amount: number | null; text?: string } }[] = [
  { label: DIFF_FIELD_LABELS.gross_product_amount, always: true, read: pi => ({ amount: field(pi, 'gross_product_amount') }) },
  // Taken off, so it counts as a minus: the differences add up to the last one.
  { label: DIFF_FIELD_LABELS.discount_amount, always: false, read: pi => { const d = field(pi, 'discount_amount'); return { amount: d === null ? null : 0 - d } } },
  { label: 'Fabric', always: true, read: pi => ({ amount: pi.charges?.fabric.amount ?? null, text: [pi.fields.fabric_responsibility, chargeText(pi.charges?.fabric, ownMoney(pi.usdRate))].filter(Boolean).join(', ') }) },
  { label: 'Packing', always: false, read: pi => ({ amount: pi.charges?.packing.amount ?? null, text: chargeText(pi.charges?.packing, ownMoney(pi.usdRate)) }) },
  { label: 'Transportation', always: false, read: pi => ({ amount: pi.charges?.transportation.amount ?? null, text: chargeText(pi.charges?.transportation, ownMoney(pi.usdRate)) }) },
  { label: DIFF_FIELD_LABELS.total_before_gst, always: true, read: pi => ({ amount: field(pi, 'total_before_gst') }) },
  { label: DIFF_FIELD_LABELS.gst_amount, always: true, read: pi => ({ amount: field(pi, 'gst_amount') }) },
  { label: DIFF_FIELD_LABELS.grand_total, always: true, read: pi => ({ amount: pi.grandTotal }) },
]
const IN_FIGURES = new Set(['gross_product_amount', 'discount_amount', 'fabric_responsibility', 'total_before_gst', 'gst_amount', 'grand_total'])

function field(pi: NormalizedPi, key: string): number | null {
  const v = pi.fields[key] ?? ''
  return v === '' || !Number.isFinite(Number(v)) ? null : Number(v)
}
function chargeText(c: PiCharge | undefined, money: MoneyFormat): string {
  return !c ? '' : c.amount === null ? c.text : money(c.amount)
}

/** How the total is reached; in the changes view, earlier beside changed with the difference. */
function Figures({ current, revised, mode, currentLabel, revisedLabel }: {
  current: NormalizedPi; revised: NormalizedPi; mode: PiReviewMode; currentLabel: string; revisedLabel: string
}) {
  const money = usePiMoney()
  const say = (v: { amount: number | null; text?: string }) => (v.text ?? (v.amount === null ? '' : money(v.amount))) || '—'
  const both = mode === 'changes'
  const rows = FIGURES.map(f => {
    const was = f.read(current), now = f.read(revised)
    // A cost with no figure adds nothing to the total, so it counts as nothing here too.
    const delta = was.amount === null && now.amount === null ? 0 : Math.round(((now.amount ?? 0) - (was.amount ?? 0)) * 100) / 100
    return { ...f, was: say(was), now: say(now), delta }
  }).filter(r => (both ? (r.always || r.was !== r.now) && (r.was !== '—' || r.now !== '—') : (mode === 'current' ? r.was : r.now) !== '—'))
  if (rows.length === 0) return null
  return (
    <table className={`${styles.table} ${styles.figures}`}>
      <thead>
        <tr>
          <th scope="col">{both ? 'How the total changed' : 'How the total is made'}</th>
          {both ? <><th scope="col">Earlier ({currentLabel})</th><th scope="col">Changed ({revisedLabel})</th><th scope="col" className={styles.delta}>Difference</th></>
            : <th scope="col">{mode === 'current' ? currentLabel : revisedLabel}</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map(r => (
          <tr key={r.label}>
            <th scope="row">{r.label}</th>
            {both ? <>
              <td>{r.was}</td><td className={r.was === r.now ? undefined : styles.now}>{r.now}</td>
              <td className={styles.delta}>{r.delta === 0 ? '—' : `${r.delta > 0 ? '+' : '−'}${money(Math.abs(r.delta))}`}</td>
            </> : <td>{mode === 'current' ? r.was : r.now}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function PiFullReview({ current, revised, diff, codes, currentLabel, revisedLabel, photoUrls, pricing }: {
  current: NormalizedPi
  revised: NormalizedPi
  diff: PiDiff
  /** The Order's product codes by line id; null when they could not be read. */
  codes: ReadonlyMap<string, string> | null
  /** The PI in force: "V2", or "in force" when its number is not known. */
  currentLabel: string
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
  const card = { mode, photoUrls, currentLabel, revisedLabel }
  const details = diff.fields.filter(f => !IN_FIGURES.has(f.key))
  const seg = (m: PiReviewMode, text: string) => (
    <button type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className="boe-btn"
      style={{ border: 0, borderRadius: 0, background: mode === m ? '#1F4E8C' : '#fff', color: mode === m ? '#fff' : undefined, fontWeight: 600 }}>{text}</button>
  )
  return (
    <PiMoneyProvider value={ownMoney(diff.usdRate)}>
    <div style={{ border: `1px solid ${colors.border}`, borderRadius: 10, overflow: 'hidden' }} aria-label="Revised PI in full">
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 16px', borderBottom: `1px solid ${colors.border}`, flexWrap: 'wrap' }}>
        <span style={{ color: colors.muted }}>Showing:</span>
        <span role="group" aria-label="View" style={{ display: 'inline-flex', border: `1px solid ${colors.border}`, borderRadius: 8, overflow: 'hidden' }}>
          {seg('revised', `Revised PI (${revisedLabel})`)}{seg('changes', 'Changes')}{seg('current', `Current PI (${currentLabel})`)}
        </span>
        {pricing && mode !== 'current' && (
          <button type="button" className="boe-btn boe-btn-secondary" style={{ marginLeft: 'auto' }}
            onClick={pricing.editing ? pricing.onReset : pricing.onStart}>{pricing.editing ? 'Undo price changes' : 'Edit prices'}</button>
        )}
      </div>
      <div className={styles.summary}>
        <Figures current={current} revised={revised} mode={mode} currentLabel={currentLabel} revisedLabel={revisedLabel} />
        {mode === 'changes' && details.length > 0 && (
          <ChangeTable title="Other details changed" currentLabel={currentLabel} revisedLabel={revisedLabel}
            rows={details.map(f => ({ label: f.label, was: f.before || '—', now: f.after || 'Removed' }))} />
        )}
      </div>
      {mode === 'current'
        ? current.lines.map(l => <ProductCard key={l.id} {...card} line={l} orderCode={codeOf(l)} kind="same" />)
        : <>
            {revised.lines.map(l => <ProductCard key={l.id} {...card} line={l} orderCode={codeOf(l)} other={byId.get(l.id)} kind={kindOf(l)}
              changes={changesById.get(l.id)} pricing={pricing} />)}
            {mode === 'changes' && diff.removed.map(l => <ProductCard key={l.id} {...card} line={l} orderCode={codeOf(l)} kind="removed" />)}
          </>}
    </div>
    </PiMoneyProvider>
  )
}
