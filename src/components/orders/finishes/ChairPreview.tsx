'use client'

// One powder coat shade or rope, large, beside a real-looking chair in it. Drawn in the browser from the shade's own picture.

import { useEffect, useRef, useState } from 'react'
import { CHAIR_H, CHAIR_W, WEAVE, paintChair, paintRopeChair, ropeColours, swatchSize, type ChairLayers } from '@/lib/orders/chairPreview'
import type { FinishType, Material } from '@/lib/orders/finishApprovals'
import s from './ChairPreview.module.css'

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

let woven: Promise<[Uint8ClampedArray, Uint8ClampedArray]> | null = null
const readWoven = () => (woven ??= Promise.all([pixels('/finishes/rope-chair.jpg', CHAIR_W * 2, CHAIR_H * 2), pixels('/finishes/rope-weave.png', WEAVE, WEAVE)])
  .catch(e => { woven = null; throw e }))

async function paint(src: string, material: Material, type: FinishType | null) {
  if (material === 'rope') {
    const [[sheet, weave], swatch] = await Promise.all([readWoven(), pixels(src, WEAVE, WEAVE)])
    return paintRopeChair(sheet, ropeColours(swatch, weave))
  }
  const size = swatchSize(type), [l, data] = await Promise.all([readLayers(), pixels(src, size, size)])
  return paintChair(l, { data, size }, type)
}

export function ChairPreview({ src, name, material, type }: { src: string; name: string; material: Material; type: FinishType | null }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<'wait' | 'ok' | 'error'>('wait')
  useEffect(() => {
    let live = true
    paint(src, material, type).then(picture => {
      if (!live) return
      canvas.current?.getContext('2d')?.putImageData(new ImageData(picture, CHAIR_W, CHAIR_H), 0, 0)
      setState('ok')
    }).catch(() => { if (live) setState('error') })
    return () => { live = false }
  }, [src, material, type])
  return (
    <div className={s.pair}>
      <figure className={s.fig}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={s.swatch} src={src} alt={`${name}, close up`} />
        <figcaption>{material === 'rope' ? 'Close up: the rope and its weave' : 'Close up: the shade and its surface'}</figcaption>
      </figure>
      <figure className={s.fig}>
        <div className={s.chair}>
          <canvas ref={canvas} width={CHAIR_W} height={CHAIR_H} role="img" aria-label={`A chair in ${name}`} />
          {state !== 'ok' && <div role={state === 'error' ? 'alert' : 'status'}>{state === 'error' ? 'The chair could not be shown. Please close this and try again.' : 'Putting the shade on the chair…'}</div>}
        </div>
        <figcaption>On a sample chair. Your own product keeps its design.</figcaption>
      </figure>
    </div>
  )
}
