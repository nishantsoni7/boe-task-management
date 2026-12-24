'use client'

// The pieces that one photo and many photos share: marking the fabric, choosing the size, reading the result.

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { colors } from '@/lib/tokens'
import type { Quad } from '@/lib/fabricCatalog/engine'
import { MAX_SIDE, MIN_SIDE, sideProblem } from '@/lib/fabricCatalog/files'
import { type Made, type Marks, type Photo, flatMarks } from '@/lib/fabricCatalog/browser'
import { MarkFabric } from './MarkFabric'

const SIZES = [1000, 2000] as const
const KINDS = { stripes: 'Stripes', repeat: 'Repeating pattern', plain: 'Plain or textured', print: 'Large print, no full repeat seen' }
export const STATUS = {
  PASS: { label: 'Pass', badge: 'boe-badge-completed', text: 'All measured checks passed. Look once for stains, and compare it with the real fabric before you publish.' },
  'NEEDS REVIEW': { label: 'Needs review', badge: 'boe-badge-waiting', text: 'Look at it closely before you use it. The reason is below.' },
  'LOW RESOLUTION': { label: 'Low resolution', badge: 'boe-badge-waiting', text: 'The photo is too small for a sharp picture at this size.' },
}

export const heading = { margin: '0 0 4px', fontSize: 16, fontFamily: 'var(--boe-font-heading)' } as const
export const help = { margin: '0 0 12px', fontSize: 13, color: colors.secondary, lineHeight: 1.5 } as const
export const twoColumns = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 16, alignItems: 'start' } as const
const chosen = { borderColor: colors.brand, color: colors.brandInk, fontWeight: 600 } as const

export function Marking({ photo, marks, onMarks, busy, children }: { photo: Photo; marks: Marks; onMarks: (m: Marks) => void; busy: boolean; children?: React.ReactNode }) {
  const [marking, setMarking] = useState(false)
  const { folded, spots, square } = marks, tapping = marking && !folded && !busy
  const lie = (isFolded: boolean) => {
    if (isFolded === folded) return
    const s = Math.min(photo.w, photo.h) * 0.1, x = photo.w / 2, y = photo.h / 2
    setMarking(false)
    onMarks({ ...flatMarks(isFolded ? [{ x: x - s, y: y - s }, { x: x + s, y: y - s }, { x: x + s, y: y + s }, { x: x - s, y: y + s }] : photo.guess), folded: isFolded, square })
  }
  return (
    <>
      <div role="group" aria-label="How the fabric lies" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '8px 0' }}>
        {[false, true].map(v => (
          <button key={String(v)} type="button" className="boe-chip" aria-pressed={folded === v} disabled={busy} onClick={() => lie(v)} style={folded === v ? chosen : undefined}>
            {v ? 'Folded or draped' : 'Lies flat'}
          </button>
        ))}
      </div>
      <p style={help}>
        {folded ? 'Put the four corners round one full repeat, each on the same point of the pattern, for example the middle of four white squares. Choose the flattest, sharpest place.' : tapping ? 'Tap each stain or loose thread. Tap a mark again to remove it.' : 'Drag the four corners so only clean fabric is inside. Leave out paper, labels and cut edges.'}
      </p>
      <MarkFabric url={photo.url} w={photo.w} h={photo.h} quad={marks.quad} onQuad={(quad: Quad) => onMarks({ ...marks, quad })} spots={spots} onSpots={s => onMarks({ ...marks, spots: s })} marking={tapping} disabled={busy} shade={folded ? 0.15 : 0.45} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
        {folded ? (
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
            <input type="checkbox" checked={square} disabled={busy} onChange={e => onMarks({ ...marks, square: e.target.checked })} />The repeat is square
          </label>
        ) : <button type="button" className={`boe-btn ${tapping ? 'boe-btn-primary' : 'boe-btn-secondary'}`} aria-pressed={tapping} disabled={busy} onClick={() => setMarking(!marking)}>
          {tapping ? 'Done marking' : `Mark stains${spots.length ? ` (${spots.length})` : ''}`}
        </button>}
        {children}
      </div>
    </>
  )
}

export type Size = { own: boolean; width: string; height: string }
export const startSize: Size = { own: false, width: '1000', height: '1000' }
export const sizeOf = (s: Size) => ({ w: Number(s.width), h: Number(s.height), problem: sideProblem(Number(s.width)) ?? sideProblem(Number(s.height)) })

