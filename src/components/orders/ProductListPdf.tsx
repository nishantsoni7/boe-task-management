'use client'

// The "Product list PDF" button and its window: tick columns, see the sheet, print it or save it as a PDF (the browser's own print window).
// The rows are what the page already holds, so nobody sees here what they could not open there. The rules are in lib/productList.ts.

import { Fragment, useState } from 'react'
import { FileText, Printer } from 'lucide-react'
import { formatInr } from '@/lib/pi/previewView'
import { PRODUCT_LIST_COLUMNS, productListLayout, type ProductListColumn, type ProductListRow } from '@/lib/productList'
import { savePdf } from '@/lib/savePdf'
import { Dialog, cx } from './finishes/parts'
import f from './finishes/finishes.module.css'
import s from './productListPdf.module.css'

const today = () => new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })

export function ProductListPdf({ reference, rows, className = 'boe-btn boe-btn-ghost' }: {
  /** What the sheet is of: "Order 542", a PI draft's or a quotation's number. Never the client's name. */
  reference: string
  rows: () => ProductListRow[]
  className?: string
}) {
  const [open, setOpen] = useState<ProductListRow[] | null>(null)
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(rows())}><FileText size={15} aria-hidden /> Product list PDF</button>
      {open && <ProductListDialog reference={reference} rows={open} onClose={() => setOpen(null)} />}
    </>
  )
}

function ProductListDialog({ reference, rows, onClose }: { reference: string; rows: ProductListRow[]; onClose: () => void }) {
  const [picked, setPicked] = useState<ReadonlySet<ProductListColumn>>(() => new Set(PRODUCT_LIST_COLUMNS.filter(c => c.on).map(c => c.key)))
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const { landscape, columns } = productListLayout(picked)
  const toggle = (key: ProductListColumn) => setPicked(was => {
    const next = new Set(was)
    if (!next.delete(key)) next.add(key)
    return next
  })
  const print = async () => {
    setBusy(true)
    try { await savePdf(`${reference} product list`) } finally { setBusy(false) }
  }
  const picture = (url: string, alt: string) => (failed.has(url)
    ? <span className={s.gone}>Picture not loaded</span>
    // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link
    : <img src={url} alt={alt} onError={() => setFailed(was => new Set(was).add(url))} />)

  const cell = (r: ProductListRow, key: ProductListColumn) => {
    switch (key) {
      case 'code': return <b>{r.code || '—'}</b>
      case 'image': return r.image ? picture(r.image, r.name) : null
      case 'name': return <b>{r.name || '—'}</b>
      case 'qty': return r.qty === null ? '—' : r.qty.toLocaleString('en-IN')
      case 'pictures': return <div className={s.strip}>{r.pictures.map(u => <Fragment key={u}>{picture(u, `Customization of ${r.name}`)}</Fragment>)}</div>
      case 'cost': return formatInr(r.cost)
      case 'total': return formatInr(r.total)
      case 'remarks': return null
      // an empty line between two facts only makes the row taller
      default: return r[key].replace(/\n\s*\n/g, '\n') || '—'
    }
  }

  return (
    <Dialog
      title="Product list PDF"
      sub="Tick the columns to print. This is how the page will look."
      onClose={onClose}
      foot={
        <>
          <span className={cx(f.grow, s.hint)} role="status">
            {failed.size > 0
              ? `${failed.size} picture${failed.size === 1 ? '' : 's'} could not be loaded. Refresh the page and try again.`
              : `${rows.length} product${rows.length === 1 ? '' : 's'}, A4 ${landscape ? 'sideways' : 'upright'}. In the print window choose your printer, or Save as PDF.`}
          </span>
          <button type="button" className={cx(f.btn, f.pri)} disabled={busy || columns.length === 0} onClick={() => void print()}>
            <Printer size={16} aria-hidden /> {busy ? 'Preparing…' : 'Print / Save PDF'}
          </button>
        </>
      }
    >
      {/* Here and not in the stylesheet: the page turns with the columns, and it must win over another printed page's
          own rule. No margin here: the print window's Margins setting can drop it, so the sheet carries its own (productListPdf.module.css). */}
      <style>{`@page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 0; }`}</style>
      <fieldset className={s.options}>
        <legend>Columns</legend>
        {PRODUCT_LIST_COLUMNS.map(c => (
          <label key={c.key}>
            <input type="checkbox" checked={picked.has(c.key)} onChange={() => toggle(c.key)} />
            {c.key === 'remarks' ? 'Remarks (empty, to write in)' : c.label}
          </label>
        ))}
      </fieldset>
      <div className={s.preview}>
        {columns.length === 0 ? <p className={s.hint}>Tick at least one column.</p> : (
          <article className={cx(s.sheet, landscape && s.wide, columns.length > 8 && s.dense)} aria-label="Preview">
            <table className={s.table}>
              <colgroup>{columns.map(c => <col key={c.key} style={{ width: `${c.width}%` }} />)}</colgroup>
              {/* The heading band and the empty foot are part of the table, so every printed page repeats them: they are its top and bottom margins. */}
              <thead>
                <tr><td className={s.band} colSpan={columns.length}>
                  <div className={s.head}>
                    <div><h1>{reference}</h1><p>Product list · {rows.length} product{rows.length === 1 ? '' : 's'}</p></div>
                    <div><b>Best of Exports</b><p>{today()}</p></div>
                  </div>
                </td></tr>
                <tr>{columns.map(c => <th key={c.key} scope="col" className={s[c.key]}>{c.label}</th>)}</tr>
              </thead>
              <tfoot aria-hidden><tr><td className={s.foot} colSpan={columns.length} /></tr></tfoot>
              <tbody>
                {rows.map((r, i) => (
                  <Fragment key={r.id}>
                    {r.group && r.group !== rows[i - 1]?.group && <tr className={s.group}><th scope="colgroup" colSpan={columns.length}>{r.group}</th></tr>}
                    <tr>{columns.map(c => <td key={c.key} className={s[c.key]}>{cell(r, c.key)}</td>)}</tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          </article>
        )}
      </div>
    </Dialog>
  )
}
