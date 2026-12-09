'use client'

// ── Customization pictures of one product, in Edit PI ────────────────────────
//
// Sketches, reference photos, fabric swatches: what the client wants changed.
// A strip of numbered thumbnails with a remove button each (and Undo), and one
// "Add pictures" tile that takes several files at once — by click, by dropping
// them on the strip, or by pasting. The parent owns the list and the uploads;
// this draws it. The product's own photo is not part of it.

import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ImagePlus, Plus, X } from 'lucide-react'
import { PI_EDIT_MAX_NOTE, PI_EDIT_MAX_PICTURES, type PiEditPicture } from '@/lib/orders/piEdit'

export const PICTURES_HINT = 'Show the change in pictures: sketches, reference photos, fabric swatches.'
export const PICTURES_FULL_TEXT = `Limit reached (${PI_EDIT_MAX_PICTURES}). Remove one to add another.`

/** How many of the offered files fit under the limit, and how many were left out. */
export function fitPictures(offered: number, have: number, uploading: number): { take: number; left: number } {
  const room = Math.max(0, PI_EDIT_MAX_PICTURES - have - uploading)
  const take = Math.min(offered, room)
  return { take, left: offered - take }
}

export function PiPictureStrip({ productLabel, pictures, urls, uploading, disabled, onChange, onAdd, onMove, onNote }: {
  /** "Product 1", for the screen reader. */
  productLabel: string
  pictures: readonly PiEditPicture[]
  /** Signed links by storage path (private bucket). */
  urls: Readonly<Record<string, string>>
  /** Files being uploaded right now for this product. */
  uploading: number
  disabled: boolean
  onChange: (next: PiEditPicture[]) => void
  onAdd: (files: File[]) => void
  /** Swap the picture at `from` with its neighbour at `to`. */
  onMove?: (from: number, to: number) => void
  /** The note under a picture was edited. */
  onNote?: (index: number, note: string) => void
}) {
  const [removed, setRemoved] = useState<{ picture: PiEditPicture; index: number } | null>(null)
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const count = pictures.length
  const full = count + uploading >= PI_EDIT_MAX_PICTURES

  useEffect(() => {
    if (!removed) return
    const timer = window.setTimeout(() => setRemoved(null), 8000)
    return () => window.clearTimeout(timer)
  }, [removed])

  const imagesOf = (list: FileList | DataTransferItemList | null | undefined): File[] => {
    if (!list) return []
    const files = Array.from(list as ArrayLike<File | DataTransferItem>)
      .map(x => (x instanceof File ? x : x.kind === 'file' ? x.getAsFile() : null))
    return files.filter((f): f is File => !!f && f.type.startsWith('image/'))
  }
  const offer = (files: File[]) => { if (files.length > 0 && !disabled) onAdd(files) }

  return (
    <section className="pi-pics" aria-label={`Customization pictures for ${productLabel}`}>
      <div className="pi-pics-head">
        <span className="pi-pics-title">Customization pictures</span>
        <span className={`pi-pics-count${full ? ' pi-pics-count--full' : ''}`}>{count + uploading} / {PI_EDIT_MAX_PICTURES}</span>
        <p className="pi-pics-hint">{full ? PICTURES_FULL_TEXT : PICTURES_HINT}</p>
      </div>
      <div
        className={`pi-pics-strip${over ? ' pi-pics-strip--over' : ''}`}
        tabIndex={0}
        onPaste={e => offer(imagesOf(e.clipboardData?.files))}
        onDragOver={e => { if (!full && !disabled) { e.preventDefault(); setOver(true) } }}
        onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); offer(imagesOf(e.dataTransfer?.files)) }}
      >
        {pictures.map((p, i) => (
          <div className="pi-pics-tile" key={p.storage_path}>
            <div className="pi-pics-thumb">
              {urls[p.storage_path]
                // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed URL from a private bucket
                ? <img src={urls[p.storage_path]} alt={`Customization picture ${i + 1}`} />
                : <span className="pi-pics-wait">Loading…</span>}
              <span className="pi-pics-num" aria-hidden="true">{i + 1}</span>
              {onMove && count > 1 && (
                <span className="pi-pics-move">
                  <button type="button" disabled={disabled || i === 0} aria-label={`Move customization picture ${i + 1} earlier`} title="Move earlier"
                    onClick={() => onMove(i, i - 1)}><ChevronLeft size={15} aria-hidden="true" /></button>
                  <button type="button" disabled={disabled || i === count - 1} aria-label={`Move customization picture ${i + 1} later`} title="Move later"
                    onClick={() => onMove(i, i + 1)}><ChevronRight size={15} aria-hidden="true" /></button>
                </span>
              )}
              <button type="button" className="pi-pics-x" disabled={disabled}
                aria-label={`Remove customization picture ${i + 1}`} title="Remove picture"
                onClick={() => {
                  setRemoved({ picture: p, index: i })
                  onChange(pictures.filter((_, j) => j !== i))
                }}>
                <X size={15} aria-hidden="true" />
              </button>
            </div>
            {onNote && (
              <input type="text" className="pi-pics-note" maxLength={PI_EDIT_MAX_NOTE} disabled={disabled}
                value={p.note ?? ''} placeholder="Add a note"
                aria-label={`Note on customization picture ${i + 1}`}
                onChange={e => onNote(i, e.target.value)} />
            )}
          </div>
        ))}
        {Array.from({ length: uploading }, (_, i) => (
          <div className="pi-pics-tile" key={`up-${i}`} aria-live="polite">
            <div className="pi-pics-thumb pi-pics-thumb--busy"><span className="pi-pics-wait">Uploading…</span></div>
          </div>
        ))}
        {!full && (
          <button type="button" className="pi-pics-add" disabled={disabled} onClick={() => input.current?.click()}
            aria-label={`Add customization pictures to ${productLabel}`}>
            {count + uploading === 0 ? <ImagePlus size={18} aria-hidden="true" /> : <Plus size={18} aria-hidden="true" />}
            <strong>Add pictures</strong>
            <small>or drop / paste here</small>
          </button>
        )}
        <input ref={input} type="file" accept="image/*" multiple hidden
          onChange={e => { offer(imagesOf(e.target.files)); e.target.value = '' }} />
      </div>
      {count + uploading === 0 && (
        <p className="pi-pics-empty">
          None yet. Pictures added here show in the PI for Operations and the factory, beside the customization text.
        </p>
      )}
      {removed && (
        <p className="pi-pics-undo" role="status">
          Picture removed.{' '}
          <button type="button" className="pi-pics-undo-btn"
            onClick={() => {
              const next = [...pictures]
              next.splice(Math.min(removed.index, next.length), 0, removed.picture)
              onChange(next)
              setRemoved(null)
            }}>Undo</button>
        </p>
      )}
    </section>
  )
}
