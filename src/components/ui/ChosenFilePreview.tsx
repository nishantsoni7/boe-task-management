'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Maximize2 } from 'lucide-react'
import { colors } from '@/lib/tokens'
import { getExt, IMAGE_EXTS } from '@/lib/attachment-utils'
import { AttachmentPreviewModal } from '@/components/ui/AttachmentPreviewModal'

// A file the user has CHOSEN but not yet saved, shown from their own computer so
// they can check it is the right one before it goes up. Nothing is uploaded here.

export type ChosenKind = 'image' | 'pdf' | null

/** What can be shown large: images (the same list the viewer draws) and PDFs. */
export function chosenFileKind(name: string): ChosenKind {
  const ext = getExt(name)
  if ((IMAGE_EXTS as readonly string[]).includes(ext)) return 'image'
  return ext === 'pdf' ? 'pdf' : null
}

/** A local address for the file while this is on screen; freed when it goes. */
function useLocalUrl(file: File, wanted: boolean): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!wanted) return
    const u = URL.createObjectURL(file)
    // Made and freed in one effect so a re-run never shows a freed address (a useMemo + cleanup would).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(u)
    return () => { URL.revokeObjectURL(u); setUrl(null) }
  }, [file, wanted])
  return url
}

/**
 * True while a large view is on screen. A form modal that closes on Escape asks
 * this first, so Escape closes the picture and not the form with the file in it.
 */
export function chosenFileViewOpen(): boolean {
  return typeof document !== 'undefined' && document.querySelector('[data-chosen-file-view]') !== null
}

// Portalled to <body>: several callers sit inside their own modal, whose
// stacking context would otherwise paint over the viewer. Clicks are stopped
// here because React still bubbles them from a portal to the modal behind.
function LargeView({ file, url, onClose }: { file: File; url: string; onClose: () => void }) {
  return createPortal(
    <div data-chosen-file-view onClick={e => e.stopPropagation()}>
      <AttachmentPreviewModal url={url} fileName={file.name} onClose={onClose} />
    </div>,
    document.body,
  )
}

/**
 * Sits where the row's file icon was. An image shows as a small picture that
 * opens large on click; anything else shows `fallback` (the row's old icon).
 */
export function ChosenFileThumb({ file, fallback, size = 36 }: { file: File; fallback: ReactNode; size?: number }) {
  const isImage = chosenFileKind(file.name) === 'image'
  const url = useLocalUrl(file, isImage)
  const [open, setOpen] = useState(false)
  if (!isImage) return <>{fallback}</>
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`View ${file.name} large`}
        title="View large"
        style={{
          width: size, height: size, flexShrink: 0, padding: 0, cursor: 'zoom-in',
          borderRadius: 6, border: `1px solid ${colors.border}`, background: colors.raised, overflow: 'hidden',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a local blob: address, nothing for next/image to optimise */}
        {url && <img src={url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
      </button>
      {open && url && <LargeView file={file} url={url} onClose={() => setOpen(false)} />}
    </>
  )
}

/** A "View large" button for an image or PDF; draws nothing for other files. */
export function ViewLargeButton({ file }: { file: File }) {
  const kind = chosenFileKind(file.name)
  const [open, setOpen] = useState(false)
  const url = useLocalUrl(file, open && kind !== null)
  if (!kind) return null
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0,
          background: 'none', border: 'none', padding: '0 2px', cursor: 'pointer',
          fontSize: 12, fontWeight: 600, color: colors.brand,
        }}
      >
        <Maximize2 size={12} strokeWidth={2} aria-hidden />
        View large
      </button>
      {open && url && <LargeView file={file} url={url} onClose={() => setOpen(false)} />}
    </>
  )
}
