'use client'

// ── EDIT PI (20270115000000) — the full-page editor ─────────────────────────
//
// One editor for the whole PI: client, bill-to and ship-to, dates, commercial
// terms, fabric, and every product — name, code, description, quantity, price
// and photo — added, changed or removed. It is a PAGE (/orders/[id]/edit-pi and
// /orders/drafts/[submissionId]/edit-pi), not a modal: the PI is long, and a
// reader needs to see it whole, section by section, with one action bar.
//
//   mode 'propose'  the PI is approved and in force. Saving keeps unsent work
//                   (private to its author); submitting records a PENDING
//                   version. The current PI and Order do not change until an
//                   Admin approves the new version; Operations then reviews it
//                   for production.
//   mode 'apply'    the PI is not yet an Order: saving writes it.
//
// THE FIGURES SHOWN HERE ARE A PREVIEW. The server re-reads the PI, re-applies
// the edit and prices it with the same functions; what it stores is what
// counts. Every rule (validateEdit, the sequence numbers, the version diff) is
// the one the modal used; only the layout changed.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { useRouter } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { FileSpreadsheet, ImagePlus, Paperclip, Plus, RefreshCw, RotateCcw, Trash2, X } from 'lucide-react'
import { askBeforeLeaving } from '@/lib/navigation/leaveGuard'
import { colors } from '@/lib/tokens'
import { formatInr } from '@/lib/pi/previewView'
import { ownMoney, rupeesBeside, toRupees } from '@/lib/pi/usdMoney'
import { parseClientFabric } from '@/lib/orders/clientFabric'
import { FABRIC_RESPONSIBILITY_OPTIONS, fabricResponsibilityLabel } from '@/lib/orders/piTerms'
import {
  PI_EDIT_HEADER_FIELDS,
  PI_EDIT_IMAGE_COLUMNS,
  PI_EDIT_ITEM_COLUMNS,
  PI_EDIT_SUBMISSION_COLUMNS,
  PI_EDIT_TERMS_FIELDS,
  clientFabricLeft,
  diffPi,
  contentUsdRate,
  editUsdRate,
  editStateFromProposal,
  editChangesSomething,
  editQuantities,
  initialEditState,
  itemPictures,
  newEditItem,
  normalizePi,
  editProductFigures,
  piSaveFailureText,
  priceEdit,
  storedAmounts,
  withClientFabric,
  withTypedCosts,
  withFabricResponsibility,
  type TypedCosts,
  summarizeChanges,
  validateEdit,
  type PiContent,
  type PiContentImage,
  type PiContentItem,
  type PiEditItem,
  type PiEditPicture,
  type PiEditState,
  type StoredProposal,
  PI_EDIT_MAX_PICTURES,
} from '@/lib/orders/piEdit'
import { toJpeg } from '@/lib/inventory/images'
import { PiPictureStrip, fitPictures } from './PiPictureStrip'
import type { EditPiOutcome } from '@/lib/orders/editPiPage'
import { parseFabricFinishData, sheetCostsForEdit, type FabricFinishLine } from '@/lib/orders/fabricFinishCost'
import { formatBoeItemCode, formatOrderOperationalNumber, formatPiLineCode, piLineNumber } from '@/lib/orders/orderProductCodes'
import { PiImageRegenerate } from './PiImageRegenerate'

export const EDIT_PI_LABEL = 'Edit PI'
export const CLIENT_FABRIC_LABEL = 'The client sends the fabric for this product'
export const EDIT_PI_PROPOSE_NOTE =
  'This PI is approved and in force. Your changes become a new version: the current PI stays in force until an Admin approves the new one. Approval puts it in force and amends the Order to its values; Operations is then sent it for review.'
/** Adding to a revision that still waits for a decision (20271088000000). */
export const addChangesNote = (version: number, savesStraight: boolean) =>
  `PI V${version} is waiting for a decision. Its changes are already filled in below: add the new ones and save. One new version with all of them replaces V${version}${
    savesStraight ? '. You may approve PIs, so it is in force at once and goes to Operations.' : ' and waits for approval. The PI in force does not change until then.'}`
export const EDIT_PI_WORKBOOK_NOTE =
  "The uploaded workbook stays V1's file and is never changed. An edited version has no workbook of its own: it is these details, and its PDF is generated from them."
export const EDIT_PI_UNSAVED_PROMPT = 'You have changes that are not saved. Leave this page and lose them?'
/** Under a Fabric cost / Packing cost the Fabric & Finish sheet decides (20270431000000). */
export const SHEET_COST_NOTE = 'From the Fabric & Finish sheet: per-product values × the quantities above, rounded to ₹10. Change it on the sheet.'

type Mode = 'propose' | 'apply'

/** The revised PI the edit adds to: an in-app revision that still waits for a decision. */
export type WaitingRevision = { id: string; version: number; reason: string; proposal: StoredProposal & { typed_costs?: TypedCosts } }

const DATE_KEYS = ['creation_date', 'order_confirmation_date', 'due_date', 'dispatch_commitment']

/** Reads the PI as it stands, under the viewer's own access. */
export async function loadPiContentAsViewer(supabase: SupabaseClient, submissionId: string): Promise<PiContent | null> {
  const [sub, items, images, inForce] = await Promise.all([
    supabase.from('order_submissions').select(PI_EDIT_SUBMISSION_COLUMNS).eq('id', submissionId).maybeSingle(),
    supabase.from('order_submission_items').select(PI_EDIT_ITEM_COLUMNS).eq('submission_id', submissionId),
    supabase.from('order_submission_item_images').select(PI_EDIT_IMAGE_COLUMNS).eq('submission_id', submissionId),
    supabase.from('order_pi_versions').select('client_fabric:proposal->client_fabric').eq('submission_id', submissionId).eq('status', 'approved').maybeSingle(),
  ])
  if (sub.error || items.error || images.error || inForce.error || !sub.data) return null
  return {
    submission: sub.data as unknown as Record<string, unknown>,
    items: (items.data ?? []) as unknown as PiContentItem[],
    images: (images.data ?? []) as unknown as PiContentImage[],
    clientFabric: parseClientFabric((inForce.data as { client_fabric?: unknown } | null)?.client_fabric),
  }
}

/** A date as the section summary says it: "30 Sept 2026", or null. */
const shortDay = (iso: string): string | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim())
  if (!m) return null
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
    .toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

function Section({ id, title, summary, children, aside }: {
  id: string
  title: string
  summary?: string | null
  aside?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="pi-edit-card" id={id} aria-labelledby={`${id}-title`}>
      <header className="pi-edit-card-head">
        <div className="pi-edit-card-heading">
          <h2 className="pi-edit-card-title" id={`${id}-title`}>{title}</h2>
          {summary && <p className="pi-edit-card-summary">{summary}</p>}
        </div>
        {aside}
      </header>
      <div className="pi-edit-card-body">{children}</div>
    </section>
  )
}

