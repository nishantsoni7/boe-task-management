'use client'

// The photo with four corners to drag and stains to tap. All positions are in photo pixels.

import { useRef } from 'react'
import { colors } from '@/lib/tokens'
import type { Quad, Spot } from '@/lib/fabricCatalog/engine'

const CORNERS = ['Top left', 'Top right', 'Bottom right', 'Bottom left']

type Props = {
  url: string; w: number; h: number
  quad: Quad; onQuad: (q: Quad) => void
  spots: Spot[]; onSpots: (s: Spot[]) => void
  marking: boolean
  disabled: boolean
  /** How dark the part outside the corners is drawn, 0 to 1. */ shade: number
}

export function MarkFabric({ url, w, h, quad, onQuad, spots, onSpots, marking, disabled, shade }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const at = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect()
    return { x: Math.min(w, Math.max(0, ((e.clientX - r.left) / r.width) * w)), y: Math.min(h, Math.max(0, ((e.clientY - r.top) / r.height) * h)) }
  }
  const move = (i: number, x: number, y: number) =>
    onQuad(quad.map((p, k) => (k === i ? { x: Math.min(w, Math.max(0, x)), y: Math.min(h, Math.max(0, y)) } : p)) as Quad)
  const outline = quad.map(p => `${p.x},${p.y}`).join(' ')

  return (
    <div
      ref={box}
      style={{ position: 'relative', width: '100%', maxWidth: `calc(68vh * ${w / h})`, margin: '0 auto', lineHeight: 0, userSelect: 'none' }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="Your swatch photo" draggable={false} style={{ width: '100%', borderRadius: 8 }} />
      <svg
        viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', borderRadius: 8, cursor: marking && !disabled ? 'crosshair' : 'default' }}
        onClick={e => { if (marking && !disabled) onSpots([...spots, { ...at(e), r: Math.max(w, h) * 0.014 }]) }}
      >
        <path d={`M0 0H${w}V${h}H0Z M${outline.replaceAll(' ', 'L')}Z`} fillRule="evenodd" fill={`rgba(48,53,54,${shade})`} />
        <polygon points={outline} fill="none" stroke="#FFFFFF" strokeWidth={4} vectorEffect="non-scaling-stroke" />
        <polygon points={outline} fill="none" stroke={colors.brand} strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
      {spots.map((s, i) => (
        <button
          key={i} type="button" disabled={disabled} title="Remove this mark" aria-label={`Remove stain mark ${i + 1}`}
          onClick={() => onSpots(spots.filter((_, k) => k !== i))}
          style={{
            position: 'absolute', left: `${((s.x - s.r) / w) * 100}%`, top: `${((s.y - s.r) / h) * 100}%`, width: `${((2 * s.r) / w) * 100}%`, aspectRatio: '1',
            borderRadius: '50%', border: '2px solid #FFFFFF', outline: `2px solid ${colors.red}`, background: 'rgba(180,35,50,0.25)', padding: 0, cursor: 'pointer',
          }}
        />
      ))}
      {quad.map((p, i) => (
        <button
          key={CORNERS[i]} type="button" disabled={disabled} aria-label={`${CORNERS[i]} corner of the fabric. Drag it, or use the arrow keys.`}
          onPointerDown={e => { e.preventDefault(); e.currentTarget.focus(); e.currentTarget.setPointerCapture(e.pointerId) }}
          onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) { const q = at(e); move(i, q.x, q.y) } }}
          onKeyDown={e => {
            const s = (e.shiftKey ? 0.02 : 0.002) * Math.max(w, h), d = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key]
            if (d) { e.preventDefault(); move(i, p.x + d[0], p.y + d[1]) }
          }}
          style={{
            position: 'absolute', left: `${(p.x / w) * 100}%`, top: `${(p.y / h) * 100}%`, transform: 'translate(-50%, -50%)', width: 44, height: 44,
            display: 'grid', placeItems: 'center', background: 'none', border: 0, padding: 0, borderRadius: '50%', cursor: disabled ? 'default' : 'grab', touchAction: 'none',
          }}
        >
          {/* A ring, so the exact point stays in view. */}
          <span style={{ width: 22, height: 22, borderRadius: '50%', border: `4px solid ${colors.brand}`, boxShadow: '0 0 0 2px #FFFFFF, inset 0 0 0 1px #FFFFFF' }} />
        </button>
      ))}
    </div>
  )
}
