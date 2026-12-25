'use client'

// One powder coat shade on a real-looking chair, so a client sees more than a small square. Drawn in the browser from the shade's own picture.

import { useEffect, useRef, useState } from 'react'
import { CHAIR_H, CHAIR_W, paintChair, type ChairLayers } from '@/lib/orders/chairPreview'
import type { FinishType } from '@/lib/orders/finishApprovals'

async function pixels(src: string, w: number, h: number): Promise<Uint8ClampedArray> {
  // no-cache: the same picture may be in the browser from an <img>, without the permission a canvas needs.
  const res = await fetch(src, { cache: 'no-cache' })
  if (!res.ok) throw new Error('picture')
  const bitmap = await createImageBitmap(await res.blob(), { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' })
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  g.drawImage(bitmap, 0, 0); bitmap.close()
  return g.getImageData(0, 0, w, h).data
}
let layers: Promise<ChairLayers> | null = null
const readLayers = () => (layers ??= Promise.all([pixels('/finishes/chair.jpg', CHAIR_W, CHAIR_H), pixels('/finishes/chair-light.jpg', CHAIR_W * 2, CHAIR_H * 2)])
  .then(([background, light]) => ({ background, light })).catch(e => { layers = null; throw e }))

export function ChairPreview({ src, name, type }: { src: string; name: string; type: FinishType | null }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<'wait' | 'ok' | 'error'>('wait')
  useEffect(() => {
    let live = true
    Promise.all([readLayers(), pixels(src, 48, 48)]).then(([l, data]) => {
      if (!live) return
      canvas.current?.getContext('2d')?.putImageData(new ImageData(paintChair(l, data, type), CHAIR_W, CHAIR_H), 0, 0)
      setState('ok')
    }).catch(() => { if (live) setState('error') })
    return () => { live = false }
  }, [src, type])
  return (
    <figure style={{ margin: 0 }}>
      <div style={{ position: 'relative', maxWidth: 'min(100%, 52dvh)', margin: '0 auto' }}>
        <canvas ref={canvas} width={CHAIR_W} height={CHAIR_H} role="img" aria-label={`A chair in ${name}`} style={{ display: 'block', width: '100%', height: 'auto', borderRadius: 6, background: '#8f8e8b' }} />
        {state !== 'ok' && <div role={state === 'error' ? 'alert' : 'status'} style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#fff', padding: 16, textAlign: 'center' }}>{state === 'error' ? 'The chair could not be shown. Please close this and try again.' : 'Putting the shade on the chair…'}</div>}
      </div>
      <figcaption style={{ fontSize: 13, marginTop: 8, textAlign: 'center' }}>A sample chair, to show the colour only. Your own product keeps its design.</figcaption>
    </figure>
  )
}
