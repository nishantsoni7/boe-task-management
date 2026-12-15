'use client'

import { useMemo, useState } from 'react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { useParams } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Download, UserRound } from 'lucide-react'
import { LoadingScreen } from '@/components/ui/atoms'
import { useQuotations } from '@/hooks/useQuotations'
import { createClient } from '@/lib/supabase/client'
import { errorText, fetchPaymentDetails, fetchPublic, fetchPictureMark, fetchQuotation, pictureMarkKey, pictureSrc, quotationKeys, savePriceNote } from '@/lib/quotations/api'
import { documentFileName } from '@/lib/quotations/documentPlan'
import { hasSheet, sheetName } from '@/lib/quotations/costingDoc'
import { formatDateIN, validUntil, type QuoteLine } from '@/lib/quotations/math'
import { istDateOf } from '@/lib/istDate'
import { fetchVersions, issuedAt } from '@/lib/quotations/versions'
import { PRICE_NOTE_DEFAULT, QuotationDocument, type DocData } from './QuotationDocument'
import { CostingDocument } from './CostingDocument'
import { MyDetailsDialog, MyDetailsReminder } from './MyDetails'
import p from './screens.module.css'

// Two ways to the same printed quotation: the salesperson's print page (signed in, inside the module gate) and
// the client's link (no session; only the client-safe fields quotation_public returns).
//
// "Download PDF" is the browser's own Save as PDF over the very same pages (the document is laid out in A4 sheets, see
// document.module.css): one design to keep, an exact match with the screen. The file takes the page title, so it is set to
// the quotation number and project while the dialog is open. The fonts and pictures are waited for first, or the PDF would
// be made from fallback type and empty frames.
//
// Since 5 Dec 2026 there are two PDFs: the quotation, and the fabric and packing sheet drawn under it (CostingDocument.tsx). Both are
// on the page; a download marks <html> with the one it wants and the print stylesheet hides the other (plain Ctrl+P prints the quotation).

export async function savePdf(fileName: string, sheet = false) {
  const old = document.title
  document.title = fileName
  if (sheet) document.documentElement.dataset.printDoc = 'sheet'
  window.addEventListener('afterprint', () => { document.title = old; delete document.documentElement.dataset.printDoc }, { once: true })
  try {
    await document.fonts?.ready
    // the pictures below the first screen are lazy: ask for all of them now, and give them 20 s at most
    for (const i of document.images) i.loading = 'eager'
    const later = new Promise<void>(r => setTimeout(r, 20_000))
    await Promise.race([Promise.all(Array.from(document.images, i => i.decode().catch(() => undefined))), later])
  } catch { /* print anyway: a missing font or picture is better than no PDF */ }
  window.print()
}

const PRINT_HINT = 'In the print window: Save as PDF, Margins None, Headers and footers off'

/** `lines`: a quotation with fabric and packing prices, or with choices, has a second PDF and so a second button.
 *  `first`: the quotation PDF drawn as the main button (the print page's download column). */
function PdfButtons({ fileName, lines, first }: { fileName: string; lines: readonly QuoteLine[]; first?: string }) {
  const second = hasSheet(lines) ? sheetName(lines) : ''
  return <>
    <button className={first ? `${p.btn} ${first}` : p.btn} onClick={() => void savePdf(fileName)}><Download size={15} aria-hidden /> {second ? 'Download quotation PDF' : 'Download PDF'}</button>
    {second ? <button className={p.btn} onClick={() => void savePdf(`${fileName} ${second}`, true)}><Download size={15} aria-hidden /> Download {second} PDF</button> : null}
  </>
}

/** The client link's bar: the downloads on one row. */
function Bar({ fileName, lines }: { fileName: string; lines: readonly QuoteLine[] }) {
  return (
    <div className={p.bar}>
      <span style={{ flex: 1 }} />
      <span className={p.barHint}>{PRINT_HINT}</span>
      <PdfButtons fileName={fileName} lines={lines} />
    </div>
  )
}

