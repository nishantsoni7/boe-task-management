'use client'

// THE CLIENT'S FABRIC APPROVAL SHEET (owner, 21 Dec 2026, fabric selection plan step 4). Opened in a new tab from Products → Approvals
// on a Confirmed Order: per product, each fabric or finish with a large picture, its name, code and where it comes from, an Approved box
// and a Change line, and a signature block. Saved with the browser's Save as PDF (the quotation's savePdf). The signed sheet comes back as
// a photo through the Approvals screenshot the Order already has.
//
// Who may see it is the database's answer: the Orders gate (src/app/orders/layout.tsx), then order_submission_fabric_finish_read and the
// item pictures under RLS, and signed links through the reader's own session. The client's copy says nothing internal: approvalSheetProducts
// reads only heading, value, code, source and picture (no stock reference, metres, rack, price or note). Only the bar, never printed, is ours.

import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'next/navigation'
import { ArrowLeft, Download } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { savePdf } from '@/components/quotations/DocumentScreens'
import p from '@/components/quotations/screens.module.css'
import { createClient } from '@/lib/supabase/client'
import { ORDER_FILES_BUCKET } from '@/lib/orders/draftsView'
import { parseFabricFinishData } from '@/lib/orders/fabricFinishCost'
import { approvalSheetFileName, approvalSheetProducts, type SheetProduct } from '@/lib/orders/fabricApprovalSheet'
import { formatOrderOperationalNumber } from '@/lib/orders/orderProductCodes'
import s from './fabricSheet.module.css'

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; message: string }
  | { kind: 'ready'; products: SheetProduct[]; urls: Record<string, string>; productPic: Record<string, string>; orderId: string | null; orderNumber: string | null; client: string | null }

const NOT_FOUND = 'This sheet could not be read, or you cannot open this Order.'
const today = () => new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })

export default function FabricApprovalSheetPage() {
  const { submissionId } = useParams<{ submissionId: string }>()
  const supabase = useMemo(() => createClient(), [])
  const [state, setState] = useState<State>({ kind: 'loading' })

  useEffect(() => {
    let live = true
    void (async () => {
      const [read, images] = await Promise.all([
        supabase.rpc('order_submission_fabric_finish_read', { p_submission_id: submissionId }),
        supabase.from('order_submission_item_images').select('item_id, position, storage_path').eq('submission_id', submissionId).eq('role', 'representative').order('position'),
      ])
      const data = read.error ? null : parseFabricFinishData(read.data)
      if (!data) { if (live) setState({ kind: 'failed', message: NOT_FOUND }); return }
      const products = approvalSheetProducts(data)
      // The first representative picture of each product on the sheet.
      const picPath: Record<string, string> = {}
      for (const r of (images.data ?? []) as { item_id: string; storage_path: string }[]) picPath[r.item_id] ??= r.storage_path
      const paths = [...new Set([
        ...products.flatMap(x => x.areas.flatMap(a => (a.imagePath ? [a.imagePath] : []))),
        ...products.flatMap(x => (x.itemId && picPath[x.itemId] ? [picPath[x.itemId]] : [])),
      ])]
      const signed = paths.length ? await supabase.storage.from(ORDER_FILES_BUCKET).createSignedUrls(paths, 3600) : null
      const urls: Record<string, string> = {}
      for (const x of signed?.data ?? []) if (x.path && x.signedUrl) urls[x.path] = x.signedUrl
      const productPic: Record<string, string> = {}
      for (const x of products) if (x.itemId && urls[picPath[x.itemId]]) productPic[x.itemSequence] = urls[picPath[x.itemId]]
      if (!live) return
      setState({
        kind: 'ready', products, urls, productPic, orderId: data.orderId,
        orderNumber: data.orderId ? formatOrderOperationalNumber(data.displayNumber) : null, client: data.clientName,
      })
    })()
    return () => { live = false }
  }, [supabase, submissionId])

  if (state.kind === 'loading') return <div className={p.page}><p className={p.msg} role="status">Preparing the sheet…</p></div>
  const backHref = state.kind === 'ready' && state.orderId ? `/orders/${state.orderId}` : `/orders/drafts/${submissionId}`
  const back = <Link className={p.btn} href={backHref}><ArrowLeft size={15} aria-hidden /> Back</Link>
  if (state.kind === 'failed') return <div className={p.page}><div className={p.msg}><h1>This sheet cannot be made</h1><p>{state.message}</p>{back}</div></div>

  const fileName = approvalSheetFileName(state.orderNumber)
  return (
    <div className={p.page}>
      <div className={p.bar}>
        {back}
        <span style={{ flex: 1 }} />
        <span className={p.barHint}>In the print window: Save as PDF, Headers and footers off</span>
        <button className={p.btn} onClick={() => void savePdf(fileName)}><Download size={15} aria-hidden /> Download PDF</button>
      </div>
      <article className={s.sheet} aria-label="Fabric approval sheet">
        <header className={s.head}>
          <div>
            <h1 className={s.title}>Fabric approval sheet</h1>
            <p className={s.lead}>Please check each fabric and finish, tick Approved or write your change, and sign at the end.</p>
          </div>
          <div className={s.who}>
            <b>Best of Exports</b>
            {[state.orderNumber ? `Order ${state.orderNumber}` : 'PI draft', state.client].filter(Boolean).join(' · ')}
            <div>{today()}</div>
          </div>
        </header>
        {state.products.length === 0 && <p className={s.empty}>No product has a fabric or finish yet. Add them on the Approvals tab first.</p>}
        {state.products.map(x => (
          <section key={x.itemSequence} className={s.product}>
            <div className={s.productHead}>
              {state.productPic[x.itemSequence]
                // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link
                ? <img className={s.productPic} src={state.productPic[x.itemSequence]} alt="" />
                : <span className={s.productPic} />}
              <div className={s.productName}>
                {x.name}
                <div className={s.productMeta}>{[x.code, `${x.quantity.toLocaleString('en-IN')} pcs`].filter(Boolean).join(' · ')}</div>
              </div>
            </div>
            {x.areas.map(a => (
              <div key={a.heading} className={s.area}>
                {a.imagePath && state.urls[a.imagePath]
                  // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link
                  ? <img className={s.swatch} src={state.urls[a.imagePath]} alt={`${a.heading}: ${a.name ?? ''}`} />
                  : <span className={s.swatch}>{a.name ? 'No picture' : ''}</span>}
                <div>
                  <div className={s.areaName}>{a.heading}</div>
                  {a.name
                    ? <>
                        <div className={s.choice}>{a.name}</div>
                        {a.code && <div className={s.detail}>Code: {a.code}</div>}
                        {a.from && <div className={s.detail}>{a.from}</div>}
                      </>
                    : <div className={s.open}>Not chosen yet</div>}
                </div>
                {a.name && (
                  <div className={s.ticks}>
                    <span className={s.tick}><span className={s.box} />Approved</span>
                    <span className={s.tick}><span className={s.box} />Change:</span>
                    <span className={s.writeLine} />
                  </div>
                )}
              </div>
            ))}
          </section>
        ))}
        <div className={s.sign}>
          <div className={s.signLine}>Client name</div>
          <div className={s.signLine}>Signature</div>
          <div className={s.signLine}>Date</div>
        </div>
        <p className={s.note}>Colours on screen and in print differ slightly from the real fabric. Once approved, this sheet is what we make.</p>
      </article>
    </div>
  )
}
