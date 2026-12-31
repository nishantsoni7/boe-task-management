'use client'

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  FRAMES, PRINT_MIN_DPI, cropAt, cropOf, cropState, cropStyle, photoOf, printDpi,
  type Crop, type FrameKey, type Photo, type Product,
} from '@/lib/catalogManager/catalog'
import form from '@/components/portfolio/portfolio.module.css'
import { useRefresh, type Loaded } from './data'
import s from './catalogManager.module.css'

/** One save at a time, its error in words, and the lists reloaded after it. `run` answers whether it worked. */
export function useSave() {
  const refresh = useRefresh()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = useCallback(async (work: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    let ok = true
    try { await work() } catch (err) {
      ok = false
      setError(err instanceof Error ? err.message : 'Could not save.')
    }
    await refresh()
    setBusy(false)
    return ok
  }, [refresh])
  return { run, busy, error }
}

/** A dialog that is open for as long as it is drawn. */
export function Modal({ label, wide, onClose, children }: { label: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} className={`${form.dialog} ${wide ? s.wide : ''}`} aria-label={label} onClose={onClose}>{children}</dialog>
}

/** A product's front photo in its frame (a chair's card, a table's wide frame), exactly as the catalogue shows it. */
export function Thumb({ product, url, width = 44, frame = 'card' }: { product: Product; url: Loaded['url']; width?: number | string; frame?: FrameKey }) {
  const photo = photoOf(product, 'front')
  const src = photo && url(photo.path)
  return (
    <span className={s.thumb} style={{ width, aspectRatio: `${FRAMES[frame].w} / ${FRAMES[frame].h}` }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not an optimiser host */}
      {photo && src && <img src={src} alt="" loading="lazy" draggable={false} style={cropStyle(cropOf(photo, frame))} />}
    </span>
  )
}

/** A button that asks for one photo, or for several (`onFiles`). */
export function FileButton({ label, disabled, onFile, onFiles }: { label: string; disabled?: boolean; onFile?: (file: File) => void; onFiles?: (files: File[]) => void }) {
  return (
    <label className={`boe-btn boe-btn-secondary ${s.file}`}>
      {label}
      <input type="file" accept="image/*" disabled={disabled} multiple={!!onFiles}
        onChange={e => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          if (!files.length) return
          if (onFiles) onFiles(files)
          else onFile?.(files[0])
        }} />
    </label>
  )
}

const FRAME_WORDS: Record<FrameKey, string> = { card: 'Product card', tall: 'Highlight page', wide: 'Table picture' }
// on screen, a frame's width; a table's is wider than it is tall, so it is drawn larger
const FRAME_WIDTH: Record<FrameKey, number> = { card: 150, tall: 150, wide: 260 }
/** Where the product stands in each frame: [top line, floor line], in per cent from the top and from the bottom. */
const GUIDES: Record<FrameKey, [number, number]> = { card: [17.6, 8.6], tall: [26, 14], wide: [8, 8] }
export const guideStyle = (frame: FrameKey) => ({ '--guide-top': `${GUIDES[frame][0]}%`, '--guide-floor': `${GUIDES[frame][1]}%` }) as CSSProperties

/**
 * One photo in one of the catalogue's frames. Drag the photo (or use the arrow keys) and zoom until the chair sits on
 * the guide lines; the choice is saved when the hand lets go. Every product is framed against the same lines, which is
 * what makes the pages look alike.
 */
export function FrameCrop({ photo, frame, src, disabled, onSave }: {
  photo: Photo
  frame: FrameKey
  src?: string
  disabled?: boolean
  onSave: (crop: Crop) => void
}) {
  const [view, setView] = useState(() => cropState(photo, frame))
  // the same value outside the render: letting go must save where the photo is now, not where the last drawing left it
  const latest = useRef(view)
  const set = (next: typeof view) => { latest.current = next; setView(next) }
  const drag = useRef<{ x: number; y: number; at: { x: number; y: number } } | null>(null)
  const crop = cropAt(photo, frame, view.zoom, view.at)
  const save = () => { if (!disabled) onSave(cropAt(photo, frame, latest.current.zoom, latest.current.at)) }
  // moving the photo by a share of the frame moves the crop the other way, by that share of what the frame shows
  const slide = (from: { x: number; y: number }, dx: number, dy: number) => {
    const move = (start: number, by: number, size: number) => (size > 0.999 ? 0.5 : Math.min(Math.max(start - (by * size) / (1 - size), 0), 1))
    set({ zoom: latest.current.zoom, at: { x: move(from.x, dx, crop.w), y: move(from.y, dy, crop.h) } })
  }
  const dpi = printDpi({ ...photo, crop: { [frame]: crop } }, frame)

  return (
    <div className={s.frameBox}>
      <span>{FRAME_WORDS[frame]}</span>
      <div
        className={s.frame} style={{ aspectRatio: `${FRAMES[frame].w} / ${FRAMES[frame].h}`, width: FRAME_WIDTH[frame], ...guideStyle(frame) }}
        role="group" aria-label={`${FRAME_WORDS[frame]} frame. Drag the photo or use the arrow keys.`} tabIndex={disabled ? -1 : 0}
        onPointerDown={e => { if (disabled) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, at: latest.current.at } }}
        onPointerMove={e => {
          if (!drag.current) return
          const box = e.currentTarget.getBoundingClientRect()
          slide(drag.current.at, (e.clientX - drag.current.x) / box.width, (e.clientY - drag.current.y) / box.height)
        }}
        onPointerUp={() => { if (drag.current) { drag.current = null; save() } }}
        onKeyDown={e => {
          const step = { ArrowLeft: [-0.03, 0], ArrowRight: [0.03, 0], ArrowUp: [0, -0.03], ArrowDown: [0, 0.03] }[e.key]
          if (!step || disabled) return
          e.preventDefault()
          slide(latest.current.at, step[0], step[1])
        }}
        onKeyUp={e => { if (e.key.startsWith('Arrow')) save() }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not an optimiser host */}
        {src && <img src={src} alt="" draggable={false} style={cropStyle(crop)} />}
      </div>
      <input type="range" aria-label={`${FRAME_WORDS[frame]} zoom`} min={1} max={3} step={0.01} value={view.zoom} disabled={disabled} style={{ width: FRAME_WIDTH[frame] }}
        onChange={e => set({ ...latest.current, zoom: Number(e.target.value) })} onPointerUp={save} onKeyUp={save} />
      {dpi < PRINT_MIN_DPI && <span className={s.warn}>Too small to print sharply here ({dpi} dots per inch, {PRINT_MIN_DPI} needed).</span>}
    </div>
  )
}