export function PrintScreen() {
  const { id } = useParams<{ id: string }>()
  const { supabase, profile, loading, accessLoaded } = useQuotations()
  const [details, setDetails] = useState(false)
  const [prices, setPrices] = useState(true)
  // GST starts off on every visit; the salesperson ticks it when the client wants it (owner, 15 Dec 2026)
  const [withGst, setWithGst] = useState(false)
  // the note as typed here; null = the quotation's saved note (20271006000000)
  const [noteDraft, setNoteDraft] = useState<string | null>(null)
  const [noteBusy, setNoteBusy] = useState(false)
  const [noteMsg, setNoteMsg] = useState('')
  const [excelBusy, setExcelBusy] = useState(false)
  const [excelMsg, setExcelMsg] = useState('')
  const qc = useQueryClient()
  const q = useQuery({ queryKey: quotationKeys.one(id), queryFn: () => fetchQuotation(supabase, id), enabled: accessLoaded, retry: false })
  // The newest sent version dates the print, as on the client link; waited for, so a PDF never carries the first send's date.
  const vq = useQuery({ queryKey: ['quotations', 'versions', id, q.data?.updated_at], queryFn: () => fetchVersions(supabase, id), enabled: accessLoaded && !!q.data, retry: false })
  // The pictures the client gets: with the logo mark off (20270806000200) the print shows them clean too.
  const mq = useQuery({ queryKey: pictureMarkKey(id), queryFn: () => fetchPictureMark(supabase, id), enabled: accessLoaded, retry: false })
  // the bank account and QR (20270807000000); a failure only leaves them off, never the quotation
  const pq = useQuery({ queryKey: ['quotations', 'payment'], queryFn: () => fetchPaymentDetails(supabase), enabled: accessLoaded, retry: false })
  if (loading || q.isLoading || (!q.data && !q.isError) || (!!q.data && (vq.isLoading || mq.isLoading || pq.isLoading))) return <LoadingScreen />
  if (q.isError || !q.data) return <div className={p.page}><div className={p.msg}>{errorText(q.error)}</div></div>
  const x = q.data
  // the salesperson who owns it fills in, or changes, the details it prints (20270801000000)
  const mine = !!profile?.id && profile.id === x.owner_id
  const pictureUrl = (path: string) => pictureSrc(supabase, path, { markOn: mq.data !== false, quotationId: id })
  const doc: DocData = {
    quote_no: x.quote_no, issued_at: issuedAt(vq.data, x.sent_at, x.created_at), valid_days: x.header.valid_days, client_name: x.header.client_name,
    project_name: x.header.project_name || null, contact_name: x.header.contact_name || null, salesperson: x.owner_display_name ?? x.owner_name, salesperson_title: x.owner_title,
    company_name: x.header.company_name || null, client_gstin: x.header.client_gstin || null, dimension_unit: x.header.dimension_unit,
    project_type: x.header.project_type || null, seats: x.header.seats, lead_time_weeks: x.header.lead_time_weeks,
    salesperson_phone: x.owner_phone, salesperson_email: x.owner_email,
    gst_mode: x.header.gst_mode, discount_pct: x.header.discount_pct, discount_amount: x.header.discount_amount ?? null, fabric_amount: x.header.fabric_amount,
    packing_amount: x.header.packing_amount, transport_note: x.header.transport_note || null, notes: x.header.notes || null,
    areas: x.areas, lines: x.lines,
  }
  const fileName = documentFileName(x.quote_no, x.header.project_name, x.header.client_name)
  const savedNote = x.price_note ?? PRICE_NOTE_DEFAULT
  const priceNote = noteDraft ?? savedNote
  const noteChanged = noteDraft !== null && noteDraft.trim() !== savedNote
  const saveNote = async () => {
    if (noteBusy || noteDraft === null) return
    setNoteBusy(true)
    setNoteMsg('')
    try {
      await savePriceNote(supabase, id, noteDraft)
      await qc.invalidateQueries({ queryKey: quotationKeys.one(id) })
      setNoteDraft(null)
      setNoteMsg(x.share_token ? 'Saved. The client link shows it with the next version you send.' : 'Saved.')
    } catch (e) { setNoteMsg(errorText(e)) }
    finally { setNoteBusy(false) }
  }
  const downloadExcel = async () => {
    if (excelBusy) return
    setExcelBusy(true)
    setExcelMsg('')
    try {
      const h = x.header, issued = istDateOf(doc.issued_at)
      const { downloadClientWorkbook } = await import('@/lib/quotations/clientWorkbookDownload')
      const { missing } = await downloadClientWorkbook({
        head: {
          quoteNo: x.quote_no, clientName: h.client_name, projectName: h.project_name, issuedOn: formatDateIN(issued), validUntilOn: formatDateIN(validUntil(issued, h.valid_days)),
          unit: h.dimension_unit, transportNote: h.transport_note, notes: h.notes,
          preparedBy: { name: x.owner_display_name ?? x.owner_name ?? '', title: x.owner_title ?? '', phone: x.owner_phone ?? '', email: x.owner_email ?? '' },
        },
        money: h, areas: x.areas, lines: x.lines, srcOf: pictureUrl, payment: pq.data ?? null, options: { prices, withGst, priceNote },
      })
      if (missing > 0) setExcelMsg(`Downloaded; ${missing} picture${missing === 1 ? ' was' : 's were'} left out (could not be loaded).`)
    } catch (e) { setExcelMsg(errorText(e)) }
    finally { setExcelBusy(false) }
  }
  return (
    <div className={p.page}>
      <div className={p.bar}>
        <Link className={p.btn} href={`/quotations/${id}`}><ArrowLeft size={15} aria-hidden /> Back to the quotation</Link>
        {mine && <button className={p.btn} onClick={() => setDetails(true)}><UserRound size={15} aria-hidden /> My details</button>}
      </div>
      {mine && !x.owner_card_saved && <div className={p.bar}><div style={{ flex: 1 }}><MyDetailsReminder supabase={supabase} /></div></div>}
      {details && <MyDetailsDialog supabase={supabase} onClose={() => setDetails(false)} />}
      {/* owner, 15 Dec 2026: one panel, what the client sees on the left and every download on the right */}
      <div className={p.printPanel}>
      {/* owner, 10 Dec 2026: a copy without prices for the client's architect and totals before GST (this download only), and the ex-factory note,
          which is saved with the quotation and reaches the client link with the next version sent (20271006000000) */}
      <div className={p.printOpts} role="group" aria-label="What this download shows">
        <h2 className={p.panelHead}>What the client sees</h2>
        <label><input type="checkbox" checked={prices} onChange={e => setPrices(e.target.checked)} /> Show prices</label>
        <label><input type="checkbox" checked={withGst} disabled={!prices} onChange={e => setWithGst(e.target.checked)} /> Add GST to the total</label>
        <label className={p.printNote}>Note above the totals (clear it to leave it off)
          <textarea rows={2} maxLength={600} value={priceNote} disabled={!prices} onChange={e => { setNoteDraft(e.target.value); setNoteMsg('') }} />
        </label>
        {x.may_edit ? <>
          <button className={p.btn} disabled={!noteChanged || noteBusy} onClick={() => void saveNote()}>{noteBusy ? 'Saving…' : 'Save note'}</button>
          {priceNote !== PRICE_NOTE_DEFAULT ? <button className={p.btn} onClick={() => { setNoteDraft(PRICE_NOTE_DEFAULT); setNoteMsg('') }}>Standard note</button> : null}
        </> : null}
        {noteMsg ? <span className={p.barHint} role="status">{noteMsg}</span> : null}
      </div>
      <div className={p.printDownloads} role="group" aria-label="Download">
        {/* the second PDF carries prices per piece, so it goes with the prices */}
        <PdfButtons first={p.btnPrimary} lines={prices ? x.lines : []} fileName={prices ? fileName : `${fileName} without prices`} />
        {/* the Excel with the same choices (owner, 10 Dec 2026); the builder's own Download Excel stays the full quotation */}
        <button className={p.btn} disabled={excelBusy} onClick={() => void downloadExcel()}><Download size={15} aria-hidden /> {excelBusy ? 'Preparing Excel…' : 'Download Excel'}</button>
        {excelMsg ? <span className={p.barHint} role="status">{excelMsg}</span> : null}
        <span className={p.barHint}>{PRINT_HINT}</span>
      </div>
      </div>
      <QuotationDocument payment={pq.data} pictureUrl={pictureUrl} doc={doc} options={{ prices, withGst, priceNote }} />
      {prices ? <CostingDocument pictureUrl={pictureUrl} doc={doc} /> : null}
    </div>
  )
}