export function SizePicker({ size, onSize, busy }: { size: Size; onSize: (s: Size) => void; busy: boolean }) {
  const { w, h, problem } = sizeOf(size)
  return (
    <>
      <div className="boe-input-label" id="fabric-size">Size in pixels</div>
      <div role="group" aria-labelledby="fabric-size" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        {[...SIZES, 0].map(s => {
          const on = s ? !size.own && w === s : size.own
          return (
            <button key={s} type="button" className="boe-chip" aria-pressed={on} disabled={busy} onClick={() => onSize(s ? { own: false, width: String(s), height: String(s) } : { ...size, own: true })} style={on ? chosen : undefined}>
              {s ? `${s} x ${s}` : 'Own size'}
            </button>
          )
        })}
      </div>
      {size.own && (
        <div style={{ marginBottom: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label><span className="boe-input-label">Width</span><input className="boe-input" type="number" min={MIN_SIDE} max={MAX_SIDE} value={size.width} disabled={busy} aria-invalid={!!sideProblem(w)} onChange={e => onSize({ ...size, width: e.target.value })} /></label>
            <label><span className="boe-input-label">Height</span><input className="boe-input" type="number" min={MIN_SIDE} max={MAX_SIDE} value={size.height} disabled={busy} aria-invalid={!!sideProblem(h)} onChange={e => onSize({ ...size, height: e.target.value })} /></label>
          </div>
          {problem && <div className="boe-field-error" role="alert">{problem}</div>}
        </div>
      )}
    </>
  )
}

export function Working({ step, done }: { step: string; done: number }) {
  return (
    <>
      <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, marginBottom: 8 }}>
        <Loader2 size={16} className="boe-spin" color={colors.brand} />{step}...
      </div>
      <div style={{ height: 6, borderRadius: 3, background: colors.float, overflow: 'hidden', marginBottom: 12 }}>
        <div style={{ width: `${Math.max(3, done * 100)}%`, height: '100%', background: colors.brand, transition: 'width 400ms' }} />
      </div>
    </>
  )
}

export function Picture({ blob, w }: { blob: Blob; w: number }) {
  const [zoomed, setZoomed] = useState(false)
  const [url, setUrl] = useState('')
  useEffect(() => {
    const u = URL.createObjectURL(blob)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address must be made and released together
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ overflow: 'auto', maxHeight: '70vh', borderRadius: 8, border: `1px solid ${colors.border}`, lineHeight: 0 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url && <img src={url} alt="The finished catalog image" style={zoomed ? { maxWidth: 'none', width: w } : { width: '100%' }} />}
      </div>
      <button type="button" className="boe-btn boe-btn-text" onClick={() => setZoomed(!zoomed)}>{zoomed ? 'Fit to screen' : 'See at full size'}</button>
    </div>
  )
}

export function Findings({ made: { w, h, report: r } }: { made: Made }) {
  const status = STATUS[r.status], worst = Math.max(r.colour.overall, ...r.colour.groups.map(g => g.difference))
  return (
    <>
      <p style={{ ...help, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><span className={`boe-badge ${status.badge}`}>{status.label}</span>{status.text}</p>
      {r.notes.length > 0 && <ul className="boe-alert-amber" style={{ fontSize: 13, margin: '0 0 12px', paddingLeft: 28, listStyle: 'disc' }}>{r.notes.map(n => <li key={n}>{n}</li>)}</ul>}
      <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 16px', fontSize: 14, margin: '0 0 16px' }}>
        {[
          ['Fabric', KINDS[r.kind]],
          ['Size', `${w} x ${h} JPG`],
          ['Colour', `${worst.toFixed(1)} difference from your photo (limit 2)`],
          ['Pattern', r.alignment ? `Usually within ${Math.max(0.1, r.alignment.typical).toFixed(1)} px, worst ${r.alignment.worst.toFixed(1)} px` : 'No repeat to measure'],
          ['Extended', r.patches ? `Yes, with ${r.patches} pieces of the same fabric` : 'No, a plain crop of your photo'],
        ].map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt style={{ color: colors.tertiary }}>{k}</dt><dd style={{ margin: 0 }}>{v}</dd></div>)}
      </dl>
    </>
  )
}
