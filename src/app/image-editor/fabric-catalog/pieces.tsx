'use client'

// Parts of the Fabric Catalog Images page that hold no work of their own.

import { useEffect, useState } from 'react'
import { Check, ImagePlus, Loader2, MoveRight, Undo2 } from 'lucide-react'
import { colors } from '@/lib/tokens'
import type { Quad } from '@/lib/fabricCatalog/engine'
import { MAX_SIDE, MIN_SIDE, sideProblem } from '@/lib/fabricCatalog/files'
import { type Made, type Marks, boxOf } from '@/lib/fabricCatalog/browser'
import { MarkFabric } from './MarkFabric'
import s from './fabricCatalog.module.css'

const KINDS = { stripes: 'Stripes', repeat: 'Repeating pattern', plain: 'Plain or textured', print: 'Large print, no full repeat seen' }
export const STATUS = {
  PASS: { label: 'Pass', badge: 'boe-badge-completed', text: 'All measured checks passed. Small specks are cleaned by the tool; look for anything it missed.' },
  'NEEDS REVIEW': { label: 'Needs review', badge: 'boe-badge-waiting', text: 'Compare it closely with the photo.' },
  'LOW RESOLUTION': { label: 'Low resolution', badge: 'boe-badge-waiting', text: 'The photo is too small for a sharp picture at this size.' },
}
const chosen = { borderColor: colors.brand, color: colors.brandInk, background: colors.brandTint, fontWeight: 600 } as const

export function EmptyState({ over, onChoose }: { over: boolean; onChoose: () => void }) {
  return (
    <div className={`${s.empty}${over ? ` ${s.over}` : ''}`}>
      <div>
        <h2>Turn a shade card into catalog pictures</h2>
        <p>Drop a photo of the card page here. Every shade on it is found, straightened and made into its own square picture, from the real fabric in your photo.</p>
        <button type="button" className={`boe-btn boe-btn-primary ${s.big}`} onClick={onChoose}><ImagePlus />Choose photos</button>
        <ul className={s.tips}>
          {['Shoot from straight above, in even light, with the page flat.', 'Show the whole page. Single swatches work too.', 'You check every picture before anything is saved.'].map(t => <li key={t}><Check size={16} aria-hidden />{t}</li>)}
        </ul>
      </div>
      <div className={s.sample} aria-hidden>
        <div className={s.sampleCard}>
          <svg viewBox="0 0 120 150">
            <rect x="1" y="1" width="118" height="148" rx="6" fill="#fff" stroke={colors.borderMed} strokeWidth="2" />
            <rect x="12" y="14" width="44" height="28" fill="#C9B48F" /><rect x="64" y="14" width="44" height="28" fill="#8C8379" />
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(i => <rect key={i} x={12 + i * 8} y="56" width="8" height="28" fill={['#B9472E', '#E9DFCB', '#8C8379'][i % 3]} />)}
            <rect x="12" y="98" width="44" height="28" fill="#6E7F76" /><rect x="64" y="98" width="44" height="28" fill="#335A86" />
          </svg>
        </div>
        <MoveRight className={s.arrow} size={32} />
        <div className={s.sampleOut}>
          <svg viewBox="0 0 96 96">
            <defs><clipPath id="fabric-sample"><rect width="96" height="96" rx="6" /></clipPath></defs>
            <g clipPath="url(#fabric-sample)">{[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(i => <rect key={i} x={i * 8} width="8.2" height="96" fill={['#B9472E', '#E9DFCB', '#8C8379'][i % 3]} />)}</g>
          </svg>
        </div>
      </div>
    </div>
  )
}

export type Size = { own: boolean; width: string; height: string }
export const startSize: Size = { own: false, width: '1000', height: '1000' }
export const sizeOf = (z: Size) => ({ w: Number(z.width), h: Number(z.height), problem: sideProblem(Number(z.width)) ?? sideProblem(Number(z.height)) })

export function SizePicker({ size, onSize, busy }: { size: Size; onSize: (z: Size) => void; busy: boolean }) {
  const { w, h, problem } = sizeOf(size)
  return (
    <>
      <div className="boe-input-label" id="fabric-size">Picture size in pixels</div>
      <div role="group" aria-labelledby="fabric-size" className={s.sizes}>
        {[1000, 2000, 0].map(n => {
          const on = n ? !size.own && w === n : size.own
          return <button key={n} type="button" className="boe-chip" aria-pressed={on} disabled={busy} onClick={() => onSize(n ? { own: false, width: String(n), height: String(n) } : { ...size, own: true })} style={on ? chosen : undefined}>{n ? `${n} x ${n}` : 'Own size'}</button>
        })}
      </div>
      {size.own && (
        <div className={s.own}>
          <label><span className="boe-input-label">Width</span><input className="boe-input" type="number" min={MIN_SIDE} max={MAX_SIDE} value={size.width} disabled={busy} aria-invalid={!!sideProblem(w)} onChange={e => onSize({ ...size, width: e.target.value })} /></label>
          <label><span className="boe-input-label">Height</span><input className="boe-input" type="number" min={MIN_SIDE} max={MAX_SIDE} value={size.height} disabled={busy} aria-invalid={!!sideProblem(h)} onChange={e => onSize({ ...size, height: e.target.value })} /></label>
          {problem && <div className="boe-field-error" role="alert" style={{ gridColumn: '1 / -1' }}>{problem}</div>}
        </div>
      )}
    </>
  )
}

