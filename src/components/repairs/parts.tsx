'use client'

import { useEffect, useRef, useState } from 'react'
import { Camera, Phone, X } from 'lucide-react'
import { showPhone } from '@/lib/repairs/repairs'
import type { Pick, usePicks } from './data'
import styles from './repairs.module.css'

export function Tel({ phone }: { phone: string }) {
  const digits = phone.replace(/\D/g, '')
  return (
    <a className={styles.tel} href={`tel:${digits.length === 10 ? '+91' : '+'}${digits}`}>
      <Phone size={15} strokeWidth={1.8} aria-hidden="true" />{digits.length === 10 ? showPhone(digits) : phone}
    </a>
  )
}

/** A product picture, or a quiet blank when there is none. */
export function Picture({ url, className }: { url?: string | null; className?: string }) {
  return url
    // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not an optimiser host
    ? <img className={className ?? styles.pic} src={url} alt="" loading="lazy" />
    : <span className={className ?? styles.pic} aria-hidden="true" />
}

/** The native modal. It is shown while mounted; Escape and Cancel call onClose. */
export function Dialog({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  return (
    <dialog ref={ref} className={wide ? styles.viewer : styles.dialog} aria-label={title} onCancel={e => { e.preventDefault(); onClose() }}>
      {children}
    </dialog>
  )
}

/**
 * A form in a dialog: its own error line and busy state. `onSend` gets the pressed button's value and throws a plain sentence to
 * refuse; the form then stays as it was typed.
 */
export function FormDialog({ title, onClose, buttons, onSend, children }: {
  title: string
  onClose: () => void
  /** Main button first: Enter presses the first one, and it is drawn last. */
  buttons: { label: string; value: string }[]
  onSend: (form: FormData, value: string, progress: (text: string) => void) => Promise<void>
  children: React.ReactNode
}) {
  const [busy, setBusy] = useState('')
  const [problem, setProblem] = useState('')
  return (
    <Dialog title={title} onClose={() => { if (!busy) onClose() }}>
      <form noValidate className={styles.form} onSubmit={async e => {
        e.preventDefault()
        if (busy) return
        const form = new FormData(e.currentTarget)
        const value = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value || buttons[0].value
        setProblem('')
        setBusy('Saving…')
        try { await onSend(form, value, setBusy) } catch (err) {
          setProblem(err instanceof Error ? err.message : 'It could not be saved. Try again.')
        } finally { setBusy('') }
      }}>
        <h2 className={styles.formTitle}>{title}</h2>
        {children}
        {problem && <div className={styles.error} role="alert">{problem}</div>}
        {busy && <div className={styles.muted} role="status">{busy}</div>}
        <div className={styles.formEnd}>
          <button type="button" className="boe-btn boe-btn-text" onClick={onClose} disabled={!!busy}>Cancel</button>
          <span className={styles.main}>
            {buttons.map((b, n) => (
              <button key={b.value} type="submit" value={b.value} disabled={!!busy} className={`boe-btn ${n ? 'boe-btn-secondary' : 'boe-btn-primary'}`}>{b.label}</button>
            ))}
          </span>
        </div>
      </form>
    </Dialog>
  )
}

function Thumb({ url, video, label, onOpen, onRemove }: { url: string; video: boolean; label: string; onOpen?: () => void; onRemove?: () => void }) {
  const inner = video
    // #t=0.1: phones draw no first frame otherwise.
    ? <><video src={`${url}#t=0.1`} muted playsInline preload="metadata" /><i>Video</i></>
    // eslint-disable-next-line @next/next/no-img-element -- a signed link or a file on this device
    : <img src={url} alt="" loading="lazy" />
  return (
    <span className={styles.thumb}>
      {onOpen ? <button type="button" onClick={onOpen} aria-label={label}>{inner}</button> : inner}
      {onRemove && <button type="button" className={styles.remove} onClick={onRemove} aria-label={`Remove ${label}`}><X size={14} strokeWidth={2.4} /></button>}
    </span>
  )
}

export type Shown = { id: string; url: string; is_video: boolean }
export function Thumbs({ items, onOpen }: { items: Shown[]; onOpen: (id: string) => void }) {
  if (!items.length) return null
  return (
    <div className={styles.thumbs}>
      {items.map((m, n) => <Thumb key={m.id} url={m.url} video={m.is_video} label={`Open ${m.is_video ? 'video' : 'photo'} ${n + 1}`} onOpen={() => onOpen(m.id)} />)}
    </div>
  )
}

/** Choose photos and videos: a tap opens the phone's own chooser, a computer may also drop them here. */
export function MediaPicker({ media, hint, small, disabled }: { media: ReturnType<typeof usePicks>; hint?: string; small?: boolean; disabled?: boolean }) {
  const [over, setOver] = useState(false)
  return (
    <div className={small ? styles.pickerSmall : undefined}>
      <label className={`${small ? 'boe-btn boe-btn-secondary' : styles.drop} ${over ? styles.over : ''}`}
        onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); if (!disabled) media.add([...e.dataTransfer.files]) }}>
        <input type="file" accept="image/*,video/*" multiple disabled={disabled} className={styles.file}
          onChange={e => { media.add([...(e.target.files ?? [])]); e.target.value = '' }} />
        <Camera size={18} strokeWidth={1.8} aria-hidden="true" />
        {small ? 'Photo or video' : <span><b>Add photos or videos</b><br /><span className={styles.muted}>{hint} Up to 50 MB each.</span></span>}
      </label>
      {!!media.picks.length && (
        <div className={styles.thumbs}>
          {media.picks.map((p: Pick, n) => (
            <Thumb key={p.key} url={p.url} video={p.video} label={`${p.video ? 'video' : 'photo'} ${n + 1}`} onRemove={disabled ? undefined : () => media.remove(p.key)} />
          ))}
        </div>
      )}
      {media.problem && <div className={styles.error} role="alert">{media.problem}</div>}
    </div>
  )
}

export function Viewer({ items, at, onMove, onClose }: { items: Shown[]; at: string; onMove: (id: string) => void; onClose: () => void }) {
  const [unplayable, setUnplayable] = useState('')
  const n = items.findIndex(m => m.id === at)
  const m = items[n]
  if (!m) return null
  const step = (by: number) => onMove(items[(n + by + items.length) % items.length].id)
  return (
    <Dialog title={m.is_video ? 'Video' : 'Photo'} onClose={onClose} wide>
      {m.is_video && unplayable !== m.id
        ? <video key={m.id} src={m.url} controls autoPlay playsInline onError={() => setUnplayable(m.id)} />
        : m.is_video
          ? <p>This video cannot play here. Some iPhone videos do not play on every computer. <a href={m.url} target="_blank" rel="noreferrer">Download it</a> to watch it.</p>
          // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link
          : <img src={m.url} alt={`Photo ${n + 1} of ${items.length}`} />}
      <div className={styles.viewerBar}>
        <span>{n + 1} of {items.length}</span>
        {items.length > 1 && <button type="button" className="boe-btn boe-btn-secondary" onClick={() => step(-1)}>Previous</button>}
        {items.length > 1 && <button type="button" className="boe-btn boe-btn-secondary" onClick={() => step(1)}>Next</button>}
        <button type="button" className="boe-btn boe-btn-secondary" onClick={onClose}>Close</button>
      </div>
    </Dialog>
  )
}
