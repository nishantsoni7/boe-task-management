'use client'

// The products of an old order: the columns of a Confirmed Order's product list (Product Code, Image, Product, Qty,
// Dimensions, Material, Customization, Cost / piece, Line total), then the totals. A quotation's Excel (the orders that
// were never a PI) uses the same card with a Description column and "Unit price". ONE fixed-layout table whose columns
// each have a width; on a phone it becomes cards. The list was read from the Excel once and saved (16 Dec 2026), so this
// only loads it; choosing another Excel saves that one. PiSheetCard is the drawing alone, so a test needs no fetch.

import { useEffect, useState } from 'react'
import { PhoneTableCards } from '@/components/ui/PhoneTableCards'
import { sheetMoney, type PiSheetLine, type PiSheetReply, type PiSheetView } from '@/lib/orders/clickupPiSheet'
import { whenIst, type DraftOrder } from '@/lib/orders/clickupDrafts'
import { callDrafts } from './callDrafts'
import styles from './clickupDrafts.module.css'

const CURRENCY_WORDS = { USD: 'US dollars', EUR: 'euros', AED: 'UAE dirhams' } as const

const money = (n: number | null, currency?: PiSheetView['currency']) => (n === null ? '—' : sheetMoney(n, currency))

type Column = { key: 'code' | 'image' | 'product' | 'qty' | 'size' | 'material' | 'notes' | 'rate' | 'total'; label: string; width: number; num?: boolean }

/** Percent of the table, 100 in all; a column with nothing in it (Notes, Customization) is left out and its share goes to the text columns. */
function columnsFor(isQuotation: boolean, withNotes: boolean): Column[] {
  if (isQuotation) {
    return [
      { key: 'code', label: 'Product Code', width: 9 },
      { key: 'image', label: 'Image', width: withNotes ? 9 : 10 },
      { key: 'product', label: 'Product', width: withNotes ? 17 : 20 },
      { key: 'qty', label: 'Qty', width: 6, num: true },
      { key: 'size', label: 'Description', width: withNotes ? 25 : 32 },
      ...(withNotes ? [{ key: 'notes' as const, label: 'Notes', width: 12 }] : []),
      { key: 'rate', label: 'Unit price', width: withNotes ? 10 : 11, num: true },
      { key: 'total', label: 'Line total', width: 12, num: true },
    ]
  }
  return [
    { key: 'code', label: 'Product Code', width: 9 },
    { key: 'image', label: 'Image', width: withNotes ? 9 : 10 },
    { key: 'product', label: 'Product', width: withNotes ? 14 : 19 },
    { key: 'qty', label: 'Qty', width: withNotes ? 5 : 6, num: true },
    { key: 'size', label: 'Dimensions', width: withNotes ? 13 : 16 },
    { key: 'material', label: 'Material', width: withNotes ? 14 : 18 },
    ...(withNotes ? [{ key: 'notes' as const, label: 'Customization', width: 16 }] : []),
    { key: 'rate', label: 'Cost / piece', width: withNotes ? 9 : 10, num: true },
    { key: 'total', label: 'Line total', width: withNotes ? 11 : 12, num: true },
  ]
}

function Cell({ col, line, currency }: { col: Column['key']; line: PiSheetLine; currency?: PiSheetView['currency'] }) {
  switch (col) {
    case 'code': return <span className={styles.prodCode}>{line.code ?? '—'}</span>
    case 'image':
      // eslint-disable-next-line @next/next/no-img-element -- a signed link to a small stored picture; next/image would only add a loader hop
      return line.picture ? <img className={styles.thumb} src={line.picture} alt={line.name ?? 'Product'} loading="lazy" /> : <span className={styles.noPic}>No picture</span>
    case 'product': return <span className={styles.prodName}>{line.name ?? '—'}</span>
    case 'qty': return <>{line.quantity ?? '—'}</>
    case 'size': return <>{line.size ?? '—'}</>
    case 'material': return <>{line.material ?? '—'}</>
    case 'notes': return <>{line.customization ?? '—'}</>
    case 'rate': return <>{money(line.rate, currency)}</>
    case 'total': return <>{money(line.total, currency)}</>
  }
}

