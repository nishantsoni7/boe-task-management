'use client'

// ── WHAT WAS ASKED OF OPERATIONS (owner, 14 Dec 2026) ────────────────────────
//
// Drawn under the title row of the one "PI Vn awaiting operations review" notice
// (layout: owner, 25 Dec 2026): on the left the salesperson's reason, who changed
// the PI and when, and the Order value; on the right every change against the
// version it replaced, each product named once. Read under the
// viewer's own access: the version in force from the live PI rows, the one it
// replaced from its captured copy (order_pi_version_detail).

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { diffPi, normalizePi, type NormalizedPi } from '@/lib/orders/piEdit'
import { loadPiContentAsViewer } from '@/components/orders/PiEditor'
import { normalizeVersionContent } from '@/components/orders/PiVersionsPanel'
import { PiImageViewer } from '@/components/orders/piPreview'
import { viewerNav, type PiViewerItem } from '@/lib/pi/previewView'
import { revisionChangeRows, revisionValue, type RevisionChangeRow } from '@/lib/orders/piRevisionWithdraw'

type Pair = { before: NormalizedPi; after: NormalizedPi } | 'loading' | 'failed'

/** The old and new photo of every line whose photo changed, by the change row's `group`. */
function changedPhotos(before: NormalizedPi, after: NormalizedPi) {
  const was = new Map(before.lines.map(l => [l.id, l.photo]))
  return new Map(after.lines.filter(l => was.has(l.id) && was.get(l.id) !== l.photo)
    .map(l => [`l:${l.id}`, { was: was.get(l.id) ?? null, now: l.photo }]))
}

export function PiRevisionChanges({ supabase, submissionId, previous, current, changedLine, reason, onOpenFull }: {
  supabase: SupabaseClient
  submissionId: string
  /** The version this one replaced. */
  previous: { id: string; versionNumber: number }
  current: number
  /** "X · when", who changed the PI, or null when unknown. */
  changedLine: string | null
  /** The salesperson's reason for the change. */
  reason: string | null
  /** Opens the full revised PI with its photos. */
  onOpenFull?: () => void
}) {
  const [pair, setPair] = useState<Pair>('loading')
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({})
  useEffect(() => {
    let live = true
    void (async () => {
      const [now, before] = await Promise.all([
        loadPiContentAsViewer(supabase, submissionId),
        supabase.rpc('order_pi_version_detail', { p_version_id: previous.id }),
      ])
      if (!live) return
      const b = before.error ? null : normalizeVersionContent(before.data as { source: string; content: Record<string, unknown> | null })
      if (!now || !b) { setPair('failed'); return }
      const after = normalizePi(now)
      setPair({ before: b, after })
      const paths = [...changedPhotos(b, after).values()].flatMap(p => [p.was, p.now]).filter((p): p is string => !!p)
      if (paths.length === 0) return
      // A photo that cannot be signed keeps its words ("Previous photo").
      const { data } = await supabase.storage.from('order-files').createSignedUrls(paths, 3600)
      if (live && data) setPhotoUrls(Object.fromEntries(data.filter(x => x.signedUrl && x.path).map(x => [x.path as string, x.signedUrl as string])))
    })()
    return () => { live = false }
  }, [supabase, submissionId, previous.id])

  return <PiRevisionView pair={pair} previous={previous.versionNumber} current={current} changedLine={changedLine} reason={reason} onOpenFull={onOpenFull} photoUrls={photoUrls} />
}

