'use client'

// The drawings and client documents of the quotation a PI was made from, on the PI and on its Order (owner, 23 Dec 2026).
// Read live from the quotation and only opened here, never changed. Products are listed by the quotation's own names, because a PI's
// codes change when it is edited or reordered; the paperclip beside a product is drawn only when its name fits exactly one on both sides.
import { useEffect, useState } from 'react'
import { FileText, Lock, Paperclip } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { openQuoteFile, type QuoteFile } from '@/lib/quotations/files'
import { formatBytes } from '@/lib/salesLeads/files'
import { colors } from '@/lib/tokens'
import { PiCard, PiCardHeader } from './piPreview'

export type PiQuotationFiles = { documents: QuoteFile[]; products: { name: string; files: QuoteFile[] }[] }

const ANCHOR = 'quotation-files'
const same = (name: string | null) => (name ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
export const fileTotal = (f: PiQuotationFiles) => f.documents.length + f.products.reduce((n, p) => n + p.files.length, 0)

/** How many files each PI product has, by its id: only where the name fits one PI product and one quotation product. */
export function filesByProduct(files: PiQuotationFiles | null, products: readonly { id: string; productName: string | null }[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const p of products) {
    const key = same(p.productName)
    const quoted = files?.products.filter(q => same(q.name) === key) ?? []
    if (key && quoted.length === 1 && quoted[0].files.length > 0 && products.filter(o => same(o.productName) === key).length === 1) {
      counts.set(p.id, quoted[0].files.length)
    }
  }
  return counts
}

/** Null until read, when there are no files, and for a PI that came from no quotation. 'failed' is said on screen: a drawing must not be missed in silence. */
export function useQuotationFiles(submissionId: string | null): PiQuotationFiles | 'failed' | null {
  const [read, setRead] = useState<{ id: string; files: PiQuotationFiles | 'failed' | null } | null>(null)
  useEffect(() => {
    if (!submissionId) return
    let live = true
    void createClient().rpc('quotation_files_for_pi', { p_submission_id: submissionId }).then(({ data, error }: { data: unknown; error: unknown }) => {
      if (live) setRead({ id: submissionId, files: error ? 'failed' : data as PiQuotationFiles | null })
    })
    return () => { live = false }
  }, [submissionId])
  return read && read.id === submissionId ? read.files : null
}

export function QuotationFilesCard({ files }: { files: PiQuotationFiles | 'failed' | null }) {
  const [problem, setProblem] = useState<string | null>(null)
  if (files === 'failed') return <p role="alert" style={{ margin: 0, fontSize: 13, color: colors.red }}>The quotation’s drawings could not be read. Refresh the page to try again.</p>
  if (!files || fileTotal(files) === 0) return null
  const total = fileTotal(files)
  const open = (f: QuoteFile) => { setProblem(null); openQuoteFile(createClient(), f).catch((e: Error) => setProblem(e.message)) }
  const groups = [{ name: 'Client documents', files: files.documents }, ...files.products].filter(g => g.files.length > 0)
  return (
    <section id={ANCHOR} tabIndex={-1} aria-label="Drawings from the quotation" style={{ scrollMarginTop: 80 }}>
      <PiCard>
        <PiCardHeader
          style={{ flexWrap: 'wrap' }}
          title={<span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Paperclip size={15} aria-hidden /> Drawings from the quotation · {total} file{total === 1 ? '' : 's'}</span>}
          right={<span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: colors.secondary }}><Lock size={12} aria-hidden /> Team only</span>}
        />
        <div style={{ padding: '12px 20px 16px', display: 'grid', gap: 12 }}>
          {groups.map((g, i) => (
            <div key={i}>
              <div style={{ fontSize: 13, fontWeight: 600, color: colors.primary, overflowWrap: 'anywhere' }}>{g.name}</div>
              <ul className="order-doc-files">
                {g.files.map(f => (
                  <li key={f.path}>
                    <button type="button" className="order-doc-file" onClick={() => open(f)} title="Open">
                      <FileText size={14} aria-hidden />
                      <span className="order-doc-file-name">{f.name}</span>
                      <span style={{ fontSize: 12, color: colors.secondary, whiteSpace: 'nowrap' }}>{formatBytes(f.size)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {problem && <p role="alert" style={{ margin: 0, fontSize: 13, color: colors.red }}>{problem}</p>}
        </div>
      </PiCard>
    </section>
  )
}

/** Beside a product that has drawings: how many, and the way to them. */
export function ProductFilesLink({ count, product }: { count: number | undefined; product: string | null }) {
  if (!count) return null
  const words = `${count} file${count === 1 ? '' : 's'}`
  return (
    <button type="button" className="order-doc-file" style={{ fontSize: 12, marginTop: 4 }} aria-label={`${words} from the quotation for ${product?.trim() || 'this product'}`}
      onClick={() => { const card = document.getElementById(ANCHOR); card?.scrollIntoView({ block: 'start' }); card?.focus({ preventScroll: true }) }}>
      <Paperclip size={13} aria-hidden /> {words}
    </button>
  )
}
