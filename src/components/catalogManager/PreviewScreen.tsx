'use client'

import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Download } from 'lucide-react'
import { AppLink } from '@/components/ui/AppLink'
import { planBook } from '@/lib/catalogManager/catalog'
import { savePdf } from '@/lib/savePdf'
import { useCatalog } from './data'
import { CatalogPage } from './pages'
import c from './pages.module.css'

const PAGE_W = 1123, PAGE_H = 794

// The whole catalogue as it prints, and the browser's own Save as PDF over it (the quotation's way). What is on this
// screen is the PDF: the same pages at their real size, only scaled to the window.
export default function PreviewScreen() {
  const cat = useCatalog()
  const chosen = useSearchParams().get('c')
  const sheets = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  const [busy, setBusy] = useState(false)
  const [today] = useState(() => new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }))
  const data = cat.data

  useEffect(() => {
    const el = sheets.current
    if (!el) return
    const watch = new ResizeObserver(() => setScale(Math.min(1, el.clientWidth / PAGE_W)))
    watch.observe(el)
    return () => watch.disconnect()
  }, [data])

  const plan = data && planBook(data.sections, data.groups, data.products, data.settings)
  const fileName = data ? `Best of Exports ${data.settings.year} ${data.book.name}${data.settings.draft ? ' DRAFT' : ''}`.replace(/\s+/g, ' ') : ''

  return (
    <div className={c.screen}>
      {/* Here and not in the stylesheet: it must win over another printed page's own @page rule that is still loaded. */}
      <style>{`@page { size: ${PAGE_W}px ${PAGE_H}px; margin: 0; }`}</style>
      <div className={c.bar}>
        <AppLink href={`/catalog-manager${chosen ? `?c=${chosen}` : ''}`} className="boe-btn boe-btn-secondary">← Catalog Manager</AppLink>
        <span className={c.grow}>
          {data && plan
            ? `${data.book.name} · ${plan.ordered.length} products · ${plan.pages.length} pages${data.settings.draft ? ' · Draft' : ''}`
            : cat.error ? '' : 'Loading the catalogue…'}
        </span>
        <button className="boe-btn boe-btn-primary" disabled={!data || busy}
          onClick={async () => { setBusy(true); try { await savePdf(fileName) } finally { setBusy(false) } }}>
          <Download size={15} aria-hidden /> {busy ? 'Loading every photo…' : 'Download PDF'}
        </button>
      </div>
      {cat.error && <div className={c.note} role="alert">The catalogue could not be loaded. Reload the page. ({cat.error.message})</div>}
      {cat.books?.length === 0 && <div className={c.note}>No catalogue yet. Create one in Catalog Manager first.</div>}
      {data && plan && (
        <div className={c.sheets} ref={sheets}>
          {plan.pages.map((page, i) => (
            <div key={i} className={c.fit} style={{ width: PAGE_W * scale, height: PAGE_H * scale }}>
              <div style={{ transform: `scale(${scale})`, transformOrigin: '0 0', width: PAGE_W, height: PAGE_H }}>
                <CatalogPage page={page} number={i + 1} ctx={{ settings: data.settings, plan, url: data.url, today }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
