'use client'

import type { ReactNode } from 'react'
import { formatINR } from '@/lib/currency'
import { istDateOf } from '@/lib/istDate'
import { formatDateIN } from '@/lib/quotations/math'
import { cellChoices, choiceWords, choicesIntro, sourceText, statusText } from '@/lib/quotations/choicesDoc'
import { FREE_WORDS, costingSheetOf, fabricLine, hasCostingSheet, metresText, planSheetPages, sheetChoicePages, type FabricRow, type PackingRow, type SheetBlock } from '@/lib/quotations/costingDoc'
import d from './document.module.css'
import { Pic } from './Pic'
import { Page, type DocData } from './QuotationDocument'

// The second PDF beside the quotation (owner, 5 Dec 2026): how the Fabric and the Packing lines of the quotation's total are worked out,
// product by product, and after them the client's choices with the two signature lines (they left the quotation with the prices).
// It is drawn under the quotation on the print page and on the client link; "Download" prints one of the two (document.module.css, @media print).
// The rows and the pages are decided in src/lib/quotations/costingDoc.ts. Client-safe: it reads only what the quotation's own copy carries.

type Url = (path: string) => string
const X = <td className={d.op}>×</td>, EQ = <td className={d.op}>=</td>, GAP = <th className={d.op} aria-hidden="true" />

function Product({ r, sub, pictureUrl }: { r: FabricRow | PackingRow; sub: string; pictureUrl: Url }) {
  return (
    <td className={d.l}>
      <div className={d.fprod}>
        {r.line.image_path ? <div className={d.fpic}><Pic src={pictureUrl(r.line.image_path)} alt="" lazy /></div> : null}
        <div>{r.code ? <span className={d.pcode}>{r.code}</span> : null}<b>{r.name}</b>{sub ? <em>{sub}</em> : null}</div>
      </div>
    </td>
  )
}

/** The amount of a row; an optional product is shown in brackets and not counted, as in the quotation. */
const amountOf = (r: FabricRow | PackingRow, under?: ReactNode) => (
  <td className={d.famt}>{r.line.is_optional ? `(${formatINR(r.total)})` : formatINR(r.total)}{under}{r.line.is_optional ? <small>Optional, not in the total</small> : null}</td>
)
const rowClass = (r: FabricRow | PackingRow, last: boolean) => [r.line.is_optional ? d.fopt : '', last ? d.flast : ''].filter(Boolean).join(' ') || undefined
const Head = ({ title, continued, sum }: { title: string; continued: boolean; sum: string[] }) => (
  <div className={d.fsec}>
    <h3>{title}{continued ? <span className={d.cont}> · continued</span> : null}</h3>
    <p>{sum.map((w, i) => (i % 2 ? <b key={i}> {w} </b> : w))}</p>
  </div>
)

