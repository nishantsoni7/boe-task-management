'use client'

// The A4 finish approvals: the client's copy to tick and sign, or the approved copy once everything is approved. Fixed-size pages, so the
// page numbers are real; the browser's own "Save as PDF" makes the file.

import type { ReactNode } from 'react'
import { useSearchParams } from 'next/navigation'
import { ArrowLeft, Check, Download } from 'lucide-react'
import { savePdf } from '@/components/quotations/DocumentScreens'
import { formatOrderOperationalNumber } from '@/lib/orders/orderProductCodes'
import { LETTERS, MATERIAL_LABEL, SOURCE_LABEL, byFinish, chunk, day, dayTime, docPages, optionCodes, optionFinish, optionNames, pieces, shownOption, where, type ClientSheet } from '@/lib/orders/finishApprovals'
import { cx } from './parts'
import s from './client.module.css'

export type DocProps = { sheet: Omit<ClientSheet, 'submission_id'>; urls: Readonly<Record<string, string>>; productUrls: Readonly<Record<string, string>> }
export const LOGO = '/quotation/boe-logo.png'
/* eslint-disable @next/next/no-img-element */

export function FinishDocument({ sheet, urls, productUrls, approved }: DocProps & { approved: boolean }) {
  const no = formatOrderOperationalNumber(sheet.number) ?? ''
  const name = (seq: string) => sheet.products.find(p => p.seq === seq)?.name
  const label = `Order ${no} · Fabrics and finishes${sheet.issue ? ` · Issue ${sheet.issue}` : ''}`
  const pages: ReactNode[] = []

  if (approved) {
    const rows = sheet.products.flatMap(p => sheet.items.filter(i => i.seq === p.seq && i.state === 'approved'))
    const parts = chunk(rows, 12, 17)
    // The signature needs room: a full last page puts it on its own.
    if (!parts.length || parts[parts.length - 1].length > (parts.length === 1 ? 11 : 13)) parts.push([])
    parts.forEach((part, n) => pages.push(<>
      {n === 0 ? <div className={s.dtop}><div><div className={s.kick} /><h1 style={{ fontSize: 37 }}>{sheet.complete ? 'All fabrics and finishes approved' : 'Approved so far'}</h1>
        <div style={{ marginTop: 8 }}>{sheet.complete ? 'All fabric and finish approvals have been given by the client.' : 'Some choices are still open.'}{sheet.complete && <><br />Nothing is pending.</>}<br />Order {no}{sheet.client ? ` for ${sheet.client}` : ''}</div></div><img src={LOGO} alt="Best of Exports" /></div> : <div className={s.kick} />}
      {part.length > 0 && <table className={s.tbl}><thead><tr>{[['Sample', 14], ['Where', 26], ['Choice', 28], ['Code', 15], ['Approved', 17]].map(([t, w]) => <th key={t} scope="col" style={{ width: `${w}%` }}>{t}</th>)}</tr></thead>
        <tbody>{part.map(i => { const o = shownOption(i), u = o?.image_path ? urls[o.image_path] : undefined; return <tr key={i.id}><td>{u && <img src={u} alt="" />}</td><td><b className={s.clip1} style={{ display: 'block' }}>{name(i.seq)}</b><span className={s.clip1} style={{ display: 'block' }}>{i.part}, {MATERIAL_LABEL[i.material].toLowerCase()}</span></td><td><span className={s.clip2}>{o?.name}</span>{optionFinish(i) && <span className={s.clip1} style={{ display: 'block', color: 'var(--muted)' }}>{optionFinish(i)}</span>}</td><td><b className={s.clip2}>{o?.code ?? '-'}</b></td><td style={{ color: '#1F5239', fontWeight: 500 }}><Check size={14} strokeWidth={3} aria-hidden style={{ display: 'inline', verticalAlign: -2 }} /> {day(i.approved_at).replace(/ \d{4}$/, '')}</td></tr> })}</tbody></table>}
      {n === parts.length - 1 && sheet.signed && <><div className={s.sigbox}><div><b>{sheet.signed.name}</b>Approved by the client</div><div><b style={{ fontSize: 19, lineHeight: 1.64 }}>{day(sheet.signed.at)}, {dayTime(sheet.signed.at).split(', ').at(-1)}</b>Latest signature</div></div>
        <p style={{ fontSize: 12.5, color: 'var(--muted)' }}>Natural materials vary a little in colour and grain. After production starts, a change may affect the price and the delivery date.</p></>}
    </>))
  } else {
    const palette = byFinish(sheet.items.flatMap(i => (i.options.length > 1 && i.picked === null ? i.options.map((o, k) => ({ ...i, id: `${i.id}${k}`, options: [o] })) : [i])))
    const body = docPages(sheet)
    const lastUnits = body.length ? body[body.length - 1].reduce((n, b) => n + 1 + b.items.length, 0) : 9
    if (lastUnits > 7) body.push([])
    chunk(palette, 9, 12).forEach((part, n) => pages.push(<>
      {n === 0 && <><div className={s.dtop}><div><div className={s.kick} /><h1>Fabrics and finishes<br />for your approval</h1></div><img src={LOGO} alt="Best of Exports" /></div>
        <div className={s.facts}><div>Client<b className={s.clip1}>{sheet.client || '-'}</b></div><div>Order<b>{no}</b></div><div>Date<b>{day(sheet.sent_at ?? new Date().toISOString())}</b></div><div>Answer by<b>{day(sheet.reply_by) || '-'}</b></div></div></>}
      <h2 style={{ fontSize: 25 }}>Your palette</h2>
      <div className={s.pal}>{part.map(g => { const o = shownOption(g[0])!; const u = o.image_path ? urls[o.image_path] : undefined; return <div key={g[0].id}>{u ? <img src={u} alt="" /> : null}<b className={s.clip1}>{o.name}</b><div className={s.clip2}>{[o.code, optionFinish(g[0]), [...new Set(g.map(i => where(name(i.seq), i.part)))].join('; ')].filter(Boolean).join(' · ')}</div></div> })}</div>
      {n === 0 && <p style={{ margin: 0 }}>To approve, open the link we sent you and tap Approve. Or tick each choice on the next pages, sign, and send this PDF back.</p>}
    </>))
    body.forEach((blocks, n) => pages.push(<>
      {blocks.map(b => <section key={`${b.product.seq}${b.items[0]?.id}`} className={s.pb}>
        <div className={s.ph}>{productUrls[b.product.seq] && <img src={productUrls[b.product.seq]} alt="" />}<div style={{ flex: 1, minWidth: 0 }}><h2 className={s.clip2}>{b.product.name}{b.more ? ', continued' : ''}</h2><div style={{ fontSize: 13, color: 'var(--muted)' }}>{b.product.code}</div></div><b>{pieces(b.product.qty)}</b></div>
        {b.items.map(i => { const choose = i.options.length > 1 && i.picked === null; return <div key={i.id} className={s.pr}>
          <div className={s.prs}>{(choose ? i.options : [shownOption(i)]).map((o, k) => o?.image_path && urls[o.image_path] ? <img key={k} src={urls[o.image_path]} alt="" /> : <span key={k}>No photo</span>)}</div>
          <div style={{ flex: 1, minWidth: 0 }}><div className={cx(s.lab, s.clip1)}>{MATERIAL_LABEL[i.material]} · {i.part}</div><h2 className={s.clip1}>{optionNames(i)}</h2><div className={s.clip1}>{optionCodes(i) && <>Code <b style={{ fontWeight: 500, color: 'var(--deep)' }}>{optionCodes(i)}</b> · </>}{optionFinish(i) && `${optionFinish(i)} · `}{SOURCE_LABEL[i.options[0].source] ?? ''}</div></div>
          <div className={s.pt}>{i.state === 'approved' ? <span style={{ color: '#1F5239' }}><Check size={16} strokeWidth={3} aria-hidden />Approved {day(i.approved_at).replace(/ \d{4}$/, '')}</span> : <>
            <span>{choose ? i.options.map((_, k) => <span key={k} style={{ display: 'flex', gap: 6, alignItems: 'center' }}><i className={s.bx} />{LETTERS[k]}</span>) : <><i className={s.bx} />Approve</>}</span><span><i className={s.bx} />Change to</span><div className={s.wl} /></>}</div>
        </div> })}
      </section>)}
      {n === body.length - 1 && <><div className={s.sign}><div>Name</div><div>Signature</div><div>Date</div></div><p style={{ fontSize: 12.5, color: 'var(--muted)' }}>Colours on screen and in print can differ from the real material. Ask us for a sample if the exact shade matters.</p></>}
    </>))
  }
  return <div className={s.doc}>{pages.map((p, n) => <div key={n} className={cx(s.a4, !approved && n === 0 && s.cover)}>{p}<div className={s.dfoot}><span>{label}</span><i /><span>{approved ? `Approved copy, ${n + 1} of ${pages.length}` : `${n + 1} of ${pages.length}`}</span></div></div>)}</div>
}

/** The page around it: one bar with the download. ?copy=approved shows the approved copy. */
export function DocumentPage({ back, ...p }: DocProps & { back: string }) {
  const approved = useSearchParams().get('copy') === 'approved'
  const no = formatOrderOperationalNumber(p.sheet.number) ?? ''
  return (
    <div className={s.docWrap}>
      <div className={cx(s.docBar, s.page)} style={{ minHeight: 0, background: 'none', flexDirection: 'row' }}>
        <a className={s.btn} href={back}><ArrowLeft size={16} aria-hidden />Back</a><span style={{ flex: 1 }} />
        <span className={s.mut}>In the print window, choose Save as PDF</span>
        <button type="button" className={cx(s.btn, s.pri)} onClick={() => void savePdf(`Order ${no} ${approved ? 'approved fabrics and finishes' : 'fabrics and finishes for approval'}`)}><Download size={16} aria-hidden />Download PDF</button>
      </div>
      <FinishDocument {...p} approved={approved} />
    </div>
  )
}
