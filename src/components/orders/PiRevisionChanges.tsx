'use client'

// ── EVERY CHANGE THAT IS NOT SETTLED YET (owner, 14 Dec 2026; one list, 29 Dec 2026) ──
//
// Drawn inside the Order page's PI changes card: every change against the version Operations
// last had, whether it came in with the version they are reading or with the one still waiting
// for the approver, each product named once. Read under the viewer's own access: the version in
// force from the live PI rows, the others from order_pi_version_detail.

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { diffPi, normalizePi, type NormalizedLine, type NormalizedPi } from '@/lib/orders/piEdit'
import { loadPiContentAsViewer } from '@/components/orders/PiEditor'
import { normalizeVersionContent } from '@/components/orders/PiVersionsPanel'
import { PiImageViewer } from '@/components/orders/piPreview'
import { viewerNav, type PiViewerItem } from '@/lib/pi/previewView'
import { changedProductCode, formatOrderProductCode, loadOrderProductCodes } from '@/lib/orders/orderProductCodes'
import styles from '@/app/orders/[id]/orderPage.module.css'
import { revisionChangeRows, revisionValue, type RevisionChangeRow } from '@/lib/orders/piRevisionWithdraw'

/**
 * `live`: the version in force, when a later one is waiting on top of it ("Came in" is told from it).
 * `codes`: each line's permanent Order code (556-BE0001) by line id; null when they could not be read.
 */
type Pair = { before: NormalizedPi; after: NormalizedPi; codes: ReadonlyMap<string, string> | null; live?: NormalizedPi; unread?: boolean } | 'loading' | 'failed'

/** The code of the product a row is about; null for the whole PI. */
const rowCode = (group: string, codes: ReadonlyMap<string, string> | null): string | null =>
  group === 'pi' ? null : changedProductCode(codes, group.slice(2), group.startsWith('a:'))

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

export function PiRevisionChanges({ supabase, orderId, orderNumber, submissionId, previous, current, waiting = null, onOpenFull }: {
  supabase: SupabaseClient
  orderId: string
  orderNumber: string
  submissionId: string
  /** The version the changes are counted from; id null: the version in force. */
  previous: { id: string | null; versionNumber: number }
  /** The version in force. */
  current: number
  /** A later version, edited in the app, that waits for the approver on top of it. */
  waiting?: { id: string; versionNumber: number } | null
  /** Opens the full PI in force with its photos. */
  onOpenFull?: () => void
}) {
  const [pair, setPair] = useState<Pair>('loading')
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({})
  const waitingId = waiting?.id ?? null
  useEffect(() => {
    let alive = true
    const version = async (id: string | null) => {
      if (!id) return null
      const { data, error } = await supabase.rpc('order_pi_version_detail', { p_version_id: id })
      if (error) return null
      const detail = data as { source: string; content: Record<string, unknown> | null }
      return { pi: normalizeVersionContent(detail), codes: (detail.content?.codes ?? {}) as Record<string, number> }
    }
    void (async () => {
      const [content, oldVersion, nextVersion, liveCodes] = await Promise.all([
        loadPiContentAsViewer(supabase, submissionId), version(previous.id), version(waitingId),
        loadOrderProductCodes(supabase, orderId, orderNumber),
      ])
      if (!alive) return
      const old = oldVersion?.pi ?? null
      const next = nextVersion?.pi ?? null
      const live = content ? normalizePi(content) : null
      const before = previous.id ? old : live
      // A waiting version that cannot be read must not pass for "no change": the version in force's own changes
      // stay, and the missing ones are said.
      const unread = !!waitingId && !next
      if (!before || !live || (unread && !previous.id)) { setPair('failed'); return }
      const after = next ?? live
      // A line already removed holds its code only in the version that had it.
      const codes = liveCodes && new Map([
        ...Object.entries(oldVersion?.codes ?? {}).flatMap(([id, n]) => {
          const code = formatOrderProductCode(orderNumber, Number(n))
          return code ? [[id, code] as const] : []
        }),
        ...liveCodes,
      ])
      setPair({ before, after, codes, live: next ? live : undefined, unread })
      const paths = [...new Set([...changedPictures(before, after).values()].flatMap(s => [...s.was, ...s.now]).map(p => p.path))]
      if (paths.length === 0) return
      // A picture that cannot be signed keeps its words ("Previous photo").
      const { data } = await supabase.storage.from('order-files').createSignedUrls(paths, 3600)
      if (alive && data) setPhotoUrls(Object.fromEntries(data.filter(x => x.signedUrl && x.path).map(x => [x.path as string, x.signedUrl as string])))
    })()
    return () => { alive = false }
  }, [supabase, orderId, orderNumber, submissionId, previous.id, waitingId])

  return <PiRevisionView pair={pair} previous={previous.versionNumber} current={current} waiting={waiting?.versionNumber ?? null} onOpenFull={onOpenFull} photoUrls={photoUrls} />
}