function FabricTable({ b, full, totals, pictureUrl }: { b: Extract<SheetBlock, { table: 'fabric' }>; full: boolean; totals: { pieces: number; metres: number; amount: number }; pictureUrl: Url }) {
  const cols = full ? 9 : 5
  return (
    <>
      <Head title="Fabric" continued={b.continued} sum={full ? ['Fabric per piece', '×', 'pieces', '=', 'fabric considered', '×', 'rate per metre', '=', 'amount'] : ['Fabric per piece', '×', 'pieces', '=', 'amount']} />
      <table className={d.ftbl}>
        <thead>{full
          ? <tr><th className={d.l}>Product</th><th>Per piece</th>{GAP}<th>Pieces</th>{GAP}<th>Fabric considered</th>{GAP}<th>Rate / metre</th>{GAP}<th>Amount</th></tr>
          : <tr><th className={d.l}>Product</th><th>Per piece</th>{GAP}<th>Pieces</th>{GAP}<th>Amount</th></tr>}
        </thead>
        <tbody>
          {b.rows.map((r, i) => (
            <tr key={r.line.key} className={rowClass(r, b.total && i === b.rows.length - 1)}>
              <Product r={r} sub={fabricLine(r)} pictureUrl={pictureUrl} />
              {r.per === undefined ? <td colSpan={cols} className={d.fwords}>{r.words}</td>
                : full && r.metres !== undefined && r.rate !== undefined ? <><td>{metresText(r.metres)}</td>{X}<td>{r.qty.toLocaleString('en-IN')}</td>{EQ}<td>{metresText(r.metres * r.qty)}</td>{X}<td>{formatINR(r.rate)}</td>{EQ}{amountOf(r, <small>{formatINR(r.per)} per piece</small>)}</>
                : <><td>{formatINR(r.per)}</td>{X}<td>{r.qty.toLocaleString('en-IN')}</td>{EQ}{full ? <td colSpan={4} /> : null}{amountOf(r)}</>}
            </tr>
          ))}
          {b.total ? (full
            ? <tr className={d.ftot}><td className={d.l}>Fabric total</td><td /><td /><td data-u="pieces">{totals.pieces.toLocaleString('en-IN')}</td><td /><td>{metresText(totals.metres)}</td><td /><td /><td /><td>{formatINR(totals.amount)}</td></tr>
            : <tr className={d.ftot}><td className={d.l}>Fabric total</td><td /><td /><td data-u="pieces">{totals.pieces.toLocaleString('en-IN')}</td><td /><td>{formatINR(totals.amount)}</td></tr>) : null}
        </tbody>
      </table>
    </>
  )
}

function PackingTable({ b, totals, pictureUrl }: { b: Extract<SheetBlock, { table: 'packing' }>; totals: { pieces: number; amount: number }; pictureUrl: Url }) {
  return (
    <>
      <Head title="Packing" continued={b.continued} sum={['Packing per piece', '×', 'pieces', '=', 'amount']} />
      <table className={d.ftbl}>
        <thead><tr><th className={d.l}>Product</th><th className={d.l}>Packing</th><th>Per piece</th>{GAP}<th>Pieces</th>{GAP}<th>Amount</th></tr></thead>
        <tbody>
          {b.rows.map((r, i) => (
            <tr key={r.line.key} className={rowClass(r, b.total && i === b.rows.length - 1)}>
              <Product r={r} sub={r.area?.name ?? ''} pictureUrl={pictureUrl} />
              <td className={d.l}>{r.type}</td>
              {r.per === undefined ? <td colSpan={5} className={d.fwords}>{r.words}</td>
                : <><td>{formatINR(r.per)}</td>{X}<td>{r.qty.toLocaleString('en-IN')}</td>{EQ}{amountOf(r)}</>}
            </tr>
          ))}
          {b.total ? <tr className={d.ftot}><td className={d.l}>Packing total</td><td /><td /><td /><td data-u="pieces">{totals.pieces.toLocaleString('en-IN')}</td><td /><td>{formatINR(totals.amount)}</td></tr> : null}
        </tbody>
      </table>
    </>
  )
}

