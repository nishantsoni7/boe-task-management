'use client'

// The whole photo with every shade boxed. Click one to name it, or draw a box round one that was missed.

import { useRef, useState } from 'react'
import { colors } from '@/lib/tokens'
import type { Quad } from '@/lib/fabricCatalog/engine'
import type { Box } from '@/lib/fabricCatalog/browser'
import s from './fabricCatalog.module.css'

type Props = {
  url: string; w: number; h: number
  shades: { key: string; label: string; named: boolean; quad: Quad }[]
  current: string | null
  onPick: (key: string) => void
  onDraw: (b: Box) => Promise<void>
}

export function CardStage({ url, w, h, shades, current, onPick, onDraw }: Props) {
  const frame = useRef<HTMLDivElement>(null)
  const from = useRef<{ x: number; y: number } | null>(null)
  const [box, setBox] = useState<Box | null>(null)
  const [busy, setBusy] = useState(false)
  const at = (e: React.PointerEvent) => {
    const r = frame.current!.getBoundingClientRect()
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * w, y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) * h }
  }
  const drawn = (a: { x: number; y: number }, e: React.PointerEvent): Box => { const b = at(e); return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) } }
  // The box stays, dashed, while the cloth inside it is looked for.
  const end = async (last: Box) => {
    from.current = null
    if (Math.min(last.w, last.h) > Math.max(w, h) * 0.03) { setBox(last); setBusy(true); await onDraw(last); setBusy(false) }
    setBox(null)
  }
  return (
    <div ref={frame} className={s.card} style={{ maxWidth: `calc(var(--stage-h) * ${w / h})` }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="Your photo" draggable={false} style={{ aspectRatio: w / h }} />
      <svg
        viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden
        onPointerDown={e => { if (busy || (e.target as Element).tagName === 'polygon' || e.pointerType === 'touch') return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); from.current = at(e) }}
        onPointerMove={e => { if (from.current) setBox(drawn(from.current, e)) }}
        onPointerUp={e => { if (from.current) void end(drawn(from.current, e)) }} onPointerCancel={() => { from.current = null; setBox(null) }}
      >
        {shades.map(x => (
          <polygon
            key={x.key} className={s.shape} points={x.quad.map(p => `${p.x},${p.y}`).join(' ')} vectorEffect="non-scaling-stroke"
            style={x.key === current ? { stroke: colors.brand, strokeWidth: 5 } : { stroke: colors.brand, strokeWidth: 2.5 }} onClick={() => onPick(x.key)}
          />
        ))}
        {box && <rect {...{ x: box.x, y: box.y, width: box.w, height: box.h }} fill="rgba(185,71,46,0.15)" stroke={colors.brand} strokeWidth={2} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />}
      </svg>
      {busy && box && <span className={s.tag} role="status" style={{ left: `${(box.x / w) * 100}%`, top: `${(box.y / h) * 100}%` }}>Finding the edges...</span>}
      {shades.map(x => <span key={x.key} className={`${s.tag}${x.named ? '' : ` ${s.tagMissing}`}`} style={{ left: `${(x.quad[0].x / w) * 100}%`, top: `${(x.quad[0].y / h) * 100}%` }}>{x.label}</span>)}
    </div>
  )
}