/** The drawing, apart from the reading. */
export function PiRevisionView({ pair, previous, current, waiting: asked = null, onOpenFull, photoUrls = {} }: {
  pair: Pair
  previous: number
  current: number
  waiting?: number | null
  onOpenFull?: () => void
  /** Signed addresses of the changed pictures, by stored path. */
  photoUrls?: Record<string, string>
}) {
  const [viewing, setViewing] = useState<string | null>(null)
  const openedFrom = useRef<HTMLElement | null>(null)
  const read = typeof pair === 'object' ? pair : null
  const waiting = read?.unread ? null : asked
  const latest = waiting ?? current
  const value = read ? revisionValue(read.before.grandTotal, read.after.grandTotal, read.after.usdRate) : null
  const rows = read ? revisionChangeRows(diffPi(read.before, read.after), previous) : []
  // The Order value follows from the lines; it is said once, last, when it moved.
  if (value?.delta) rows.push({ id: 'value', group: 'pi', product: 'Whole PI', what: 'Order value', was: value.was, now: value.now })
  // A change came in with the version in force when that version already says the same.
  const inForce = new Map<string, string>()
  if (read?.live && waiting !== null && previous !== current) {
    for (const r of revisionChangeRows(diffPi(read.before, read.live), previous)) inForce.set(r.id, r.now)
    inForce.set('value', revisionValue(read.before.grandTotal, read.live.grandTotal, read.live.usdRate)?.now ?? '')
  }
  const livePictures = read?.live && inForce.size > 0 ? changedPictures(read.before, read.live) : null
  const groups: RevisionChangeRow[][] = []
  for (const r of rows) {
    const last = groups[groups.length - 1]
    if (last && last[0].group === r.group) last.push(r)
    else groups.push([r])
  }
  // The changed pictures, old then new, row by row: the order the full-size viewer steps through.
  const pictures = read ? changedPictures(read.before, read.after) : new Map<string, Sides>()
  const cameIn = (r: RevisionChangeRow) => {
    const paths = (m: Map<string, Sides> | null) => (m?.get(r.id)?.now ?? []).map(p => p.path + p.note).join('|')
    return waiting === null || (inForce.get(r.id) === r.now && paths(livePictures) === paths(pictures)) ? current : waiting
  }
  const keyOf = (r: RevisionChangeRow, side: 'was' | 'now', i: number) => `${r.id}:${side}:${i}`
  const items: PiViewerItem[] = rows.flatMap((r, row) => (['was', 'now'] as const).flatMap(side => (pictures.get(r.id)?.[side] ?? []).flatMap((p, i) => {
    const url = photoUrls[p.path]
    const roleLabel = `${p.title} (PI V${side === 'was' ? previous : latest})`
    return url ? [{ key: keyOf(r, side, i), row, role: r.what === 'Photo' ? 'representative' as const : 'customization' as const, roleLabel, sequence: rowCode(r.group, read?.codes ?? null) ?? '—',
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
  /** A changed product photo sits under the product's name, old beside new, once both can be shown. */
  const lifted = (group: RevisionChangeRow[]) => {
    const photo = group.find(r => r.what === 'Photo')
    const sides = photo && pictures.get(photo.id)
    return photo && group.length > 1 && sides && [...sides.was, ...sides.now].length === 2
      && [...sides.was, ...sides.now].every(p => photoUrls[p.path]) ? photo : null
  }
  return (
    <div className={styles.diff} data-pi-revision-changes="true">
      {pair === 'loading' && <p className={styles.quiet}>Reading the changes…</p>}
      {pair === 'failed' && <p className={styles.quiet}>The list of changes could not be read just now. Open the full PI to see them.</p>}
      {read?.unread && <p className={styles.quiet}>The changes of V{asked} could not be read just now. These are V{current}’s only.</p>}
      {read && rows.length === 0 && <p className={styles.quiet}>No change to the products or figures was found.</p>}
      {rows.length > 0 && (
        <table className={styles.diffTable}>
          <thead>
            <tr>
              <th scope="col">All changes since V{previous}</th>
              <th scope="col">What</th>
              <th scope="col">Was</th>
              <th scope="col">Now</th>
              <th scope="col" className={styles.cameIn}>Came in</th>
            </tr>
          </thead>
          {groups.map(group => {
            const photo = lifted(group)
            const code = rowCode(group[0].group, read?.codes ?? null)
            const shown = group.filter(r => r !== photo)
            return (
              <tbody key={group[0].id}>
                {shown.map((r, i) => (
                  <tr key={r.id}>
                    {i === 0 && (
                      <th scope="rowgroup" rowSpan={shown.length + (photo ? 1 : 0)}>
                        {code && <div className="order-product-code">{code}</div>}
                        {r.product}
                        {photo && (
                          <div className={styles.pair}>
                            <figure>{cell(photo, 'was')}V{previous}</figure>
                            <span aria-hidden="true">→</span>
                            <figure>{cell(photo, 'now')}V{cameIn(photo)}</figure>
                          </div>
                        )}
                      </th>
                    )}
                    <td className={styles.what}>{r.what}</td>
                    <td className={styles.was} data-label="Was">{cell(r, 'was')}</td>
                    <td className={styles.now} data-label="Now">
                      {cell(r, 'now')}{r.id === 'value' && value?.delta && <small> ({value.delta})</small>}
                    </td>
                    <td className={styles.cameIn}>V{cameIn(r)}</td>
                  </tr>
                ))}
                {photo && <tr aria-hidden="true"><td colSpan={4} className={styles.fill} /></tr>}
              </tbody>
            )
          })}
        </table>
      )}
      {onOpenFull && <button type="button" className={styles.link} onClick={onOpenFull}>Open full PI V{current} with photos</button>}
      {/* On the body: the card clips what it holds. */}
      {at >= 0 && createPortal(
        <PiImageViewer item={items[at]} nav={nav} onClose={closeViewer}
          onPrev={() => step(nav.prevIndex)} onNext={() => step(nav.nextIndex)} />,
        document.body,
      )}
    </div>
  )
}