export function CostingDocument({ doc, pictureUrl }: { doc: DocData; pictureUrl: Url }) {
  const sheet = costingSheetOf(doc.areas, doc.lines)
  const pages = hasCostingSheet(doc.lines) ? planSheetPages(sheet) : []
  const choices = sheetChoicePages(doc.areas, doc.lines)
  if (!pages.length && !choices.pages.length) return null
  const both = sheet.fabric.length > 0 && sheet.packing.length > 0
  const waiting = [...sheet.fabric, ...sheet.packing].some(r => r.per === undefined && r.words !== FREE_WORDS)
  // who it is for and which quotation it belongs to: on its first page, whichever that is
  const meta = (
    <div className={d.fmeta}>
      <span><i>Prepared for</i>{doc.company_name || doc.client_name}</span>
      <span><i>Quotation</i>{doc.quote_no}{doc.version_no ? ` · v${doc.version_no}` : ''}</span>
      <span><i>Date</i>{formatDateIN(istDateOf(doc.issued_at))}</span>
    </div>
  )
  return (
    <article className={`${d.doc} ${d.sheetDoc}`} aria-label={pages.length ? 'Fabric and packing sheet' : 'Client choices sheet'}>
      {pages.map((pg, pi) => (
        <Page key={`f${pi}`} n={pi + 1} section="Fabric and packing" kicker="Fabric and packing" title={pi === 0 ? 'Fabric and packing, piece by piece.' : undefined} cls={d.fpage}>
          {pi === 0 ? meta : null}
          {pg.blocks.map(b => b.table === 'fabric'
            ? <FabricTable key="fabric" b={b} full={sheet.full} totals={{ pieces: sheet.fabricPieces, metres: sheet.fabricMetres, amount: sheet.fabricTotal }} pictureUrl={pictureUrl} />
            : <PackingTable key="packing" b={b} totals={{ pieces: sheet.packingPieces, amount: sheet.packingTotal }} pictureUrl={pictureUrl} />)}
          {pg.summary ? (
            <div className={d.fend}>
              {both ? (
                <div className={d.fsum}>
                  <div>Fabric<b>{formatINR(sheet.fabricTotal)}</b></div>
                  <div>Packing<b>{formatINR(sheet.packingTotal)}</b></div>
                  <div>Fabric and packing together<b>{formatINR(sheet.fabricTotal + sheet.packingTotal)}</b></div>
                </div>
              ) : null}
              <p className={d.ffine}>{both ? 'Both amounts are' : 'This amount is'} part of the total of quotation {doc.quote_no}. GST is added in the quotation.{waiting ? ' A price still to be confirmed is not counted yet.' : ''}</p>
            </div>
          ) : null}
        </Page>
      ))}

      {/* ── the client's choices, one table (only when a product has any); until 5 Dec 2026 a page of the quotation itself ── */}
      {choices.pages.map((rows, ci) => (
        <Page key={`c${ci}`} n={pages.length + ci + 1} section="Client choices" kicker="Client choices" title={ci === 0 ? 'What you chose, and what is still open.' : undefined} cls={pages.length === 0 && ci === 0 ? d.fpage : undefined}>
          {pages.length === 0 && ci === 0 ? meta : null}
          {ci === 0 ? <p className={d.chIntro}>{choicesIntro([])}</p> : null}
          <table className={`${d.tbl} ${d.chtbl}`}>
            <thead><tr><th>Product</th>{choices.cols.map(col => <th key={col.id}>{col.label}</th>)}</tr></thead>
            <tbody>{rows.map(r => (
              <tr key={r.line.key}>
                <td className={d.chProd} data-label="Product"><b className={d.pname}>{r.line.name}</b><small>{[r.area?.name, r.line.is_optional ? 'Optional' : ''].filter(Boolean).join(' · ')}</small></td>
                {choices.cols.map(col => {
                  const items = cellChoices(r.line, col, choices.cols)
                  if (!items.length) return <td key={col.id} data-label={col.label} className={d.chNone}><span>Not used</span></td>
                  return (
                    <td key={col.id} data-label={col.label}>
                      {items.map(({ label, c }, n) => (
                        <div key={n} className={n ? d.chMore : undefined}>
                          {col.other ? <span className={d.chSrc}>{label}</span> : null}
                          {c.photo ? <div className={d.chSw}><Pic src={pictureUrl(c.photo)} alt={`${label} swatch for ${r.line.name}`} lazy /></div> : null}
                          {choiceWords(c).map((w, i) => i === 0 ? <b key={i} className={d.chName}>{w}</b> : <span key={i} className={d.chWord}>{w}</span>)}
                          <span className={d.chSrc}>{sourceText(c)}</span>
                          <span className={`${d.chChip} ${c.status === 'confirmed' ? d.chOk : d.chWait}`}>{statusText(c)}</span>
                        </div>
                      ))}
                    </td>
                  )
                })}
              </tr>
            ))}</tbody>
          </table>
          {ci === choices.pages.length - 1 ? (
            <div className={d.chSign}>
              <div><span>For the client: name, date and signature</span></div>
              <div><span>For Best of Exports: name and date</span></div>
            </div>
          ) : null}
        </Page>
      ))}
    </article>
  )
}
