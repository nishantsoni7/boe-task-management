'use client'

// One powder coat shade or rope, large, beside a real-looking chair in it. Both pictures arrive ready made and watermarked from the server.

import { useState } from 'react'
import type { Material } from '@/lib/orders/finishApprovals'
import s from './ChairPreview.module.css'

/** Stops the right-click menu, dragging and a phone's long-press save. A deterrent only: the watermark is what travels with a copy. */
export const noSave = { draggable: false, onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault() }

export function ChairPreview({ swatch, chair, name, material }: { swatch: string; chair: string; name: string; material: Material }) {
  const [state, setState] = useState<{ src: string; ok: boolean } | null>(null)
  const now = state?.src === chair ? state : null
  return (
    <div className={s.pair}>
      <figure className={s.fig}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={s.swatch} src={swatch} alt={`${name}, close up`} {...noSave} />
        <figcaption>{material === 'rope' ? 'Close up: the rope and its weave' : 'Close up: the shade and its surface'}</figcaption>
      </figure>
      <figure className={s.fig}>
        <div className={s.chair}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img key={chair} src={chair} alt={`A chair in ${name}`} {...noSave} onLoad={() => setState({ src: chair, ok: true })} onError={() => setState({ src: chair, ok: false })} />
          {!now?.ok && <div role={now ? 'alert' : 'status'}>{now ? 'The chair could not be shown. Please close this and try again.' : 'Putting the shade on the chair…'}</div>}
        </div>
        <figcaption>On a sample chair. Your own product keeps its design.</figcaption>
      </figure>
    </div>
  )
}
