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
import { diffPi, normalizePi, type NormalizedLine, type NormalizedPi } from '@/lib/orders/piEdit'
import { loadPiContentAsViewer } from '@/components/orders/PiEditor'
import { normalizeVersionContent } from '@/components/orders/PiVersionsPanel'
import { PiImageViewer } from '@/components/orders/piPreview'
import { viewerNav, type PiViewerItem } from '@/lib/pi/previewView'
import { revisionChangeRows, revisionValue, type RevisionChangeRow } from '@/lib/orders/piRevisionWithdraw'

type Pair = { before: NormalizedPi; after: NormalizedPi } | 'loading' | 'failed'

type Picture = { path: string; title: string; note: string; mark: 'New' | 'Removed' | null }
type Sides = Record<'was' | 'now', Picture[]>

/** The same file, wherever it now stands in the list: a stored name ends in the picture's own fingerprint. */
const fileOf = (path: string) => path.split('-').pop()

/** The pictures of every change that is about pictures, by the change row's `id`. */
function changedPictures(before: NormalizedPi, after: NormalizedPi): Map<string, Sides> {
  const found = new Map<string, Sides>()
  const old = new Map(before.lines.map(l => [l.id, l]))
  for (const now of after.lines) {
    const was = old.get(now.id)
    if (!was) continue
    if (was.photo !== now.photo) {
      const photo = (path: string | null, title: string): Picture[] => (path ? [{ path, title, note: '', mark: null }] : [])
      found.set(`l:${now.id}:Photo`, { was: photo(was.photo, 'Previous photo'), now: photo(now.photo, 'New photo') })
    }
    const strip = (l: NormalizedLine, other: NormalizedLine, mark: 'New' | 'Removed'): Picture[] => l.pictures.map((path, i) => ({
      path, title: `Customization picture ${i + 1} of ${l.pictures.length}`, note: l.pictureNotes[i] ?? '',
      mark: other.pictures.some(p => fileOf(p) === fileOf(path)) ? null : mark,
    }))
    const sides = { was: strip(was, now, 'Removed'), now: strip(now, was, 'New') }
    if (was.pictures.join('|') !== now.pictures.join('|')) found.set(`l:${now.id}:Customization pictures`, sides)
    else {
      const reworded = (_: Picture, i: number) => (was.pictureNotes[i] ?? '') !== (now.pictureNotes[i] ?? '')
      if (now.pictures.some((_, i) => reworded(sides.now[i], i))) {
        found.set(`l:${now.id}:Customization picture notes`, { was: sides.was.filter(reworded), now: sides.now.filter(reworded) })
      }
    }
  }
  return found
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
      const paths = [...new Set([...changedPictures(b, after).values()].flatMap(s => [...s.was, ...s.now]).map(p => p.path))]
      if (paths.length === 0) return
      // A picture that cannot be signed keeps its words ("Previous photo").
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
  /** Signed addresses of the changed pictures, by stored path. */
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
  // The changed pictures, old then new, row by row: the order the full-size viewer steps through.
  const pictures = read ? changedPictures(read.before, read.after) : new Map<string, Sides>()
  const keyOf = (r: RevisionChangeRow, side: 'was' | 'now', i: number) => `${r.id}:${side}:${i}`
  const items: PiViewerItem[] = rows.flatMap((r, row) => (['was', 'now'] as const).flatMap(side => (pictures.get(r.id)?.[side] ?? []).flatMap((p, i) => {
    const url = photoUrls[p.path]
    const roleLabel = `${p.title} (PI V${side === 'was' ? previous : current})`
    return url ? [{ key: keyOf(r, side, i), row, role: r.what === 'Photo' ? 'representative' as const : 'customization' as const, roleLabel, sequence: '—',
      name: p.note ? `${r.product}: ${p.note}` : r.product, url, label: `View ${roleLabel} of ${r.product}` }] : []
  })))
  const at = items.findIndex(i => i.key === viewing)
  const nav = viewerNav(Math.max(at, 0), items.length)
  const step = (index: number | null) => { if (index !== null) setViewing(items[index]?.key ?? null) }
  const closeViewer = () => { setViewing(null); openedFrom.current?.focus() }
  const cell = (r: RevisionChangeRow, side: 'was' | 'now') => {
    const shown = pictures.get(r.id)?.[side] ?? []
    if (!shown.some(p => photoUrls[p.path])) return r[side]
    return (
      <span className="pi-rev-photos">
        {shown.map((p, i) => {
          const item = items.find(x => x.key === keyOf(r, side, i))
          return (
            <span key={i} className="pi-rev-pic">
              {item ? (
                <button type="button" className="pi-rev-photo" aria-label={item.label}
                  onClick={e => { openedFrom.current = e.currentTarget; setViewing(item.key) }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={item.url} alt="" loading="lazy" />
                </button>
              ) : <span>{p.title}</span>}
              {p.mark && <strong data-mark={p.mark}>{p.mark}</strong>}
              {(p.note || r.what === 'Customization picture notes') && <span>{p.note || 'No note'}</span>}
            </span>
          )
        })}
      </span>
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