/** The drawing, apart from the reading. */
export function PiRevisionView({ pair, previous, current, changedLine, reason, onOpenFull, photoUrls = {} }: {
  pair: Pair
  previous: number
  current: number
  changedLine: string | null
  reason: string | null
  onOpenFull?: () => void
  /** Signed addresses of the changed photos, by stored path. */
  photoUrls?: Record<string, string>
}) {
  const [viewing, setViewing] = useState<string | null>(null)
  const openedFrom = useRef<HTMLElement | null>(null)
  const read = typeof pair === 'object' ? pair : null
  const rows = read ? revisionChangeRows(diffPi(read.before, read.after), previous) : []
  const value = read ? revisionValue(read.before.grandTotal, read.after.grandTotal) : null
  const groups: RevisionChangeRow[][] = []
  for (const r of rows) {
    const last = groups[groups.length - 1]
    if (last && last[0].group === r.group) last.push(r)
    else groups.push([r])
  }
  // The changed photos, old then new, line by line: the order the full-size viewer steps through.
  const photos = read ? changedPhotos(read.before, read.after) : new Map<string, { was: string | null; now: string | null }>()
  const items: PiViewerItem[] = rows.filter(r => r.what === 'Photo').flatMap((r, row) => (['was', 'now'] as const).flatMap(side => {
    const path = photos.get(r.group)?.[side]
    const url = path ? photoUrls[path] : undefined
    const roleLabel = side === 'was' ? `Previous photo (PI V${previous})` : `New photo (PI V${current})`
    return url ? [{ key: `${r.id}:${side}`, row, role: 'representative' as const, roleLabel, sequence: '—', name: r.product, url, label: `View ${roleLabel} of ${r.product}` }] : []
  }))
  const at = items.findIndex(i => i.key === viewing)
  const nav = viewerNav(Math.max(at, 0), items.length)
  const step = (index: number | null) => { if (index !== null) setViewing(items[index]?.key ?? null) }
  const closeViewer = () => { setViewing(null); openedFrom.current?.focus() }
  const cell = (r: RevisionChangeRow, side: 'was' | 'now') => {
    const item = items.find(i => i.key === `${r.id}:${side}`)
    if (!item) return r[side]
    return (
      <button type="button" className="pi-rev-photo" aria-label={item.label}
        onClick={e => { openedFrom.current = e.currentTarget; setViewing(item.key) }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={item.url} alt="" loading="lazy" />
      </button>
    )
  }
  return (
    <div className="pi-rev" data-pi-revision-changes="true">
      <div className="pi-rev-side">
        <div>
          <h3>Reason for the change</h3>
          <p className="pi-rev-reason">{reason ?? 'No reason was given.'}</p>
          {changedLine && <p className="pi-rev-by">{changedLine}</p>}
        </div>
        {value && (
          <div>
            <h3>Order value</h3>
            <p className="pi-rev-value">
              {value.delta && <><span>{value.was}</span><span aria-label="changed to">→</span></>}
              <strong>{value.now}</strong>
            </p>
            <p className="pi-rev-by">{value.delta ? `${value.delta} from PI V${previous}` : `Same as PI V${previous}`}</p>
          </div>
        )}
      </div>
      <div className="pi-rev-main">
        <div className="pi-rev-bar">
          <h3>{rows.length > 0 ? `${rows.length} change${rows.length === 1 ? '' : 's'} from PI V${previous}` : `Changes from PI V${previous}`}</h3>
          {onOpenFull && <button type="button" className="pi-rev-open" onClick={onOpenFull}>Open full PI V{current} with photos</button>}
        </div>
        {pair === 'loading' && <p className="pi-rev-by">Reading the changes…</p>}
        {pair === 'failed' && <p className="pi-rev-by">The list of changes could not be read just now. Open the full PI to see them.</p>}
        {read && rows.length === 0 && <p className="pi-rev-by">No change to the products or figures was found.</p>}
        {rows.length > 0 && (
          <table className="pi-rev-table">
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">What changed</th>
                <th scope="col">Was (PI V{previous})</th>
                <th scope="col">Change to (PI V{current})</th>
              </tr>
            </thead>
            {groups.map(group => (
              <tbody key={group[0].id}>
                {group.map((r, i) => (
                  <tr key={r.id}>
                    {i === 0 && <th scope="rowgroup" rowSpan={group.length}>{r.product}</th>}
                    <td>{r.what}</td>
                    <td data-label="Was">{cell(r, 'was')}</td>
                    <td data-label="Now">{cell(r, 'now')}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        )}
      </div>
      {/* On the body: the notice clips what it holds. */}
      {at >= 0 && createPortal(
        <PiImageViewer item={items[at]} nav={nav} onClose={closeViewer}
          onPrev={() => step(nav.prevIndex)} onNext={() => step(nav.nextIndex)} />,
        document.body,
      )}
    </div>
  )
}
