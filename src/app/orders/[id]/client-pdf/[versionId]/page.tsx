'use client'

// A PI VERSION AS THE CLIENT'S DOCUMENT (owner, 14 Dec 2026): "PDF download should be of quotation type, exactly the quotation
// which we have shared to the client." The quotation's own pages (QuotationDocument) filled from that version's content
// (piClientDocument), and the quotation's Save as PDF. Opened in a new tab by the Order's PDF button and by PI history;
// ?download=1 opens the print window straight away.
//
// Who may see it is the database's answer, as on the Order page: the Orders gate (src/app/orders/layout.tsx), the orders row
// under RLS, the version must be this Order's PI's, and order_pi_version_detail asks again. The client's copy says nothing
// internal: no dates of the Order, no billing, nothing about Operations. Only the bar above it, never printed, is ours.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import { ArrowLeft, Download } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { QuotationDocument, type DocData } from '@/components/quotations/QuotationDocument'
import { savePdf } from '@/components/quotations/DocumentScreens'
import p from '@/components/quotations/screens.module.css'
import { createClient } from '@/lib/supabase/client'
import { fetchPaymentDetails, type PaymentDetails } from '@/lib/quotations/api'
import { ORDER_FILES_BUCKET, PI_DRAFT_ITEM_COLUMNS } from '@/lib/orders/draftsView'
import { ORDER_PI_HANDOFF_COLUMNS } from '@/lib/orders/orderPiHandoff'
import { orderProductCodesByItemId, type OrderProductCodeRecord } from '@/lib/orders/orderProductCodes'
import { piVersionPdfFilename, piVersionPdfOrderNumber, piVersionPdfSource, type PiVersionDetail } from '@/lib/orders/piVersionPdf'
import { parseClientFabric } from '@/lib/orders/clientFabric'
import { piClientDocument } from '@/lib/orders/piClientDocument'

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; message: string }
  | { kind: 'ready'; doc: DocData; urls: Record<string, string>; fileName: string; payment: PaymentDetails | null }

const NOT_FOUND = 'This PI version could not be found, or you cannot open this Order.'
/** A quotation's own default: the copy is dated the day it is made, so a client never receives one already expired. */
const VALID_DAYS = 7

export default function OrderClientPdfPage() {
  const { id, versionId } = useParams<{ id: string; versionId: string }>()
  const supabase = useMemo(() => createClient(), [])
  const [state, setState] = useState<State>({ kind: 'loading' })
  const autoSaved = useRef(false)

  useEffect(() => {
    let live = true
    const fail = (message: string) => { if (live) setState({ kind: 'failed', message }) }
    void (async () => {
      const [orderRes, versionRes] = await Promise.all([
        supabase.from('orders').select('id, display_number, source_order_submission_id').eq('id', id).maybeSingle(),
        supabase.from('order_pi_versions').select('id, order_id, submission_id, version_number, pdf_order_number, client_fabric:proposal->client_fabric').eq('id', versionId).maybeSingle(),
      ])
      const order = orderRes.data as { display_number: string | null; source_order_submission_id: string | null } | null
      const version = versionRes.data as { order_id: string; submission_id: string; version_number: number; pdf_order_number: string | null; client_fabric?: unknown } | null
      const submissionId = order?.source_order_submission_id
      if (!order || !submissionId || !version || version.order_id !== id || version.submission_id !== submissionId) return fail(NOT_FOUND)
      // The Order reference stored on the version, as every PI PDF has printed it (20270201000000): never re-derived.
      const orderNumber = piVersionPdfOrderNumber(version.pdf_order_number)
      if (!orderNumber) return fail('This PI version has no Order number, so its PDF cannot be produced. Please report it.')

      const [detail, codeRes, payment] = await Promise.all([
        supabase.rpc('order_pi_version_detail', { p_version_id: versionId }),
        supabase.from('order_product_codes').select('submission_item_id, boe_sequence, source_product_code, source_item_sequence').eq('order_id', id),
        fetchPaymentDetails(supabase).catch(() => null),
      ])
      if (detail.error || !detail.data) return fail(NOT_FOUND)
      const liveCodes = orderProductCodesByItemId(order.display_number, (codeRes.data ?? []) as unknown as OrderProductCodeRecord[])
      let d = detail.data as PiVersionDetail
      const inForce = d.source === 'live'
      if (inForce) {
        // The version in force is the PI's own rows, read as this reader; from here it prints like a captured version.
        const [sub, items, images] = await Promise.all([
          supabase.from('order_submissions').select(ORDER_PI_HANDOFF_COLUMNS).eq('id', submissionId).maybeSingle(),
          supabase.from('order_submission_items').select(PI_DRAFT_ITEM_COLUMNS).eq('submission_id', submissionId),
          supabase.from('order_submission_item_images').select('item_id, role, position, storage_path').eq('submission_id', submissionId).order('position'),
        ])
        if (sub.error || items.error || images.error || !sub.data) return fail('This PI could not be read just now. Please try again.')
        d = { source: 'captured', content: { submission: sub.data, items: items.data, images: images.data, codes: {} } }
      }
      const src = piVersionPdfSource({ detail: d, submissionId, orderDisplayNumber: String(order.display_number ?? '').trim(), liveCodes })
      if (!src.ok) return fail(src.message)

      const paths = [...new Set(src.pictureByItem.values())]
      const signed = paths.length > 0 ? await supabase.storage.from(ORDER_FILES_BUCKET).createSignedUrls(paths, 3600) : null
      const urls: Record<string, string> = {}
      for (const s of signed?.data ?? []) if (s.path && s.signedUrl) urls[s.path] = s.signedUrl
      if (!live) return
      setState({
        kind: 'ready', urls, payment,
        fileName: piVersionPdfFilename(orderNumber, version.version_number).replace(/\.pdf$/, ''),
        doc: piClientDocument({
          submission: src.submission as unknown as Record<string, unknown>, items: src.items, clientFabric: parseClientFabric(version.client_fabric),
          // a picture that could not be signed is left out, never drawn as an empty frame
          pictureByItem: new Map([...src.pictureByItem].filter(([, path]) => urls[path])),
          productCodes: inForce ? liveCodes : src.productCodes,
          orderNumber, versionNumber: version.version_number, issuedAt: new Date().toISOString(), validDays: VALID_DAYS,
        }),
      })
    })()
    return () => { live = false }
  }, [supabase, id, versionId])

  useEffect(() => {
    if (state.kind !== 'ready' || autoSaved.current) return
    autoSaved.current = true
    if (new URLSearchParams(window.location.search).get('download') === '1') void savePdf(state.fileName)
  }, [state])

  // a print page has no module shell to keep; the Orders guard above already decided entry
  if (state.kind === 'loading') return <div className={p.page}><p className={p.msg} role="status">Preparing the PDF…</p></div>
  const back = <Link className={p.btn} href={`/orders/${id}`}><ArrowLeft size={15} aria-hidden /> Back to the order</Link>
  if (state.kind === 'failed') {
    return <div className={p.page}><div className={p.msg}><h1>This PDF cannot be made</h1><p>{state.message}</p>{back}</div></div>
  }
  return (
    <div className={p.page}>
      <div className={p.bar}>
        {back}
        <span style={{ flex: 1 }} />
        <span className={p.barHint}>In the print window: Save as PDF, Margins None, Headers and footers off</span>
        <button className={p.btn} onClick={() => void savePdf(state.fileName)}><Download size={15} aria-hidden /> Download PDF</button>
      </div>
      <QuotationDocument doc={state.doc} payment={state.payment} pictureUrl={path => state.urls[path] ?? ''} />
    </div>
  )
}