/** One swatch enlarged, to correct its corners, mark stains or say that it is folded. */
export function Fix({ url, w, h, marks, first, busy, onMarks, children }: { url: string; w: number; h: number; marks: Marks; first: Quad; busy: boolean; onMarks: (m: Marks) => void; children: React.ReactNode }) {
  const { folded, spots, quad, square } = marks
  const [stains, setStains] = useState(false)
  // The part shown stays still while a corner is dragged; folded cloth needs its whole surroundings.
  const [view, setView] = useState(() => (folded ? { x: 0, y: 0, w, h } : boxOf(quad, { w, h }, 0.12)))
  const tapping = stains && !folded && !busy
  const lie = () => {
    if (folded) { setView(boxOf(first, { w, h }, 0.12)); onMarks({ quad: first, spots: [], folded: false, square }); return }
    const xs = first.map(p => p.x), ys = first.map(p => p.y), x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2, r = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 0.15
    setStains(false); setView(boxOf(first, { w, h }, 0.12))
    onMarks({ quad: [{ x: x - r, y: y - r }, { x: x + r, y: y - r }, { x: x + r, y: y + r }, { x: x - r, y: y + r }], spots: [], folded: true, square })
  }
  return (
    <>
      <div className={s.fixBar}>
        <div role="group" aria-label="What to fix" className={s.sizes} style={{ margin: 0 }}>
          <button type="button" className="boe-chip" aria-pressed={!tapping} style={tapping ? undefined : chosen} disabled={busy} onClick={() => setStains(false)}>Move the corners</button>
          {!folded && <button type="button" className="boe-chip" aria-pressed={tapping} style={tapping ? chosen : undefined} disabled={busy} onClick={() => setStains(true)}>Mark stains{spots.length ? ` (${spots.length})` : ''}</button>}
        </div>
        <p>{folded ? 'Put the corners round one full repeat, each on the same point of the pattern, where the cloth is flattest.' : tapping ? 'Tap each stain or loose thread. Tap a mark again to remove it.' : 'Keep only clean fabric inside: no paper, print or cut edge.'}</p>
        {children}
      </div>
      <MarkFabric url={url} w={w} h={h} view={view} quad={quad} onQuad={q => onMarks({ ...marks, quad: q })} spots={spots} onSpots={x => onMarks({ ...marks, spots: x })} marking={tapping} disabled={busy} shade={folded ? 0.15 : 0.45} />
      <div className={s.stageFoot}>
        <button type="button" className="boe-btn boe-btn-text" disabled={busy} onClick={() => { setView(boxOf(first, { w, h }, 0.12)); onMarks({ quad: first, spots: [], folded: false, square }) }}><Undo2 />Back to the first box</button>
        <span style={{ display: 'flex', gap: 16, alignItems: 'center', fontSize: 13 }}>
          {folded && <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={square} disabled={busy} onChange={e => onMarks({ ...marks, square: e.target.checked })} />The repeat is square</label>}
          <button type="button" className="boe-btn boe-btn-text" disabled={busy} onClick={lie}>{folded ? 'It lies flat after all' : 'This fabric is folded or draped'}</button>
        </span>
      </div>
    </>
  )
}

/** An address for a file made in the page, released when it is no longer shown. */
export function useBlobUrl(blob: Blob | undefined) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!blob) return
    const u = URL.createObjectURL(blob)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address must be made and released together
    setUrl(u)
    return () => { URL.revokeObjectURL(u); setUrl('') }
  }, [blob])
  return url
}

export const Spinner = ({ size = 16 }: { size?: number }) => <Loader2 size={size} className="boe-spin" color={colors.brand} aria-hidden />

export function Why({ made: { w, h, report: r } }: { made: Made }) {
  const worst = Math.max(r.colour.overall, ...r.colour.groups.map(g => g.difference))
  const figures = [
    ['Fabric', KINDS[r.kind]], ['Size', `${w} x ${h} JPG`], ['Colour', `${worst.toFixed(1)} difference from your photo (limit 2)`],
    ['Pattern', r.alignment ? `Usually within ${Math.max(0.1, r.alignment.typical).toFixed(1)} px, worst ${r.alignment.worst.toFixed(1)} px` : 'No repeat to measure'],
    ['Extended', r.patches ? `Yes, with ${r.patches} pieces of the same fabric` : 'No, a plain crop of your photo'],
  ]
  return (
    <div className={s.why}>
      {r.notes.length ? <ul style={{ marginTop: 0 }}>{r.notes.map(n => <li key={n}>{n}</li>)}</ul> : <p>{STATUS[r.status].text}</p>}
      <details><summary>Measured figures</summary><dl className={s.figures}>{figures.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></details>
    </div>
  )
}