export function PiSheetCard({ reply, onPick, saving = false }: { reply: PiSheetReply; onPick?: (fileId: string) => void; saving?: boolean }) {
  const { sheet, files, current } = reply
  const isQuotation = sheet?.kind === 'quotation'
  const heading = isQuotation ? 'Quotation' : 'PI sheet'
  const party = (title: string, p: PiSheetView['billTo']) =>
    p.name || p.phone || p.address ? (
      <div className={styles.partyBlock}>
        <dt>{title}</dt>
        <dd>{[p.name, p.phone, p.address].filter(Boolean).join('\n')}</dd>
      </div>
    ) : null
  const columns = sheet ? columnsFor(isQuotation, sheet.lines.some(l => l.customization)) : []

  return (
    <section className={styles.card} aria-label={heading}>
      <h3 className={styles.cardTitle}>{heading}</h3>
      {files.length > 1 && (
        <label className={styles.meta}>
          Excel{' '}
          <select className={styles.pick} value={current ?? ''} disabled={saving} onChange={e => onPick?.(e.target.value)}>
            {current === null && <option value="">Choose an Excel</option>}
            {files.map(f => <option key={f.id} value={f.id}>{f.name} · {whenIst(f.uploaded_at)}</option>)}
          </select>
        </label>
      )}
      {saving && <p className="opp-note" role="status">Reading that Excel and saving its products…</p>}
      {reply.state === 'waiting' && <p className="opp-note">The products of this order are still being saved. Please look again in a few minutes.</p>}
      {reply.state === 'not_read' && <p className="opp-note">Products not read. {reply.reason ?? 'This Excel could not be read as a PI.'} The Excel is under Files below.</p>}
      {reply.state === 'no_excel' && <p className="opp-note">{reply.reason ?? 'No Excel file was attached to this order in ClickUp.'}</p>}
      {sheet && (
        <>
          <p className={styles.meta}>
            {[sheet.title, sheet.piNo && `${isQuotation ? 'Ref' : 'PI'} ${sheet.piNo}`, sheet.date, sheet.salesperson && `by ${sheet.salesperson}`].filter(Boolean).join(' · ')}
            {files.length === 1 ? ` · read from ${files[0].name}` : ''}
          </p>
          {isQuotation && (
            <p className="opp-note">This is the quotation sheet, not a PI. The totals are as printed on the sheet.</p>
          )}
          {sheet.currency && (
            <p className="opp-note">Prices on this sheet are in {CURRENCY_WORDS[sheet.currency]}, not rupees.</p>
          )}
          {sheet.problems.length > 0 && (
            <div className="opp-warn" role="alert">
              Check the Excel: it could not be read fully.
              <ul className={styles.checklist}>{sheet.problems.map(p => <li key={p}>{p}</li>)}</ul>
            </div>
          )}
          {(sheet.billTo.name || sheet.billTo.address || sheet.shipTo.name || sheet.shipTo.address) && (
            <dl className={styles.parties}>{party(isQuotation ? 'Client' : 'Bill to', sheet.billTo)}{party('Ship to', sheet.shipTo)}</dl>
          )}
          <div className="fin-table-wrap">
            <PhoneTableCards>
              <table className={`fin-table ${styles.sheetTable}`}>
                <colgroup>{columns.map(c => <col key={c.key} style={{ width: `${c.width}%` }} />)}</colgroup>
                <thead>
                  <tr>{columns.map(c => <th key={c.key} className={c.num ? 'fin-num' : undefined}>{c.label}</th>)}</tr>
                </thead>
                <tbody>
                  {sheet.lines.map(l => (
                    <tr key={l.row}>
                      {columns.map(c => (
                        <td key={c.key} className={[c.num ? 'fin-num' : '', c.num ? '' : styles.wrap].filter(Boolean).join(' ') || undefined}>
                          <Cell col={c.key} line={l} currency={sheet.currency} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </PhoneTableCards>
          </div>
          {sheet.totals.length > 0 && (
            <dl className={styles.totals}>
              {sheet.totals.map(t => (
                <div key={t.label} className={styles.totalRow}><dt>{t.label}</dt><dd>{t.value}</dd></div>
              ))}
            </dl>
          )}
          {sheet.footnotes.map(n => <p key={n} className={styles.meta}>{n}</p>)}
          {sheet.missingPictures > 0 && (
            <p className="opp-note">{sheet.missingPictures} of {sheet.lines.length} lines have no picture in the sheet.</p>
          )}
        </>
      )}
    </section>
  )
}

export function PiSheetSection({ order, onSaved }: { order: DraftOrder; onSaved?: () => void }) {
  const url = `/api/orders/clickup-drafts/${order.id}/pi-sheet`
  const [reply, setReply] = useState<PiSheetReply | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let live = true
    void callDrafts<PiSheetReply>(url).then(r => {
      if (!live) return
      if (r.ok) setReply(r.body)
      else setProblem(r.message)
    })
    return () => { live = false }
  }, [url])

  const pick = async (file: string) => {
    setSaving(true)
    setProblem(null)
    const r = await callDrafts<PiSheetReply>(url, { file })
    setSaving(false)
    if (!r.ok) { setProblem(r.message); return }
    setReply(r.body)
    onSaved?.()
  }

  return (
    <>
      {problem && <p className="opp-warn" role="alert">{problem}</p>}
      {reply
        ? <PiSheetCard reply={reply} saving={saving} onPick={file => void pick(file)} />
        : !problem && <section className={styles.card} aria-label="PI sheet"><h3 className={styles.cardTitle}>PI sheet</h3><p className="opp-note" role="status">Loading the products…</p></section>}
    </>
  )
}
