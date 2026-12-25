'use client'

// Hotel Catalog: the photos on one of BOE's own pages. A new photo is moved and enlarged in its frame here, and only the
// part in the frame is stored, so what is seen is what is printed.

import { useEffect, useRef, useState } from 'react'
import { FinanceModal } from '@/app/finance/components/FinanceModalShell'
import { BOE_PHOTOS, cropFor, printWidth, type BoePage, type BoePhoto, type BoePhotoNow } from '@/lib/hotelCatalog/boePages'
import { errorOf } from '../useCatalogSession'
import { toJpeg } from './toJpeg'
import styles from './master.module.css'

const API = '/api/image-editor/catalog/master/photos'
/** No photo is stored larger than this: A4's long side at 300 dots per inch. */
const LONGEST = 3500
type Picked = { photo: BoePhoto; image: HTMLImageElement; zoom: number; at: { x: number; y: number } }
type Props = {
  page: BoePage
  photos: BoePhotoNow[]
  call: (path: string, init?: RequestInit) => Promise<Response | null>
  onClose: () => void
  /** The photos have changed: load them again. */
  onChanged: () => Promise<void>
}

function Small({ photo, width }: { photo: BoePhoto; width: number }) {
  return width < printWidth(photo)
    ? <p className={styles.warn}>Small for printing: {Math.round(width)} pixels wide in the frame. At least {printWidth(photo)} looks sharp.</p>
    : <p>{Math.round(width)} pixels wide in the frame: enough for printing.</p>
}