export function PiEditor({
  supabase, mode, submissionId, orderId, orderNumber = null, backHref, context, onDone, attachments, preloaded = null, waiting = null, savesStraight = false, fabricFrom = null,
}: {
  supabase: SupabaseClient
  mode: Mode
  /** The Order's stored number ('0537'), in propose mode: product codes are shown under it. */
  orderNumber?: string | null
  submissionId: string
  /** The Order, in propose mode. */
  orderId: string | null
  /** Where Back and Cancel return: the Order or the PI draft. */
  backHref: string
  /** "Order 0526 · Rivoli" — who and what is being edited. */
  context: string
  /** After a successful save or submission; the page navigates back. */
  onDone: (outcome: EditPiOutcome) => void
  /**
   * The Attachments section's two doors, owned by the record page: Design
   * Files / Client PO (reviewed by Admin, then accepted by Operations) and, on
   * an Order, a revised PI workbook (a proposed version). Each is reached after
   * this edit is saved, so nothing typed here is lost.
   */
  attachments: {
    /** What is on file now, in one line per category. */
    designFiles: string
    clientPo: string
    /** The record page, opened on its upload step. */
    uploadDocumentsHref: string | null
    uploadWorkbookHref: string | null
    /** Why the upload doors are closed, when they are. */
    note: string | null
  }
  /** The PI as the page already read it (loadPiContentAsViewer), so the form draws at once instead of reading it again. */
  preloaded?: PiContent | null
  /** Propose mode only: open on this revision's changes and replace it on saving. */
  waiting?: WaitingRevision | null
  /** The reader may approve a revised PI, so theirs is in force as soon as it is saved. */
  savesStraight?: boolean
  /** Propose mode: item numbers to open with the client (or BOE again) sending the fabric, as the approvals say. */
  fabricFrom?: { client: readonly string[]; boe: readonly string[] } | null
}) {
  const [first] = useState(() => (preloaded ? initialEditState(preloaded) : null))
  const [current, setCurrent] = useState<PiContent | null>(preloaded)
  const [state, setState] = useState<PiEditState | null>(first)
  const [reason, setReason] = useState('')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState<null | 'save' | 'submit' | 'photo'>(null)
  // Customization pictures being uploaded, per product; and the highest slot each product has used this session,
  // so a picture removed and another added never share a slot (Undo would otherwise collide).
  const [uploadingPics, setUploadingPics] = useState<Record<string, number>>({})
  const usedSlot = useRef<Record<string, number>>({})
  const [failure, setFailure] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [resumable, setResumable] = useState<{ edit: PiEditState; reason: string; at: string } | null>(null)
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({})
  const [reviewing, setReviewing] = useState(false)
  // What was last saved (or loaded), to tell unsaved edits from saved ones.
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(first ? JSON.stringify({ edit: first, reason: '' }) : null)
  // The PI's Fabric & Finish sheet (20270431000000). When it carries figures,
  // the Fabric cost and Packing cost lines follow it — in this preview and on
  // the server, which reads the same rows and prices with the same function.
  const [sheetLines, setSheetLines] = useState<readonly FabricFinishLine[] | null>(null)
  /** Every read the form starts from is in: the typed costs above all, which would otherwise land on top of a tick. */
  const [allRead, setAllRead] = useState(false)

  useEffect(() => {
    let live = true
    void (async () => {
      const content = preloaded ?? await loadPiContentAsViewer(supabase, submissionId)
      if (!live) return
      if (!content) { setLoadError('This PI could not be opened for editing. Reload the page and try again.'); return }
      if (!preloaded) {
        const initial = waiting ? editStateFromProposal(content, waiting.proposal) : initialEditState(content)
        setCurrent(content)
        setState(initial)
        setReason(waiting?.reason ?? '')
        setSavedSnapshot(JSON.stringify({ edit: initial, reason: waiting?.reason ?? '' }))
      }
      // The sheet, a resumable edit and the picture links do not depend on each other: asked together, not one after another.
      const paths = content.images.map(i => i.storage_path)
      await Promise.all([
        // Costs the version in force typed over the sheet stay typed.
        mode === 'propose' && orderId && !preloaded && !waiting
          ? supabase.from('order_pi_versions').select('typed:proposal->typed_costs').eq('order_id', orderId).eq('status', 'approved').maybeSingle().then(({ data }) => {
            const typed = (data as { typed?: TypedCosts | null } | null)?.typed
            if (!live || !typed) return
            setState(s => s && withTypedCosts(s, typed))
            setSavedSnapshot(JSON.stringify({ edit: withTypedCosts(initialEditState(content), typed), reason: '' }))
          })
          : null,
        supabase.rpc('order_submission_fabric_finish_read', { p_submission_id: submissionId }).then(sheet => {
          if (live) setSheetLines(sheet.error ? [] : (parseFabricFinishData(sheet.data)?.lines ?? []))
        }),
        // An unsent edit was made on the PI in force: continuing it here would drop the waiting version's changes.
        mode === 'propose' && orderId && !waiting
          ? supabase.from('order_pi_edit_drafts').select('edit, reason, updated_at').eq('order_id', orderId).maybeSingle().then(({ data }) => {
            if (live && data) setResumable({ edit: data.edit as PiEditState, reason: data.reason ?? '', at: data.updated_at })
          })
          : null,
        // Signed links for the pictures already on the PI (private bucket).
        paths.length > 0
          ? supabase.storage.from('order-files').createSignedUrls(paths, 600).then(({ data: signed }) => {
            if (live && signed) setPhotoUrls(Object.fromEntries(signed.filter(s => s.signedUrl && s.path).map(s => [s.path as string, s.signedUrl as string])))
          })
          : null,
      ])
      if (live) setAllRead(true)
    })()
    return () => { live = false }
  }, [supabase, submissionId, orderId, mode, preloaded, waiting])

  // A resumed edit can carry photos uploaded in an earlier session: sign them
  // too, so the preview shows what will be submitted rather than "No photo".
  const unsignedNewPhotos = useMemo(() => (state?.items ?? [])
    .flatMap(i => [...(i.photo.kind === 'new' ? [i.photo.storage_path] : []), ...(i.pictures ?? []).map(p => p.storage_path)])
    .filter(path => !photoUrls[path]), [state, photoUrls])
  useEffect(() => {
    if (unsignedNewPhotos.length === 0) return
    let live = true
    void supabase.storage.from('order-files').createSignedUrls(unsignedNewPhotos, 600).then(({ data }) => {
      if (!live || !data) return
      const signed = data.filter(s => s.signedUrl && s.path).map(s => [s.path as string, s.signedUrl as string])
      if (signed.length > 0) setPhotoUrls(u => ({ ...u, ...Object.fromEntries(signed) }))
    })
    return () => { live = false }
  }, [supabase, unsignedNewPhotos])

  const problems = useMemo(() => (state ? validateEdit(state) : []), [state])
  const sheetCosts = useMemo(() => {
    // An export PI's FOB price already includes them, and the sheet is in rupees.
    if (!state || !sheetLines || sheetLines.length === 0 || contentUsdRate(current)) return null
    const costs = sheetCostsForEdit(sheetLines, editQuantities(state), clientFabricLeft(current, state))
    return costs.hasSheet ? { fabric: costs.fabric, packing: costs.packing, boeFabric: costs.boeFabric } : null
  }, [current, state, sheetLines])
  // The products the sheet charges fabric for, when BOE supplies it.
  const withFabric = useMemo(() => (state?.items ?? []).filter(i => (sheetCosts?.boeFabric.get(i.item_sequence.trim()) ?? 0) > 0).map(i => i.key), [state, sheetCosts])
  const priced = useMemo(() => (current && state && problems.length === 0 ? priceEdit(current, state, sheetCosts) : null), [current, state, problems, sheetCosts])
  // An export PI is edited in dollars; its rate is typed below the figures.
  const usdRate = editUsdRate(current, state)
  const money = ownMoney(usdRate)
  const unit = usdRate ? '$' : '₹'
  const inRupees = usdRate && priced?.commercial.grand_total != null ? rupeesBeside(toRupees(priced.commercial.grand_total, usdRate), usdRate) : null
  const diff = useMemo(() => {
    if (!current || !state || !priced) return null
    const rate = editUsdRate(current, state)
    const lines = priced.lines.map((l, i) => ({
      id: l.item.id ?? l.item.key, product_name: l.item.product_name, source_product_code: l.item.source_product_code,
      dimensions: l.item.dimensions, material: l.item.material, customization: l.item.customization,
      quantity: l.quantity, cost_per_piece: l.cost_per_piece, total_amount: l.total_amount, sort_order: i, source_row: 1,
      item_sequence: l.item.item_sequence,
    }))
    const rep = new Map(current.images.filter(m => m.role === 'representative').map(m => [m.item_id, m]))
    const images = priced.lines.flatMap(l => {
      const id = l.item.id ?? l.item.key
      if (l.item.photo.kind === 'new') return [{ item_id: id, role: 'representative' as const, position: 0, storage_path: l.item.photo.storage_path, mime_type: null, sha256: null, anchor_row: 1 }]
      if (l.item.photo.kind === 'remove') return []
      const r = l.item.id ? rep.get(l.item.id) : undefined
      return r ? [r] : []
    })
    const pictureRows = priced.lines.flatMap(l => {
      const id = l.item.id ?? l.item.key
      return itemPictures(current, l.item).map(p => ({ item_id: id, role: 'customization' as const, position: p.position,
        storage_path: p.storage_path, mime_type: p.mime_type, sha256: p.sha256, anchor_row: 1 }))
    })
    return diffPi(normalizePi(current), normalizePi({
      submission: { ...current.submission, ...state.header, ...state.terms, ...storedAmounts(priced.commercial, rate),
        ...(rate ? { usd_rate: rate } : {}), client_city: state.header.client_city },
      items: lines.map(l => storedAmounts(l, rate)) as PiContentItem[], images: [...images, ...pictureRows], clientFabric: priced.client_fabric,
    }))
  }, [current, state, priced])

  const set = useCallback((fn: (s: PiEditState) => PiEditState) => setState(s => (s ? fn(structuredClone(s)) : s)), [])
  const setItem = (key: string, patch: Partial<PiEditItem>) =>
    set(s => ({ ...s, items: s.items.map(i => (i.key === key ? { ...i, ...patch } : i)) }))

  // What the approvals say about the fabric, ticked once the sheet is here: a change like any other, not saved yet.
  const [asked, setAsked] = useState(fabricFrom)
  if (asked && state && allRead) {
    setAsked(null)
    setState(state.items.reduce((s, i) => {
      const seq = i.item_sequence.trim()
      return asked.client.includes(seq) && !i.client_fabric ? withClientFabric(s, i.key, { left: '' }, withFabric)
        : asked.boe.includes(seq) && i.client_fabric ? withClientFabric(s, i.key, null, withFabric) : s
    }, state))
  }

  // ── UNSAVED WORK IS NOT LOST TO A NAVIGATION ──
  // Dirty = what is on screen differs from what was last saved or loaded. The
  // browser's own prompt guards a reload or a closed tab; Back and Cancel ask
  // first (the app's existing pattern: permissions pages, DiscardGuard).
  const dirty = !!state && savedSnapshot !== null && JSON.stringify({ edit: state, reason }) !== savedSnapshot
  const dirtyRef = useRef(false)
  const router = useRouter()
  useEffect(() => { dirtyRef.current = dirty && busy !== 'submit' }, [dirty, busy])
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])
  // Leaving by any in-app link, Cancel and the page's one Back button included.
  useEffect(() => {
    const onLeave = askBeforeLeaving(() => dirtyRef.current, () => window.confirm(EDIT_PI_UNSAVED_PROMPT))
    document.addEventListener('click', onLeave, true)
    return () => document.removeEventListener('click', onLeave, true)
  }, [])

  const uploadPhoto = async (item: PiEditItem, file: File | undefined) => {
    if (!file) return
    setBusy('photo'); setFailure(null)
    const form = new FormData()
    form.set('submissionId', submissionId)
    form.set('itemId', item.id ?? item.key)
    form.set('file', file)
    try {
      const res = await fetch('/api/orders/pi-edits/photo', { method: 'POST', body: form })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) { setFailure(body.message ?? 'The photo could not be uploaded.'); return }
      setItem(item.key, { photo: { kind: 'new', storage_path: body.storage_path, sha256: body.sha256, mime_type: body.mime_type } })
      const { data } = await supabase.storage.from('order-files').createSignedUrl(body.storage_path, 600)
      if (data?.signedUrl) setPhotoUrls(u => ({ ...u, [body.storage_path]: data.signedUrl }))
    } finally { setBusy(null) }
  }

  /** Sets a product's customization pictures, remembering every slot it has used. */
  const setPictures = (item: PiEditItem, next: PiEditPicture[]) => {
    const seen = Math.max(usedSlot.current[item.key] ?? -1, ...itemPictures(current, item).map(p => p.position), ...next.map(p => p.position))
    usedSlot.current[item.key] = seen
    setItem(item.key, { pictures: next })
  }

  /** Adds customization pictures: each shrunk to a JPEG in the browser, stored, then appended in the order chosen. */
  const addPictures = async (item: PiEditItem, offered: File[]) => {
    const have = itemPictures(current, item)
    const { take, left } = fitPictures(offered.length, have.length, uploadingPics[item.key] ?? 0)
    if (left > 0) setFailure(`Only ${PI_EDIT_MAX_PICTURES} customization pictures fit on a product. ${left} not added.`)
    else setFailure(null)
    if (take === 0) return
    const files = offered.slice(0, take)
    const first = Math.max(usedSlot.current[item.key] ?? -1, ...have.map(p => p.position)) + 1
    usedSlot.current[item.key] = first + files.length - 1
    setUploadingPics(u => ({ ...u, [item.key]: (u[item.key] ?? 0) + files.length }))
    setBusy('photo')
    const results = await Promise.all(files.map(async (file, i): Promise<PiEditPicture | null> => {
      try {
        const jpeg = await toJpeg(file, 0.86, 1600)
        const form = new FormData()
        form.set('submissionId', submissionId)
        form.set('itemId', item.id ?? item.key)
        form.set('role', 'customization')
        form.set('position', String(first + i))
        form.set('file', jpeg, 'picture.jpg')
        const res = await fetch('/api/orders/pi-edits/photo', { method: 'POST', body: form })
        const body = await res.json().catch(() => ({}))
        if (!res.ok) return null
        return { storage_path: body.storage_path, sha256: body.sha256, mime_type: body.mime_type, position: first + i }
      } catch { return null }
    }))
    const stored = results.filter((r): r is PiEditPicture => r !== null)
    setUploadingPics(u => ({ ...u, [item.key]: Math.max(0, (u[item.key] ?? 0) - files.length) }))
    setBusy(null)
    if (stored.length < files.length) {
      setFailure(`${files.length - stored.length} of ${files.length} pictures could not be added. Check the file and try again.`)
    }
    if (stored.length === 0) return
    set(s => ({ ...s, items: s.items.map(i => (i.key === item.key ? { ...i, pictures: [...itemPictures(current, i), ...stored] } : i)) }))
    const { data } = await supabase.storage.from('order-files').createSignedUrls(stored.map(p => p.storage_path), 600)
    const signed = (data ?? []).filter(x => x.signedUrl && x.path).map(x => [x.path as string, x.signedUrl as string])
    if (signed.length > 0) setPhotoUrls(u => ({ ...u, ...Object.fromEntries(signed) }))
  }

  /**
   * Swaps two neighbouring pictures. The slot is part of a picture's storage key,
   * so each one is stored again under the other's slot (the bytes are fetched from
   * the signed link and sent through the same upload route); nothing is changed on
   * the PI until the edit is saved. A failure leaves the order as it was.
   */
  const movePicture = async (item: PiEditItem, from: number, to: number) => {
    const have = itemPictures(current, item)
    const a = have[from], b = have[to]
    if (!a || !b) return
    setBusy('photo'); setFailure(null)
    const restore = async (p: PiEditPicture, position: number): Promise<PiEditPicture | null> => {
      try {
        const url = photoUrls[p.storage_path] ?? (await supabase.storage.from('order-files').createSignedUrl(p.storage_path, 600)).data?.signedUrl
        if (!url) return null
        const blob = await (await fetch(url)).blob()
        const form = new FormData()
        form.set('submissionId', submissionId)
        form.set('itemId', item.id ?? item.key)
        form.set('role', 'customization')
        form.set('position', String(position))
        form.set('file', blob, 'picture.jpg')
        const res = await fetch('/api/orders/pi-edits/photo', { method: 'POST', body: form })
        const body = await res.json().catch(() => ({}))
        return res.ok ? { storage_path: body.storage_path, sha256: body.sha256, mime_type: body.mime_type, position, note: p.note } : null
      } catch { return null }
    }
    const [na, nb] = await Promise.all([restore(a, b.position), restore(b, a.position)])
    setBusy(null)
    if (!na || !nb) { setFailure('The pictures could not be reordered. Nothing was changed; please try again.'); return }
    const next = have.map(p => (p === a ? na : p === b ? nb : p)).sort((x, y) => x.position - y.position)
    set(s => ({ ...s, items: s.items.map(i => (i.key === item.key ? { ...i, pictures: next } : i)) }))
    const { data } = await supabase.storage.from('order-files').createSignedUrls([na.storage_path, nb.storage_path], 600)
    const signed = (data ?? []).filter(x => x.signedUrl && x.path).map(x => [x.path as string, x.signedUrl as string])
    if (signed.length > 0) setPhotoUrls(u => ({ ...u, ...Object.fromEntries(signed) }))
  }

  /** Customize image's "Add to pictures": the generated picture joins the strip and the product photo stays. */
  const addGenerated = async (item: PiEditItem, url: string | null) => {
    if (!url) { setFailure('That picture could not be added. Use it as the product photo or try again.'); return }
    try {
      const blob = await (await fetch(url)).blob()
      await addPictures(item, [new File([blob], 'customized.jpg', { type: blob.type || 'image/jpeg' })])
    } catch { setFailure('That picture could not be added. Please try again.') }
  }

  /** Saves the unsent edit (propose mode). Resolves true when it is safe to leave. */
  const saveDraft = async (): Promise<boolean> => {
    if (!state || !orderId) return false
    setBusy('save'); setFailure(null)
    const { error } = await supabase.from('order_pi_edit_drafts').upsert(
      { order_id: orderId, submission_id: submissionId, edit: state, reason: reason.trim() || null, updated_at: new Date().toISOString() },
      { onConflict: 'order_id,author_id' })
    setBusy(null)
    if (error) { setFailure('Your changes could not be saved just now. Nothing was lost on screen — try again.'); return false }
    setSavedSnapshot(JSON.stringify({ edit: state, reason }))
    setSavedAt(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }))
    return true
  }

  const submit = async () => {
    if (!state) return
    setBusy('submit'); setFailure(null)
    try {
      const startedAt = performance.now()
      const res = await fetch('/api/orders/pi-edits', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode, submissionId, edit: state, reason, ...(waiting ? { replacesVersionId: waiting.id } : {}) }),
      })
      const body = await res.json().catch(() => ({}))
      // Save timing (2026-12-15): the whole wait, beside the server's own steps.
      console.info('[Edit PI] save took', Math.round(performance.now() - startedAt), 'ms; server:', res.headers.get('Server-Timing'))
      if (!res.ok) { setFailure(piSaveFailureText(res.status, body)); setReviewing(false); return }
      dirtyRef.current = false
      // 20270122000000: a dates-only edit is not a new PI version.
      onDone(mode === 'propose'
        ? (body.dates_amended ? 'dates' : body.auto_approved ? 'in_force' : 'proposed')
        : 'applied')
    } finally { setBusy(null) }
  }

  /** Leaves for an upload door, saving the edit first so nothing is lost. */
  const leaveFor = async (href: string) => {
    if (dirty && mode === 'propose' && !waiting) {
      const ok = await saveDraft()
      if (!ok) return
    } else if (dirty && !window.confirm(EDIT_PI_UNSAVED_PROMPT)) {
      return
    }
    dirtyRef.current = false
    // Within the app, not a full reload: the record page goes to the section itself once it has drawn.
    router.push(href)
  }

  // The database asks for a reason once the PI has left draft (20261003000000): ask before sending, not after.
  const underReview = mode === 'apply' && !!current && !['draft', 'needs_changes'].includes(String(current.submission.status))
  const reasonRequired = mode === 'propose' || underReview
  const changed = diff ? editChangesSomething(diff) : false
  // The Reason box sits in the review, so the review opens without it; only the send waits for it.
  // Adding to a waiting version: its own changes alone are nothing new to send.
  const canReview = !!state && problems.length === 0 && changed && busy === null && (!waiting || dirty)
  const reasonMissing = reasonRequired && reason.trim() === ''
  const canSubmit = canReview && !reasonMissing

  // ── One-line summaries, so each section says what it holds before it is read ──
  const live = state?.items.filter(i => !i.removed) ?? []
  const added = state?.items.filter(i => i.id === null).length ?? 0
  const removed = state?.items.filter(i => i.removed).length ?? 0
  const summaries = state ? {
    client: [state.header.client_name, state.header.client_city].map(s => s.trim()).filter(Boolean).join(' · ') || 'Client not named',
    dates: [
      shortDay(state.header.due_date) ? `Due ${shortDay(state.header.due_date)}` : null,
      state.terms.fabric_responsibility ? fabricResponsibilityLabel(state.terms.fabric_responsibility) : null,
    ].filter(Boolean).join(' · ') || null,
    products: [`${live.length} line${live.length === 1 ? '' : 's'}`, added ? `${added} new` : null, removed ? `${removed} to remove` : null]
      .filter(Boolean).join(' · '),
    commercial: priced?.commercial.grand_total != null ? `Grand total ${money(priced.commercial.grand_total)}` : null,
  } : null

  const nav = [
    ['pi-edit-client', 'Client'],
    ['pi-edit-terms', 'Dates & terms'],
    ['pi-edit-products', 'Products'],
    ['pi-edit-commercial', 'Figures'],
    ['pi-edit-attachments', 'Attachments'],
    ['pi-edit-review', 'Review'],
  ] as const

  return (
    <div className="pi-edit-page">
      <div className="pi-edit-intro">
        <div className="pi-edit-intro-text">
          <p className="pi-edit-context">{context}</p>
          <p className={mode === 'propose' ? 'pi-edit-note pi-edit-note--propose' : 'pi-edit-note'}>{waiting ? addChangesNote(waiting.version, savesStraight) : mode === 'propose' ? EDIT_PI_PROPOSE_NOTE : 'Changes are saved to this PI draft.'}</p>
        </div>
      </div>

      {state && (
        <nav className="pi-edit-nav" aria-label="Sections">
          {nav.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
        </nav>
      )}

      {loadError && <div role="alert" className="pi-edit-alert">{loadError}</div>}
      {!state && !loadError && <div className="pi-edit-loading" role="status">Opening the PI…</div>}

      {state && resumable && (
        <div className="pi-edit-resume" role="status">
          <span>You have unsent changes saved {new Date(resumable.at).toLocaleString('en-IN')}.</span>
          <button type="button" className="boe-btn boe-btn-primary" onClick={() => {
            setState(resumable.edit); setReason(resumable.reason); setResumable(null)
            setSavedSnapshot(JSON.stringify({ edit: resumable.edit, reason: resumable.reason }))
          }}>Continue them</button>
          <button type="button" className="boe-btn boe-btn-ghost" onClick={() => setResumable(null)}>Start from the current PI</button>
        </div>
      )}

      {state && summaries && (
        <>
          <Section id="pi-edit-client" title="Client and addresses" summary={summaries.client}>
            <div className="pi-edit-grid">
              {PI_EDIT_HEADER_FIELDS.filter(f => !DATE_KEYS.includes(f.key)).map(f => (
                <label key={f.key} className={f.kind === 'textarea' ? 'pi-edit-field pi-edit-field--wide' : 'pi-edit-field'}>
                  <span>{f.label}{'required' in f && f.required ? ' *' : ''}</span>
                  {f.kind === 'textarea'
                    ? <textarea rows={2} value={state.header[f.key]} maxLength={f.max} className="boe-input"
                        onChange={e => { const v = e.target.value; set(s => ({ ...s, header: { ...s.header, [f.key]: v } })) }} />
                    : <input value={state.header[f.key]} maxLength={'max' in f ? f.max : undefined} className="boe-input"
                        onChange={e => { const v = e.target.value; set(s => ({ ...s, header: { ...s.header, [f.key]: v } })) }} />}
                </label>
              ))}
            </div>
          </Section>

          <Section id="pi-edit-terms" title="Dates and commercial terms" summary={summaries.dates}>
            <div className="pi-edit-grid">
              {PI_EDIT_HEADER_FIELDS.filter(f => DATE_KEYS.includes(f.key)).map(f => (
                <label key={f.key} className="pi-edit-field">
                  <span>{f.label}</span>
                  <input type={f.kind === 'date' ? 'date' : 'text'} value={state.header[f.key]} className="boe-input"
                    onChange={e => { const v = e.target.value; set(s => ({ ...s, header: { ...s.header, [f.key]: v } })) }} />
                </label>
              ))}
              <label className="pi-edit-field">
                <span>Fabric *</span>
                <select value={state.terms.fabric_responsibility} className="boe-input"
                  onChange={e => { const v = e.target.value as PiEditState['terms']['fabric_responsibility']
                    set(s => mode === 'propose' && current
                      ? withFabricResponsibility(s, v, initialEditState(current), withFabric)
                      : { ...s, terms: { ...s.terms, fabric_responsibility: v } }) }}>
                  <option value="">Choose…</option>
                  {FABRIC_RESPONSIBILITY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <label className="pi-edit-field">
                <span>Billing % (optional)</span>
                <input inputMode="decimal" value={state.terms.billing_percentage} className="boe-input"
                  onChange={e => { const v = e.target.value; set(s => ({ ...s, terms: { ...s.terms, billing_percentage: v } })) }} />
              </label>
              {PI_EDIT_TERMS_FIELDS.map(f => (
                <label key={f.key} className="pi-edit-field pi-edit-field--wide">
                  <span>{f.label}</span>
                  <textarea rows={2} value={state.terms[f.key]} maxLength={f.max} className="boe-input"
                    onChange={e => { const v = e.target.value; set(s => ({ ...s, terms: { ...s.terms, [f.key]: v } })) }} />
                </label>
              ))}
            </div>
          </Section>

          <Section
            id="pi-edit-products"
            title="Products and customization"
            summary={summaries.products}
            aside={
              <button type="button" className="boe-btn boe-btn-ghost pi-edit-add"
                onClick={() => set(s => ({ ...s, items: [...s.items, newEditItem(crypto.randomUUID())] }))}>
                <Plus size={14} aria-hidden="true" /> Add product
              </button>
            }
          >
            <ol className="pi-edit-products">
              {state.items.map((item, n) => {
                // A PI that is not yet an Order is numbered by where the line stands, so the
                // code shown moves as lines are removed, added or inserted. An Order's own
                // numbers are permanent: a stored one is shown as it is, a new one waits.
                const orderCode = (it: typeof item): string | null => {
                  if (mode !== 'propose') return null
                  const seq = piLineNumber(it.item_sequence)
                  const operational = formatOrderOperationalNumber(orderNumber)
                  return operational !== null && seq !== null && seq > 0 ? `${operational}-${formatBoeItemCode(seq)}` : null
                }
                const lineCode = mode === 'apply'
                  ? (item.removed ? null : formatBoeItemCode(state.items.slice(0, n + 1).filter(i => !i.removed).length))
                  : formatPiLineCode(item.item_sequence)
                const repPath = item.photo.kind === 'new' ? item.photo.storage_path
                  : item.photo.kind === 'remove' ? null
                  : current?.images.find(m => m.item_id === item.id && m.role === 'representative')?.storage_path ?? null
                const line = priced?.lines.find(l => l.item.key === item.key)
                const photoButtons = (
                  <>
                    <label className="boe-btn boe-btn-ghost pi-edit-icon-btn" title={repPath ? 'Replace photo' : 'Add photo'}>
                      {repPath ? <RefreshCw size={16} aria-hidden="true" /> : <ImagePlus size={16} aria-hidden="true" />}
                      <input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={busy !== null}
                        aria-label={`${repPath ? 'Replace' : 'Add'} photo for product ${n + 1}`}
                        onChange={e => { void uploadPhoto(item, e.target.files?.[0]); e.target.value = '' }} />
                    </label>
                    {repPath && (
                      <button type="button" className="boe-btn boe-btn-ghost pi-edit-icon-btn" title="Remove photo"
                        aria-label={`Remove photo of product ${n + 1}`}
                        onClick={() => setItem(item.key, { photo: { kind: 'remove' } })}>
                        <X size={16} aria-hidden="true" />
                      </button>
                    )}
                  </>
                )
                const label = item.removed ? `Product ${n + 1} — will be removed`
                  : item.id === null ? [lineCode, 'New product'].filter(Boolean).join(' · ')
                  : [lineCode, item.product_name].map(s => (s ?? '').trim()).filter(Boolean).join(' · ') || `Product ${n + 1}`
                return (
                  <li key={item.key} aria-label={`Product ${n + 1}`}
                      className={item.removed ? 'pi-edit-product pi-edit-product--removed' : item.id === null ? 'pi-edit-product pi-edit-product--new' : 'pi-edit-product'}>
                    <div className="pi-edit-product-head">
                      <strong className="pi-edit-product-title">{label}</strong>
                      {line && !item.removed && <span className="pi-edit-product-total">{money(line.total_amount)}</span>}
                      {mode === 'apply' && (
                        <button type="button" className="boe-btn boe-btn-ghost pi-edit-product-toggle"
                          aria-label={`Insert a product after product ${n + 1}`}
                          onClick={() => set(s => ({ ...s, items: [...s.items.slice(0, n + 1), newEditItem(crypto.randomUUID()), ...s.items.slice(n + 1)] }))}>
                          <Plus size={13} aria-hidden="true" /> Insert below
                        </button>
                      )}
                      <button type="button" className="boe-btn boe-btn-ghost pi-edit-product-toggle"
                        aria-label={item.removed ? `Keep product ${n + 1}` : `Remove product ${n + 1}`}
                        onClick={() => (item.id === null
                          ? set(s => ({ ...s, items: s.items.filter(i => i.key !== item.key) }))
                          : setItem(item.key, { removed: !item.removed }))}>
                        {item.removed ? <><RotateCcw size={13} aria-hidden="true" /> Keep</> : <><Trash2 size={13} aria-hidden="true" /> Remove</>}
                      </button>
                    </div>
                    {!item.removed && (
                      <div className="pi-edit-product-body">
                        <div className="pi-edit-photo-frame">
                          {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed URL from a private bucket */}
                          {repPath && photoUrls[repPath] ? <img src={photoUrls[repPath]} alt="" /> : <span>No photo</span>}
                        </div>
                        {/* One row of icon buttons under the photo, as in Quotations: Customize image (a draft), Replace photo, Remove photo. */}
                        {mode === 'apply' && (
                          <PiImageRegenerate supabase={supabase} submissionId={submissionId} itemId={item.id ?? item.key}
                            sourcePath={repPath} customization={item.customization} disabled={busy !== null}
                            productName={item.product_name} dimensions={item.dimensions} material={item.material}
                            canRevert={item.id !== null && item.photo.kind === 'new'
                              && !!current?.images.some(m => m.item_id === item.id && m.role === 'representative')}
                            onUse={(photo, url) => {
                              setItem(item.key, { photo: { kind: 'new', ...photo } })
                              if (url) setPhotoUrls(u => ({ ...u, [photo.storage_path]: url }))
                            }}
                            onRevert={() => setItem(item.key, { photo: { kind: 'keep' } })}
                            onAddToPictures={(_photo, url) => { void addGenerated(item, url) }}
                            trailing={photoButtons} />
                        )}
                        {mode !== 'apply' && <div className="pi-edit-photo-actions">{photoButtons}</div>}
                        <div className="pi-edit-grid pi-edit-grid--product">
                          {orderCode(item) !== null ? (
                            /* AN ORDER'S CODE IS ITS OWN (owner, 2026-10-27): 537-BE0001, never
                               the workbook's cell (538-B001 on a sheet whose order number was
                               typed one ahead). Read-only; the stored workbook code is kept. */
                            <label className="pi-edit-field pi-edit-f2"><span>Code</span>
                              <input value={orderCode(item) ?? ''} readOnly className="boe-input" /></label>
                          ) : (
                            <label className="pi-edit-field pi-edit-f2"><span>Code</span>
                              <input value={item.source_product_code} maxLength={100} className="boe-input" onChange={e => setItem(item.key, { source_product_code: e.target.value })} /></label>
                          )}
                          <label className="pi-edit-field pi-edit-field--wide pi-edit-f5"><span>Name *</span>
                            <input value={item.product_name} maxLength={300} className="boe-input" onChange={e => setItem(item.key, { product_name: e.target.value })} /></label>
                          <label className="pi-edit-field pi-edit-f2"><span>Qty *</span>
                            <input inputMode="decimal" value={item.quantity} className="boe-input" onChange={e => setItem(item.key, { quantity: e.target.value })} /></label>
                          <label className="pi-edit-field pi-edit-f3"><span>Price per piece ({unit}) *</span>
                            <input inputMode="decimal" value={item.cost_per_piece} className="boe-input" onChange={e => setItem(item.key, { cost_per_piece: e.target.value })} /></label>
                          <label className="pi-edit-field pi-edit-f6"><span>Dimensions</span>
                            <textarea rows={2} value={item.dimensions} maxLength={500} className="boe-input" onChange={e => setItem(item.key, { dimensions: e.target.value })} /></label>
                          <label className="pi-edit-field pi-edit-f6"><span>Material</span>
                            <textarea rows={2} value={item.material} maxLength={1000} className="boe-input" onChange={e => setItem(item.key, { material: e.target.value })} /></label>
                          <label className="pi-edit-field pi-edit-field--wide"><span>Customization / Remarks</span>
                            <textarea rows={2} value={item.customization} maxLength={2000} className="boe-input" onChange={e => setItem(item.key, { customization: e.target.value })} /></label>
                          {mode === 'propose' && (withFabric.includes(item.key) || item.client_fabric) && (() => {
                            const boeCost = sheetCosts?.boeFabric.get(item.item_sequence.trim()) ?? null
                            const client = item.client_fabric ?? null
                            const change = (next: { left: string } | null) => set(s => withClientFabric(s, item.key, next, withFabric))
                            return (
                              <div className="pi-edit-field--wide pi-edit-client-fabric">
                                <label><input type="checkbox" checked={client !== null} onChange={e => change(e.target.checked ? { left: '' } : null)} /> <span>{CLIENT_FABRIC_LABEL}</span></label>
                                <small className="pi-edit-hint">{client
                                  ? boeCost === null ? 'No fabric cost is recorded for this product. Check the Fabric cost below.' : `${formatInr(boeCost)} comes off the fabric cost.`
                                  : `BOE supplies it: ${formatInr(boeCost ?? 0)} in the fabric cost.`}</small>
                                {client && (
                                  <label className="pi-edit-field"><span>If BOE still supplies part of it, its cost ({unit})</span>
                                    <input inputMode="decimal" value={client.left} placeholder="0" className="boe-input" onChange={e => change({ left: e.target.value })} /></label>
                                )}
                              </div>
                            )
                          })()}
                          <div className="pi-edit-field--wide">
                            <PiPictureStrip productLabel={`Product ${n + 1}`} pictures={itemPictures(current, item)} urls={photoUrls}
                              uploading={uploadingPics[item.key] ?? 0} disabled={busy !== null}
                              onChange={next => setPictures(item, next)} onAdd={files => { void addPictures(item, files) }}
                              onMove={(from, to) => { void movePicture(item, from, to) }}
                              onNote={(index, note) => setPictures(item, itemPictures(current, item).map((p, j) => (j === index ? { ...p, note } : p)))} />
                          </div>
                        </div>
                      </div>
                    )}
                  </li>
                )
              })}
            </ol>
            <p className="pi-edit-hint">{mode === 'apply'
              ? 'Product codes run BE0001, BE0002, BE0003 … in the order shown here, with none missing. Remove a product or insert one in the middle and the codes after it renumber when the PI is saved.'
              : 'A new product gets the next free item number when the PI is saved; numbers already used on this Order are never reused.'}</p>
          </Section>

          <Section id="pi-edit-commercial" title="Commercial figures" summary={summaries.commercial}>
            <div className="pi-edit-grid">
              {([['discount_amount', `Discount (${unit})`], ['fabric_cost', `Fabric cost (${unit})`], ['packing_cost', `Packing cost (${unit})`],
                 ['transportation_amount', `Transportation (${unit})`], ['gst_percent', 'GST %']] as const).map(([key, label]) => {
                // A figure the Fabric & Finish sheet gives is THE figure on a PI draft.
                // On a confirmed Order it can be typed over, and goes for approval.
                const fromSheet = key === 'fabric_cost' ? (sheetCosts?.fabric ?? null)
                  : key === 'packing_cost' ? (sheetCosts?.packing ?? null) : null
                const flag = key === 'fabric_cost' ? 'fabric_cost_typed' as const : key === 'packing_cost' ? 'packing_cost_typed' as const : null
                const typed = !!flag && !!state.commercial[flag]
                if (mode === 'propose' && flag && fromSheet !== null) {
                  return (
                    <label key={key} className="pi-edit-field">
                      <span>{label}</span>
                      <input inputMode="decimal" value={typed ? state.commercial[key] : String(fromSheet)} className="boe-input" aria-describedby={`pi-edit-${key}-sheet`}
                        onChange={e => { const v = e.target.value; set(s => ({ ...s, commercial: { ...s.commercial, [key]: v, [flag]: true } })) }} />
                      <small id={`pi-edit-${key}-sheet`} className="pi-edit-hint">
                        {typed ? <>Fabric &amp; Finish sheet: {formatInr(fromSheet)}.{' '}
                          <button type="button" className="boe-btn boe-btn-ghost"
                            onClick={() => set(s => ({ ...s, commercial: { ...s.commercial, [key]: String(fromSheet), [flag]: false } }))}>
                            Use sheet figure
                          </button></> : 'From the Fabric & Finish sheet. You can type over it.'}
                      </small>
                    </label>
                  )
                }
                return (
                <label key={key} className="pi-edit-field">
                  <span>{label}</span>
                  {fromSheet !== null ? (
                    <>
                      <input inputMode="decimal" value={formatInr(fromSheet)} className="boe-input" readOnly aria-describedby={`pi-edit-${key}-sheet`} />
                      <small id={`pi-edit-${key}-sheet`} className="pi-edit-hint">{SHEET_COST_NOTE}</small>
                    </>
                  ) : (
                  <input inputMode="decimal" value={state.commercial[key]} className="boe-input"
                    placeholder={key !== 'gst_percent' && key !== 'discount_amount' ? 'Blank keeps what the PI states' : undefined}
                    onChange={e => { const v = e.target.value; set(s => ({ ...s, commercial: { ...s.commercial, [key]: v } })) }} />
                  )}
                </label>
                )
              })}
            </div>
            {usdRate !== null && (
              <div className="pi-edit-grid">
                <label className="pi-edit-field"><span>Rupees per dollar *</span>
                  <input inputMode="decimal" value={state.commercial.usd_rate ?? ''} className="boe-input"
                    onChange={e => { const v = e.target.value; set(s => ({ ...s, commercial: { ...s.commercial, usd_rate: v } })) }} />
                </label>
              </div>
            )}
            {priced && (
              <dl className="pi-edit-figures">
                {editProductFigures(priced.commercial).map(figure => (
                  <div key={figure.key}><dt>{figure.label}</dt><dd>{figure.amount === null ? 'Not stated' : money(figure.amount)}</dd></div>
                ))}
                <div><dt>Total before GST</dt><dd>{priced.commercial.total_before_gst === null ? 'Not stated' : money(priced.commercial.total_before_gst)}</dd></div>
                <div><dt>GST</dt><dd>{priced.commercial.gst_amount === null ? 'Not stated' : money(priced.commercial.gst_amount)}</dd></div>
                <div className="pi-edit-figures-total"><dt>Grand total</dt><dd>{priced.commercial.grand_total === null ? 'Not stated' : money(priced.commercial.grand_total)}</dd></div>
                {inRupees && <div><dt>In rupees</dt><dd>{inRupees}</dd></div>}
              </dl>
            )}
            {priced && (
              <p className="pi-edit-hint">
                {priced.moneyChanged
                  ? 'Re-priced: line total = quantity × price; GST on the total before GST. The server prices it again when you save.'
                  : 'No quantity, price or cost changed, so every figure is exactly as the approved PI states it.'}
              </p>
            )}
          </Section>

          <Section id="pi-edit-attachments" title="Attachments" summary="Design Files, Client PO and the PI workbook">
            <div className="pi-edit-attach">
              <div className="pi-edit-attach-item">
                <Paperclip size={15} aria-hidden="true" />
                <div className="pi-edit-attach-text">
                  <p className="pi-edit-attach-title">Design Files and Client PO</p>
                  <p className="pi-edit-attach-line">Design Files: {attachments.designFiles}</p>
                  <p className="pi-edit-attach-line">Client PO: {attachments.clientPo}</p>
                  <p className="pi-edit-hint">
                    {mode === 'propose'
                      ? 'New or replacement files are reviewed by an Admin and then accepted by Operations. Product pictures stay with each product above.'
                      : 'Attached to this PI draft and sent with it for approval. Product pictures stay with each product above.'}
                  </p>
                </div>
                {attachments.uploadDocumentsHref && (
                  <button type="button" className="boe-btn boe-btn-ghost" disabled={busy !== null}
                    onClick={() => void leaveFor(attachments.uploadDocumentsHref as string)}>
                    Upload files
                  </button>
                )}
              </div>
              {attachments.uploadWorkbookHref && (
                <div className="pi-edit-attach-item">
                  <FileSpreadsheet size={15} aria-hidden="true" />
                  <div className="pi-edit-attach-text">
                    <p className="pi-edit-attach-title">Replace with a revised PI workbook</p>
                    <p className="pi-edit-hint">
                      Use this instead of editing here when Sales has a corrected .xlsx. It becomes a proposed version: the
                      current PI stays in force until an Admin approves it, and the original workbook of every version is kept.
                    </p>
                  </div>
                  <button type="button" className="boe-btn boe-btn-ghost" disabled={busy !== null}
                    onClick={() => void leaveFor(attachments.uploadWorkbookHref as string)}>
                    Upload revised workbook
                  </button>
                </div>
              )}
              {attachments.note && <p className="pi-edit-hint">{attachments.note}</p>}
              {mode === 'propose' && <p className="pi-edit-hint">{EDIT_PI_WORKBOOK_NOTE}</p>}
            </div>
          </Section>

          <Section id="pi-edit-review" title="Review changes"
            summary={diff && changed ? summarizeChanges(diff, money).join(' · ') : 'No changes yet'}>
            <label className="pi-edit-field pi-edit-field--wide">
              <span>{reasonRequired ? 'Why is the PI being revised? *' : 'Reason (needed only once the PI is under review)'}</span>
              <textarea rows={2} maxLength={500} value={reason} className="boe-input" onChange={e => setReason(e.target.value)} />
            </label>
            {problems.length > 0 && (
              <ul role="alert" className="pi-edit-problems">
                {problems.slice(0, 6).map(p => <li key={p.message}>{p.message}</li>)}
              </ul>
            )}
            {diff && changed && (
              <div className="pi-edit-diff">
                <PiDiffView diff={diff} />
              </div>
            )}
          </Section>
        </>
      )}

      {state && (
        <div className="pi-edit-bar" role="region" aria-label="Save">
          <span className="pi-edit-bar-status" role="status">
            {failure
              ? <span className="pi-edit-bar-failure">{failure}</span>
              : busy === 'photo' ? 'Uploading photo…'
              : problems.length > 0 ? `To review: ${problems[0].message}`
              : reviewing && reasonMissing ? 'Say why the PI is changing, in Reason, to save it'
              : dirty ? 'Unsaved changes'
              : savedAt ? `Saved ${savedAt}`
              : waiting ? `Nothing added to V${waiting.version} yet`
              : changed ? 'Changes ready to review' : 'No changes'}
          </span>
          <Link href={backHref} className="boe-btn boe-btn-ghost" aria-disabled={busy === 'submit'}>Cancel</Link>
          {mode === 'propose' && !waiting && (
            <button type="button" className="boe-btn boe-btn-ghost" onClick={() => void saveDraft()} disabled={busy !== null || !dirty}>
              {busy === 'save' ? 'Saving…' : 'Save and continue later'}
            </button>
          )}
          {!reviewing ? (
            <button type="button" className="boe-btn boe-btn-primary" disabled={!canReview}
              onClick={() => {
                setReviewing(true)
                // Wakes the connection while the person reads the review: a connection that went dead while the
                // form was filled costs Chrome ~10 s to give up on (measured 2026-12-15), better here than on Save.
                void fetch('/manifest.json', { method: 'HEAD', cache: 'no-store' }).catch(() => {})
                document.getElementById('pi-edit-review')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }}>
              Review changes
            </button>
          ) : (
            <button type="button" className="boe-btn boe-btn-primary" disabled={!canSubmit} onClick={() => void submit()}>
              {busy === 'submit' ? 'Sending…' : waiting && savesStraight ? 'Save and send to Operations' : mode === 'propose' ? 'Submit for approval' : 'Save PI'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** The comparison, as a reader takes it in: fields, then products, then money. */
const MONEY_FIELDS = new Set(['gross_product_amount', 'total_before_gst', 'gst_amount', 'grand_total', 'discount_amount'])
const MONEY_LINE_LABELS = new Set(['Price', 'Line total'])

export function PiDiffView({ diff }: { diff: ReturnType<typeof diffPi> }) {
  const plain = ownMoney(diff.usdRate)
  const asMoney = (v: string) => (v !== '' && Number.isFinite(Number(v)) ? plain(Number(v)) : v)
  const money = (n: number | null) => (n === null ? '' : `${n > 0 ? '+' : '−'}${plain(Math.abs(n))}`)
  const fieldValue = (key: string, v: string) => (MONEY_FIELDS.has(key) ? asMoney(v) : v)
  const lineValue = (label: string, v: string) => (MONEY_LINE_LABELS.has(label) ? asMoney(v) : v)
  if (!editChangesSomething(diff)) return <div style={{ fontSize: '12.5px', color: colors.muted }}>No changes.</div>
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '12.5px' }}>
      {diff.fields.length > 0 && (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr style={{ color: colors.muted, fontSize: '12px', textAlign: 'left' }}><th>Field</th><th>Current</th><th>Proposed</th></tr></thead>
          <tbody>
            {diff.fields.map(f => (
              <tr key={f.key} style={{ borderTop: `1px solid ${colors.border}` }}>
                <td style={{ padding: '4px 6px 4px 0', fontWeight: 600 }}>{f.label}</td>
                <td style={{ padding: '4px 6px', color: colors.secondary, textDecoration: 'line-through' }}>{fieldValue(f.key, f.before) || '—'}</td>
                <td style={{ padding: '4px 0 4px 6px' }}>{fieldValue(f.key, f.after) || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {diff.added.map(l => (
        <div key={l.id} style={{ color: '#276247' }}>+ Added <strong>{l.name}</strong> · {l.quantity} × {l.rate === null ? '' : plain(l.rate)} = {l.total === null ? '' : plain(l.total)}</div>
      ))}
      {diff.removed.map(l => (
        <div key={l.id} style={{ color: colors.red }}>− Removed <strong>{l.name}</strong>{l.total === null ? '' : ` (${plain(l.total)})`}</div>
      ))}
      {diff.changed.map(c => (
        <div key={c.id}>
          <strong>{c.name}</strong>
          {c.totalDelta !== null && <span style={{ marginLeft: '6px', fontWeight: 700 }}>{money(c.totalDelta)}</span>}
          <ul style={{ margin: '2px 0 0', paddingLeft: '18px' }}>
            {c.changes.map(x => <li key={x.label}>{x.label}: <s style={{ color: colors.secondary }}>{lineValue(x.label, x.before) || '—'}</s> → {lineValue(x.label, x.after) || '—'}</li>)}
          </ul>
        </div>
      ))}
      {diff.grandTotalDelta !== null && (
        <div style={{ fontWeight: 700 }}>Grand total {money(diff.grandTotalDelta)}</div>
      )}
    </div>
  )
}
