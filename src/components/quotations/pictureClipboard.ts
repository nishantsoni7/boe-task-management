// COPY AND PASTE A PRODUCT'S PICTURE WITH THE KEYBOARD (owner, 18 Nov 2026: "There should be an option to copy and paste
// the images from one product to another (if required) by simply using standard copy and paste on keyboard").
//
// Point at a product's picture and press Ctrl+C (Cmd+C): its picture is copied. Point at another product's picture area and
// press Ctrl+V (Cmd+V): the copied picture becomes its picture. A picture copied from anywhere else (a screenshot, a picture
// in a browser) is pasted the same way and uploaded.
//
// The pointer decides, not the typing cursor (owner, 6 Dec 2026: it did nothing right after typing the quantities, because the
// cursor was still in a box and both keys were ignored). Copy is left alone only while some text is selected, so copying words
// still works; paste is left alone unless the clipboard holds a picture or a copied product picture, so pasting words into a
// box still works.
//
// The copy is the picture's storage path behind a marker, as text on the clipboard: the same file is used again, nothing is
// uploaded twice, and the link still opens only for whoever may open the quotation's pictures.

import { useSyncExternalStore } from 'react'

export const PICTURE_MARK = 'boe-quote-picture:'

export type PictureTarget = {
  path: string | null
  editable: boolean
  set: (path: string) => void
  upload: (file: File) => void
  flash: (text: string) => void
}

let hovered: PictureTarget | null = null
let installed = false

// The Copy and Paste buttons under the picture (owner, 7 Dec 2026): the picture copied last in this tab, by the Copy button or
// Ctrl+C, so every other product can offer Paste. The button also puts it on the clipboard, so Ctrl+V works after it too.
let copied: string | null = null
const watchers = new Set<() => void>()
const subscribe = (w: () => void) => { watchers.add(w); return () => { watchers.delete(w) } }
function remember(path: string): void { copied = path; watchers.forEach(w => w()) }
export const useCopiedPicture = () => useSyncExternalStore(subscribe, () => copied, () => null)
export function copyPicture(path: string): void {
  remember(path)
  void navigator.clipboard?.writeText(PICTURE_MARK + path).catch(() => {}) // a refused clipboard still leaves the Paste button
}

/** A storage path the paste may take: letters, digits and / . _ - only, never ".." and never absolute. */
export const validPicturePath = (p: string) => p.length > 0 && p.length < 400 && /^[\w./-]+$/.test(p) && !p.includes('..') && !p.startsWith('/')

/** Text the person has selected, on the page or inside a box (a box's own selection is not in window.getSelection()). */
function textSelected(): boolean {
  const a = document.activeElement
  if ((a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) && a.selectionStart !== a.selectionEnd) return true
  return (window.getSelection()?.toString() ?? '') !== ''
}

export function onCopy(e: ClipboardEvent): void {
  const t = hovered
  if (!t?.path || textSelected()) return
  e.clipboardData?.setData('text/plain', PICTURE_MARK + t.path)
  e.preventDefault()
  remember(t.path)
  t.flash('Picture copied. Point at another product and press Ctrl+V.')
}

export function onPaste(e: ClipboardEvent): void {
  const t = hovered
  if (!t?.editable) return
  const file = Array.from(e.clipboardData?.files ?? []).find(f => f.type.startsWith('image/'))
  if (file) { e.preventDefault(); t.upload(file); t.flash('Picture pasted.'); return }
  const text = (e.clipboardData?.getData('text/plain') ?? '').trim()
  if (!text.startsWith(PICTURE_MARK)) return
  const path = text.slice(PICTURE_MARK.length)
  if (!validPicturePath(path)) return
  e.preventDefault()
  t.set(path)
  t.flash('Picture pasted.')
}

/** The picture area the pointer (or keyboard focus) is on; null when it leaves. Installs the two listeners once. */
export function pointAtPicture(t: PictureTarget | null): void {
  hovered = t
  if (installed || typeof document === 'undefined') return
  installed = true
  document.addEventListener('copy', onCopy)
  document.addEventListener('paste', onPaste)
}

/** Forget a target that is going away (its product was removed), if it is the one pointed at. */
export function forgetPicture(t: PictureTarget): void {
  if (hovered === t) hovered = null
}