export function PublicScreen() {
  const { token } = useParams<{ token: string }>()
  const supabase = useMemo(() => createClient(), [])
  const q = useQuery({ queryKey: ['quotations', 'public', token], queryFn: () => fetchPublic(supabase, token), retry: false, staleTime: 60_000 })
  const pq = useQuery({ queryKey: ['quotations', 'public-payment', token], queryFn: () => fetchPaymentDetails(supabase, token), retry: false, staleTime: 60_000 })
  if (q.isLoading || (!!q.data && pq.isLoading)) return <LoadingScreen />
  if (q.isError || !q.data) {
    return (
      <div className={p.page}><div className={p.msg}>
        <h1>This quotation link is not active</h1>
        <p>It may have been turned off or replaced. Please ask your Best of Exports contact for the latest link.</p>
      </div></div>
    )
  }
  return (
    <div className={p.page}>
      <Bar lines={q.data.lines} fileName={documentFileName(q.data.quote_no, q.data.project_name, q.data.client_name)} />
      {/* the note frozen with the version the client sees; a version sent before 20271006000000 has none */}
      <QuotationDocument doc={q.data} payment={pq.data} pictureUrl={path => pictureSrc(supabase, path, { token })} options={{ priceNote: q.data.price_note ?? '' }} />
      <CostingDocument doc={q.data} pictureUrl={path => pictureSrc(supabase, path, { token })} />
      <p className={p.privacy}>Opening this link is recorded so your Best of Exports contact knows it reached you.</p>
    </div>
  )
}