export function PhotosModal({ page, photos, call, onClose, onChanged }: Props) {
  const [picked, setPicked] = useState<Picked | null>(null)
  const [widths, setWidths] = useState<Record<string, number>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const wanted = useRef<BoePhoto | null>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const crop = picked && cropFor(picked.image.naturalWidth, picked.image.naturalHeight, picked.photo, picked.zoom, picked.at)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !picked || !crop) return
    canvas.width = 1000; canvas.height = Math.round(1000 * picked.photo.h / picked.photo.w)
    canvas.getContext('2d')!.drawImage(picked.image, crop.x, crop.y, crop.w, crop.h, 0, 0, canvas.width, canvas.height)
  })

  const open = async (file: File) => {
    const photo = wanted.current
    if (!photo) return
    setError(null)
    const image = new Image(), url = URL.createObjectURL(file)
    image.src = url
    try { await image.decode(); setPicked({ photo, image, zoom: 1, at: { x: 0.5, y: 0.5 } }) }
    catch { setError('That photo could not be opened. Use a JPG, PNG or WebP picture.') }
    finally { URL.revokeObjectURL(url) }
  }
  /** Moves the photo by a part of the frame; nothing moves where the photo has no more to show. */
  const move = (dx: number, dy: number) => setPicked(p => {
    if (!p) return p
    const c = cropFor(p.image.naturalWidth, p.image.naturalHeight, p.photo, p.zoom, p.at)
    const along = (at: number, by: number, shown: number, whole: number) => whole - shown < 0.5 ? at : Math.min(Math.max(at - by * shown / (whole - shown), 0), 1)
    return { ...p, at: { x: along(p.at.x, dx, c.w, p.image.naturalWidth), y: along(p.at.y, dy, c.h, p.image.naturalHeight) } }
  })
  const send = async (path: string, init: RequestInit, failed: string) => {
    setSaving(true); setError(null)
    try {
      const res = await call(path, init)
      if (!res) return
      if (!res.ok) { setError(await errorOf(res, failed)); return }
      await onChanged()
      setPicked(null)
    } catch { setError(failed) } finally { setSaving(false) }
  }
  const save = async () => {
    if (!picked || !crop) return
    const canvas = document.createElement('canvas'), scale = Math.min(1, LONGEST / Math.max(crop.w, crop.h))
    canvas.width = Math.max(1, Math.round(crop.w * scale)); canvas.height = Math.max(1, Math.round(crop.h * scale))
    const ink = canvas.getContext('2d')!
    ink.fillStyle = '#F8F6F2'; ink.fillRect(0, 0, canvas.width, canvas.height) // a see-through picture gets the paper's colour
    ink.drawImage(picked.image, crop.x, crop.y, crop.w, crop.h, 0, 0, canvas.width, canvas.height)
    let body: Blob
    try { body = await toJpeg(canvas) } catch (e) { setError((e as Error).message); return }
    await send(`${API}?key=${picked.photo.key}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body }, 'The photo could not be stored. Please try again.')
  }
  const STEPS: Record<string, [number, number]> = { ArrowLeft: [-0.03, 0], ArrowRight: [0.03, 0], ArrowUp: [0, -0.03], ArrowDown: [0, 0.03] }

  return (
    <FinanceModal title={picked ? `New photo: ${picked.photo.label}` : `Photos: ${page.label}`} onClose={onClose} width="680px">
      <div className={styles.photos}>
        {error && <div className="boe-alert-red" role="alert">{error}</div>}
        {picked && crop ? <>
          <p>Drag the photo to move it in its frame, or use the arrow keys.</p>
          <canvas
            ref={canvasRef} tabIndex={0} role="img" aria-label="The new photo in its frame. Use the arrow keys to move it."
            style={{ aspectRatio: `${picked.photo.w} / ${picked.photo.h}`, maxWidth: `min(100%, calc(56vh * ${picked.photo.w / picked.photo.h}))` }}
            onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY } }}
            onPointerMove={e => {
              if (!drag.current) return
              const box = e.currentTarget.getBoundingClientRect()
              move((e.clientX - drag.current.x) / box.width, (e.clientY - drag.current.y) / box.height)
              drag.current = { x: e.clientX, y: e.clientY }
            }}
            onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
            onKeyDown={e => { const step = STEPS[e.key]; if (step) { e.preventDefault(); move(...step) } }}
          />
          <label className={styles.zoom}>Size <input type="range" min={1} max={4} step={0.01} value={picked.zoom} onChange={e => setPicked({ ...picked, zoom: Number(e.target.value) })} /></label>
          <Small photo={picked.photo} width={crop.w} />
          <p>The words on the page stay the same, so use a photo of the same thing: {picked.photo.label}.</p>
          <div className={styles.photoButtons}>
            <button className="boe-btn boe-btn-primary" disabled={saving} aria-busy={saving} onClick={() => void save()}>{saving ? 'Saving...' : 'Use this photo'}</button>
            <button className="boe-btn boe-btn-ghost" disabled={saving} onClick={() => setPicked(null)}>Cancel</button>
          </div>
        </> : <>
          <p>A new photo is used in every catalogue made from now on, for the whole team. PDFs already made do not change.</p>
          <ul>
            {BOE_PHOTOS.filter(p => p.page === page.key).map(p => {
              const now = photos.find(x => x.key === p.key), part = now?.replaced ? undefined : p.part
              return (
                <li key={p.key}>
                  <div style={{ aspectRatio: `${p.w} / ${p.h}`, width: Math.min(190, 190 * p.w / p.h) }}>
                    {now?.url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={now.url} alt="" onLoad={e => { const w = e.currentTarget.naturalWidth * (part?.w ?? 1); setWidths(all => ({ ...all, [p.key]: w })) }}
                        style={part ? { width: `${100 / part.w}%`, height: `${100 / part.h}%`, left: `${-100 * part.x / part.w}%`, top: `${-100 * part.y / part.h}%` } : { width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    )}
                  </div>
                  <div>
                    <b>{p.label}</b>
                    <p>{now?.replaced ? 'Your new photo' : 'The original photo'}</p>
                    {widths[p.key] > 0 && <Small photo={p} width={widths[p.key]} />}
                    <div className={styles.photoButtons}>
                      <button className="boe-btn boe-btn-ghost" disabled={saving} aria-label={`Replace ${p.label}`} onClick={() => { wanted.current = p; fileRef.current?.click() }}>Replace</button>
                      {now?.replaced && <button className="boe-btn boe-btn-ghost" disabled={saving} aria-label={`Use the original ${p.label}`} onClick={() => void send(`${API}?key=${p.key}`, { method: 'DELETE' }, 'The original photo could not be brought back. Please try again.')}>Use original</button>}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        </>}
        <input ref={fileRef} type="file" hidden accept=".jpg,.jpeg,.png,.webp" aria-label="New photo" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void open(file) }} />
      </div>
    </FinanceModal>
  )
}
