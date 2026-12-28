'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { useParams, useRouter } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchAccess, fetchLibrary, fetchRework, photoUrl, trainingKeys, type ReworkAsk } from '@/lib/pricing/training/api'
import { lineWood, pickFor, withPick } from '@/lib/pricing/training/match'
import { closeNotesFor, sendFeedback, type FeedbackDoc } from '@/lib/pricing/learning/api'
import type { DiffersReport } from '@/components/pricing/training/TaughtPrice'
import { Check, ChevronRight, FileUp, LayoutGrid, Palette, Paperclip, Plus, Save, Trash2, X } from 'lucide-react'
import { saveProblem } from '@/lib/quotations/saveCheck'
import { clearDraft, draftAction, draftKey, draftWhen, readDraft, writeDraft } from '@/lib/quotations/localDraft'
import { fetchVersions, issuedAt } from '@/lib/quotations/versions'
import { askBeforeLeaving } from '@/lib/navigation/leaveGuard'
import { stateOfCity } from '@/lib/quotations/cities'
import { QuotationsLayout } from '@/components/layout/QuotationsLayout'
import { ModulePageSkeleton } from '@/components/layout/ModulePageSkeleton'
import { OPEN_FRESH_MS } from '@/lib/quotations/openQuotation'
import { useQuotations } from '@/hooks/useQuotations'
import { useDisplaySubject } from '@/hooks/queries/useDisplaySubject'
import { canAccessManagementModule } from '@/lib/permissions/moduleVisibility'
import { formatINR } from '@/lib/currency'
import { istDateOf } from '@/lib/istDate'
import {
  STATUS_LABEL, errorKind, errorText, fetchQuotation, fetchPictureMark, pictureMarkKey, pictureSrc, quotationKeys, setPictureMark, saveDoc, saveQuotation,
  setStatus as setStatusRpc, shareQuotation, fetchHints, type PriceHint, uploadPicture, type Header, type Quotation, type QuotationStatus,
  fetchSuggestionSettings, suggestionsKey, fetchPaymentDetails, deleteCheckKey, fetchDeleteCheck,
} from '@/lib/quotations/api'
import {
  DIMENSION_UNITS, MAX_CHOICES, SUPPLY_STATES, choiceCounts, choiceLabel, computeTotals, copyChoiceTo, costingSums, discountShare, formatDateIN, gstModeForState, moveLineToArea, validUntil,
  type ChoiceKey, type QuoteArea, type QuoteLine,
} from '@/lib/quotations/math'
import { CLOSING, DEFAULT_CLIENT_NOTE, EXPECTATIONS, EXPECTATIONS_TITLE, TERMS } from '@/lib/quotations/terms'
import { REQUEST_CARD_ID } from '@/lib/quotations/needsYou'
import { ImportDialog } from './ImportDialog'
import { WANTS } from '@/lib/quotations/importBoq'
import { lineDetails } from '@/lib/quotations/pictureStudio'
import { tableSize } from '@/lib/quotations/tableResize'
import { StudioDialog } from './StudioDialog'
import { TeachPanel } from './TeachPanel'
import { VersionsCard } from './VersionsCard'
import { RequestCard } from './RequestCard'
import { DeleteQuotationDialog } from './DeleteQuotationDialog'
import { RenameQuotationDialog } from './RenameQuotationDialog'
import { DuplicateQuotationDialog } from './DuplicateQuotationDialog'
import { ChangeSalesPersonDialog } from './SalesPerson'
import { SavingCover } from './SavingCover'
import { SAVE_LIMIT_MS, slowSaveNote, withLimit } from '@/lib/quotations/saveGuard'
import { useSalesAccess } from '@/hooks/useSalesAccess'
import { ProductRow } from './ProductLine'
import { DeleteProductDialog, UndoRedo } from './DeleteProduct'
import { NO_STEPS, nextRedo, redoRemove, removeLine, undoRemove, type RemovedSteps } from '@/lib/quotations/removedLines'
import { DocumentsRow } from './Files'
import { addDocument, fetchDocuments, openQuoteFile, removeDocument, uploadQuoteFile, type QuoteFile } from '@/lib/quotations/files'
import { NEW_AREA, useRowActions } from './rowActions'
import { CopyChoiceDialog } from './ChoicesPanel'
import { CostingPage } from './CostingPage'
import { effectiveLeadTime } from './LeadTime'
import { TopPanel, LOCKED } from './TopPanel'
import { ClientCard } from './ClientCard'
import { AREA_SUGGESTIONS, tintStyle } from './areaTint'
import { PictureViewer, viewerItemsOf } from './PictureViewer'
import { MyDetailsReminder } from './MyDetails'
import { productType } from '@/lib/pricing/features'
import { priceLine, type Fit, type ModelSuggestion } from '@/lib/pricing/model'
import { fetchPool, poolWords } from '@/lib/pricing/pool'
import { compareEngines } from '@/lib/pricing/exam'
import { fetchFactsFor } from '@/lib/pricing/photoFactsApi'
import s from './quotations.module.css'

const newKey = () => `n${Math.random().toString(36).slice(2, 10)}`
const blankLine = (area_key: string | null, tax_rate: number): QuoteLine => ({
  key: newKey(), area_key, name: '', size_text: '', spec: '', material: '', finish: '', category: '',
  qty_mode: 'per_unit', qty: 1, unit_price: null, tax_rate, image_path: null, is_optional: false, client_note: '', internal_note: '',
})
const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const EMAIL_PROBLEM = 'Check the email address.'
type Msg = { tone: 'ok' | 'bad' | 'warn'; text: string; undo?: () => void; undoLabel?: string } | null

export default function BuilderScreen() {
  const { id } = useParams<{ id: string }>()
  const { supabase, profile, loading, signOut, access, accessLoaded, notSetUp } = useQuotations()
  // "Why?" under a suggested price, with the way to correct the logic, is for the Pricing module's people (owner, 15 Nov 2026):
  // Admin, or switched on per person in Control Center → Access. Decided the way ModuleGuard decides entry to /pricing.
  const subject = useDisplaySubject()
  const seesWhy = subject.ready && canAccessManagementModule({ role: subject.subjectRole, moduleKey: 'pricing', isModuleActive: true, permissions: subject.subjectPermissionsByModule.get('pricing') ?? [] })
  const qc = useQueryClient()
  // "Teach my price" (28 Nov 2026): for the people who see "Why?" and may also teach (Pricing: Create, or Admin), as a panel over this page.
  const teachAccessQ = useQuery({ queryKey: trainingKeys.access, queryFn: () => fetchAccess(supabase), enabled: seesWhy, staleTime: 300_000, retry: false })
  const mayTeach = seesWhy && !!teachAccessQ.data?.create
  const [teachFor, setTeachFor] = useState<{ key: string; note: string; caseId?: string } | null>(null)
  // THE FIRST READS DO NOT WAIT FOR ACCESS (23 Nov 2026): the database answers each one as the signed-in person and refuses what they may not
  // see, so they start with the page (or at the click that opened it, openQuotation.ts) instead of after the profile and access reads. The
  // screen below still waits for `accessLoaded` before it draws, so nothing that depends on access flickers in.
  const quoteQ = useQuery({ queryKey: quotationKeys.one(id), queryFn: () => fetchQuotation(supabase, id), staleTime: OPEN_FRESH_MS, retry: false })
  // The logo mark on pictures (owner, 18 Nov 2026): on unless somebody who may edit this quotation turned it off.
  const markQ = useQuery({ queryKey: pictureMarkKey(id), queryFn: () => fetchPictureMark(supabase, id), staleTime: OPEN_FRESH_MS, retry: false })
  const markOn = markQ.data !== false
  // The same function until the mark or the quotation changes: the product rows are memoized and take it as a prop.
  const picSrc = useCallback((p: string) => pictureSrc(supabase, p, { markOn, quotationId: id }), [supabase, markOn, id])
  // The same read (and key) as the Versions card, so it costs no extra call: the newest sent version dates the quotation.
  const versionsQ = useQuery({ queryKey: ['quotations', 'versions', id, quoteQ.data?.updated_at], queryFn: () => fetchVersions(supabase, id), enabled: accessLoaded && !!quoteQ.data, retry: false })

  const [base, setBase] = useState<Quotation | null>(null)
  const [h, setH] = useState<Header | null>(null)
  const [areas, setAreas] = useState<QuoteArea[]>([])
  const [lines, setLines] = useState<QuoteLine[]>([])
  // The product being asked about before it is deleted, and the deletes that Undo and Redo go through (removedLines.ts).
  const [removing, setRemoving] = useState<string | null>(null)
  const [steps, setSteps] = useState<RemovedSteps>(NO_STEPS)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<Msg>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [studioFor, setStudioFor] = useState<string | null>(null)
  const [viewing, setViewing] = useState<string | null>(null)
  const [advOpen, setAdvOpen] = useState(false)
  // Products, or the Fabric and packing sheet (21 Nov 2026); both edit the same lines.
  const [tab, setTab] = useState<'products' | 'costing'>('products')
  const [deleting, setDeleting] = useState(false)
  const [duplicating, setDuplicating] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [reassigning, setReassigning] = useState(false)
  const { canCreate: canAddLead } = useSalesAccess()
  // Client choices (step 3, 25 Nov 2026): which products have theirs open (the bar opens or closes them all), and the choice being copied.
  const [chOpen, setChOpen] = useState<ReadonlySet<string>>(() => new Set())
  const [copying, setCopying] = useState<{ from: string; key: ChoiceKey } | null>(null)
  const isDesk = access.admin || (access.edit && access.view_all)
  // Delete (20270817000000): whether this person may now delete it is the database's answer (an unsent draft they made, or anything for an
  // administrator), asked again whenever the quotation is read again (a request to a senior, a share or a price request changes it).
  // Until 20270817000000 is applied the read fails and the button stays away.
  const delQ = useQuery({ queryKey: [...deleteCheckKey(id), quoteQ.dataUpdatedAt], queryFn: () => fetchDeleteCheck(supabase, id), enabled: accessLoaded && !notSetUp && !!quoteQ.data, retry: false })
  // The GST rate new products start with while no product sets it (the quotation has one rate; each product still stores it).
  // Price hints for the names on screen, asked for once typing pauses.
  const [hintNames, setHintNames] = useState('')
  // WHO SEES THE SUGGESTED PRICES (owner, 18 Nov 2026; Control Center › Sales › Quotation price approval): off for this person,
  // the whole price hint is left out: no suggestion, no model, no taught-price picker, and no history either (last ordered / quoted;
  // owner, 24 Nov 2026: the history is matched by product name only, so it misled the sales candidates being trained). A
  // database without 20270731000000 answers with an error, which keeps them on, as before. Off until the answer is in.
  const suggQ = useQuery({ queryKey: suggestionsKey, queryFn: () => fetchSuggestionSettings(supabase), enabled: !notSetUp, staleTime: 300_000, retry: false })
  const suggestOn = suggQ.isError ? true : !!suggQ.data?.for_me
  const hintsQ = useQuery({ queryKey: ['quotations', 'hints', id, hintNames], queryFn: () => fetchHints(supabase, hintNames.split('\n'), id), enabled: accessLoaded && !notSetUp && suggestOn && hintNames !== '', staleTime: 300_000, retry: false })
  const hintFor = useMemo(() => new Map<string, PriceHint>((hintsQ.data ?? []).map(h => [h.name, h])), [hintsQ.data])
  // Pricing model v2: one pool for every product type on screen, then each line priced for its own parameters.
  const typeWords = useMemo(() => poolWords(hintNames.split('\n').map(productType).filter((t): t is string => !!t)).join(' '), [hintNames])
  const poolQ = useQuery({ queryKey: ['quotations', 'pool', id, typeWords], queryFn: () => fetchPool(supabase, typeWords.split(' '), id), enabled: accessLoaded && !notSetUp && suggestOn && typeWords !== '', staleTime: 300_000, retry: false })
  // Engine v3 (Price Brain v2, phase 3C): the facts of each line's photo, once Pricing has read it. Until 20270826000000 is applied
  // the read fails and every line is priced as before.
  const photoKeysOn = useMemo(() => [...new Set(lines.flatMap(l => (l.image_path ? [`quotation-images/${l.image_path}`] : [])))].sort().slice(0, 200).join('\n'), [lines])
  const factsQ = useQuery({ queryKey: ['pricing', 'facts-for', photoKeysOn], queryFn: () => fetchFactsFor(supabase, photoKeysOn.split('\n')), enabled: accessLoaded && !notSetUp && suggestOn && photoKeysOn !== '', staleTime: 300_000, retry: false })
  // Pricing > Training: the submitted cases a line can be told it is. Until 20270726000000 is applied the read fails and nothing shows.
  const libraryQ = useQuery({ queryKey: trainingKeys.library, queryFn: () => fetchLibrary(supabase), enabled: accessLoaded && !notSetUp && suggestOn, staleTime: 300_000, retry: false })
  // The reason for a price that differs from the taught one also goes to the Price learning inbox. If that send fails the reason is
  // still on the line (in its note), where Pricing > Price logic reads it.
  // Price Brain v2, phase 2: each line that picked a taught case asks the server for that case worked out for the line (its
  // size, its wood, today's rates). Asked 0.8 s after the last change, so typing a size does not send a request per key.
  const reworkAsk = useMemo(() => JSON.stringify(libraryQ.data ? lines.flatMap((l): ReworkAsk[] => {
    const no = pickFor(libraryQ.data!, l.internal_note)?.caseNo ?? null
    return no === null ? [] : [{ key: l.key, caseNo: no, size: l.size_text || null, wood: lineWood(l, libraryQ.data!.woods) }]
  }) : []), [lines, libraryQ.data])
  const [settledAsk, setSettledAsk] = useState(reworkAsk)
  useEffect(() => { const t = setTimeout(() => setSettledAsk(reworkAsk), 800); return () => clearTimeout(t) }, [reworkAsk])
  const reworkQ = useQuery({ queryKey: ['pricing', 'rework', settledAsk], queryFn: () => fetchRework(supabase, JSON.parse(settledAsk) as ReworkAsk[]), enabled: settledAsk !== '[]', staleTime: 60_000, retry: false })
  const taught = useMemo(() => libraryQ.data && {
    library: libraryQ.data, photo: (p: string) => photoUrl(supabase, p), reworked: reworkQ.data,
    differs: (r: DiffersReport, line: FeedbackDoc['line']) => {
      void sendFeedback(supabase, { source: 'quotation', kind: 'differs_taught', comment: r.note || null, expected_price: r.quoted, line, client_type: null, quotation_id: id,
        suggestion: { taught: { case_id: r.caseId, case_no: r.caseNo, case_name: r.caseName, price: r.taught, quoted: r.quoted, reason: r.reason } } }).catch(() => {})
    },
  }, [libraryQ.data, reworkQ.data, supabase, id])
  // Files (20271054000000). Until that is applied the read fails, and no file control shows: a save would silently drop them.
  const docsQ = useQuery({ queryKey: ['quotations', 'documents', id], queryFn: () => fetchDocuments(supabase, id), enabled: accessLoaded && !notSetUp, retry: false })
  const openFile = useCallback((f: QuoteFile) => { void openQuoteFile(supabase, f).catch(e => setMsg({ tone: 'bad', text: e.message })) }, [supabase])
  // Product files on their way. Save waits for them: it gives every product a new key, and a file landing after it would have no product.
  const [filesComing, setFilesComing] = useState(0)
  const [importing, setImporting] = useState(false)
  const router = useRouter()
  const dirtyRef = useRef(false)
  useEffect(() => { dirtyRef.current = dirty }, [dirty])

  // The names that ask for price hints and the price pool: when typing pauses (600 ms), EXCEPT the first fill from the saved quotation, which
  // goes at once (23 Nov 2026): nobody is typing, so the wait only delayed the suggested prices by 0.6 s after the page had drawn.
  const hintsAsked = useRef(false)
  useEffect(() => {
    const names = [...new Set(lines.map(l => l.name.trim()).filter(n => n.length >= 3))].sort().slice(0, 80).join('\n')
    const t = setTimeout(() => { setHintNames(names); if (names) hintsAsked.current = true }, hintsAsked.current || dirtyRef.current ? 600 : 0)
    return () => clearTimeout(t)
  }, [lines])

  // Unsaved work is kept in this browser as it is typed (localDraft.ts; owner, 6 Dec 2026: the browser's Back button lost the prices of a
  // quotation that was 60% priced). `kept` is what the browser's copy holds: the header, areas and lines are new objects after every change.
  const dKey = profile ? draftKey(profile.id, id) : null
  const kept = useRef<{ h: Header | null; areas: QuoteArea[]; lines: QuoteLine[] } | null>(null)
  const server = useRef<Quotation | null>(null)

  // Take the server's copy when it arrives, unless there are unsaved edits on screen. Then the kept copy: back on screen at once when it was
  // typed over this same saved copy; offered, not forced, when the quotation was saved again after it (saving it would replace that save).
  useEffect(() => {
    const q = quoteQ.data
    if (q) server.current = q
    if (!q || dirtyRef.current) return
    setBase(q); setH(q.header); setAreas(q.areas); setLines(q.lines)
    const d = dKey && q.may_edit && !LOCKED.includes(q.status) ? readDraft(dKey) : null
    const what = draftAction(d, q.updated_at)
    if (!d || !what) return
    const discard = () => {
      const now = server.current ?? q
      if (dKey) clearDraft(dKey)
      setDirty(false); dirtyRef.current = false
      setBase(now); setH(now.header); setAreas(now.areas); setLines(now.lines); setSteps(NO_STEPS); setMsg(null)
    }
    // An 'ok' message leaves at the next change, and "Discard it" with it: it is offered only before anything more is typed.
    const bringBack = () => {
      setH(d.header); setAreas(d.areas); setLines(d.lines); setSteps(NO_STEPS); setDirty(true); dirtyRef.current = true
      kept.current = { h: d.header, areas: d.areas, lines: d.lines }
      setMsg({ tone: 'ok', text: `Your unsaved work from ${draftWhen(d.at)} is back on screen. Press Save to keep it.`, undo: discard, undoLabel: 'Discard it' })
    }
    if (what === 'restore') bringBack()
    else setMsg({ tone: 'warn', text: `Unsaved work from ${draftWhen(d.at)} is kept on this computer, but this quotation was saved again after that. If you bring it back and save, it replaces what was saved since.`, undo: bringBack, undoLabel: 'Bring it back' })
  }, [quoteQ.data, dKey])

  // Written when typing pauses, and once more when the page goes (Back, a link, a closed tab), so a wrong press loses nothing. Only the
  // person's own changes are written: a copy that was just brought back keeps the time it was typed.
  const latest = useRef({ h, areas, lines, base })
  useEffect(() => { latest.current = { h, areas, lines, base } })
  const keepDraft = useCallback(() => {
    const now = latest.current, k = kept.current
    if (!dKey || !dirtyRef.current || !now.h || !now.base || (k && k.h === now.h && k.areas === now.areas && k.lines === now.lines)) return
    if (writeDraft(dKey, { at: new Date().toISOString(), base_updated_at: now.base.updated_at, header: now.h, areas: now.areas, lines: now.lines })) kept.current = now
  }, [dKey])
  useEffect(() => {
    if (!dirty) return
    const t = setTimeout(keepDraft, 400)
    return () => clearTimeout(t)
  }, [dirty, h, areas, lines, base?.updated_at, keepDraft])
  useEffect(() => {
    window.addEventListener('pagehide', keepDraft)
    // Leaving inside the app takes the page down without a pagehide.
    return () => { window.removeEventListener('pagehide', keepDraft); keepDraft() }
  }, [keepDraft])
  // The touchpad's sideways swipe is the browser's Back (owner, 6 Dec 2026). While there is unsaved work it is switched off on this page:
  // Chrome and Edge take the rule from the page's root, <html> or <body> depending on the version. The kept copy stays the safety net.
  useEffect(() => {
    if (!dirty) return
    const els = [document.documentElement, document.body]
    const was = els.map(el => el.style.overscrollBehaviorX)
    for (const el of els) el.style.overscrollBehaviorX = 'none'
    return () => els.forEach((el, i) => { el.style.overscrollBehaviorX = was[i] })
  }, [dirty])

  const editable = !!base?.may_edit && !!base && !LOCKED.includes(base.status)
  // Fabric and packing priced per piece on the costing page (20270819000000): once any price is typed there, their sums ARE the two amounts of
  // the totals (and what a save writes into fabric_amount and packing_amount); until then the typed boxes count, as before.
  const costSums = useMemo(() => costingSums(areas, lines), [areas, lines])
  const money = useMemo(() => (h ? (costSums.any ? { ...h, fabric_amount: costSums.fabric, packing_amount: costSums.packing } : h) : null), [h, costSums])
  const totals = useMemo(() => (money ? computeTotals(money, areas, lines) : null), [money, areas, lines])
  // One fit per product type for as long as the pool is the same: typing in a line re-prices every line, and refitting the
  // model for each of them on every keystroke made typing in Material and Remarks take ~140 ms (20 Nov 2026).
  const fits = useMemo(() => (poolQ.data ? new Map<string, Fit | null>() : null), [poolQ.data])
  // Which engine prices each product type: v3 only where it beat v2 on the blind test of this pool (exam.ts), worked out once per type per pool.
  const leaders = useMemo(() => (poolQ.data ? new Map<string, boolean>() : null), [poolQ.data])
  const modelFor = useMemo(() => {
    const m = new Map<string, ModelSuggestion | null>()
    const pool = poolQ.data
    if (!pool || !fits || !leaders || !totals) return m
    // Nothing read and nothing taught in this pool: v3 is v2, so no exam is run.
    const anyV3 = pool.some(p => p.f || p.k === 'taught')
    const useFacts = (type: string) => { if (!anyV3) return false; if (!leaders.has(type)) leaders.set(type, compareEngines(pool, type).leader === 'v3'); return leaders.get(type)! }
    for (const l of lines) {
      const facts = l.image_path ? factsQ.data?.[`quotation-images/${l.image_path}`] ?? null : null
      m.set(l.key, priceLine(pool, { name: l.name, size: l.size_text, material: l.material, finish: l.finish, spec: l.spec, qty: totals.lineQty[l.key], clientType: h?.client_type }, undefined, fits, { facts, useFacts }))
    }
    return m
  }, [poolQ.data, fits, leaders, factsQ.data, lines, totals, h?.client_type])
  const touch = () => { setDirty(true); setMsg(m => (m?.tone === 'ok' ? null : m)) }
  const updH = <K extends keyof Header>(k: K, v: Header[K]) => { setH(p => (p ? { ...p, [k]: v } : p)); touch() }
  // % ↔ ₹ keeps the same rupees off: to ₹ takes the discount as it stands, back to % takes the share it comes to.
  const discIsAmount = h?.discount_amount != null
  const discountAs = (as: 'pct' | 'amount') => {
    if (!totals || (as === 'amount') === discIsAmount) return
    setH(p => (p ? (as === 'amount' ? { ...p, discount_amount: totals.discount } : { ...p, discount_amount: null, discount_pct: discountShare(totals, 2) }) : p))
    touch()
  }
  const updArea = (key: string, patch: Partial<QuoteArea>) => { setAreas(p => p.map(a => (a.key === key ? { ...a, ...patch } : a))); touch() }
  const updLine = (key: string, patch: Partial<QuoteLine>) => { setLines(p => p.map(l => (l.key === key ? { ...l, ...patch } : l))); touch() }
  // The case was taught from a line (28 Nov 2026): the line picks it and takes its price, the taught list, the rework and the price pool are read
  // again NOW (they are kept for five minutes otherwise), and the notes sent from this product about its price are answered with the case.
  const taughtDone = async (r: { id: string; caseNo: number; price: number }) => {
    const line = lines.find(x => x.key === teachFor?.key)
    const edited = !!teachFor?.caseId
    setTeachFor(null)
    if (!line) return
    const price = Math.round(r.price)
    // "Edit" on a Taught price (6 Dec 2026): the case changed, the line did not. A taught price never fills itself, so the box offers Use.
    if (!edited) updLine(line.key, { internal_note: withPick(line.internal_note, r.caseNo), unit_price: price })
    await Promise.all([trainingKeys.library, ['quotations', 'pool'], ['pricing', 'rework'], ['pricing', 'pool']].map(queryKey => qc.invalidateQueries({ queryKey })))
    if (edited) { setMsg({ tone: 'ok', text: `Taught price #${r.caseNo} is now ${formatINR(price)}. No price on this quotation was changed: press Use on a line to take it.` }); return }
    const closed = await closeNotesFor(supabase, id, line.name, r.caseNo)
    setMsg({ tone: 'ok', text: `Taught as #${r.caseNo}. ${line.name.trim() || 'This product'} now uses ${formatINR(price)}.${closed ? ` ${closed === 1 ? 'Your earlier note on it was' : `Your ${closed} earlier notes on it were`} closed.` : ''} Save the quotation to keep it.` })
  }

  // Everything is billed at 18% (owner, 18 Nov 2026), so there is no GST rate to pick: the total shows one GST line.
  const startRate = 18

  const save = useCallback(async () => {
    if (!base || !h || saving) return
    if (filesComing > 0) { setMsg({ tone: 'warn', text: 'A file is still uploading. Save when it is done.' }); return }
    const problem = !h.client_name.trim() ? 'Enter the client’s name.'
      : h.client_email.trim() && !EMAIL_OK.test(h.client_email.trim()) ? EMAIL_PROBLEM
      : null
    // Says which room type or product, and brings that product into view (saveCheck.ts).
    const onLine = problem ? null : saveProblem(areas, lines)
    if (onLine) {
      setMsg({ tone: 'bad', text: onLine.text })
      if (onLine.lineKey) document.getElementById(`line-${onLine.lineKey}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      return
    }
    // The email box lives in the advanced section: open it, or the message points at a box nobody can see.
    if (problem) { if (problem === EMAIL_PROBLEM) setAdvOpen(true); setMsg({ tone: 'bad', text: problem }); return }
    setSaving(true)
    try {
      const costed = costingSums(areas, lines)
      const header = costed.any ? { ...h, fabric_amount: costed.fabric, packing_amount: costed.packing } : h
      const doc = saveDoc({ ...header, lead_time_weeks: effectiveLeadTime(h, areas) }, areas, lines, base.updated_at)
      const started = performance.now()
      let sent = started
      const r = await withLimit(SAVE_LIMIT_MS, async signal => {
        await supabase.auth.getSession() // the sign-in read every request waits for, timed on its own
        sent = performance.now()
        return saveQuotation(supabase, base.id, doc, signal)
      })
      const slow = slowSaveNote(started, sent, performance.now())
      setBase(b => (b ? { ...b, updated_at: r.updated_at } : b))
      // Typed while the save was on its way: that is still unsaved (it used to be marked saved and then replaced by the server's copy),
      // and its kept copy is written again, over this save.
      const now = latest.current
      if (now.h === h && now.areas === areas && now.lines === lines) { setDirty(false); dirtyRef.current = false; if (dKey) clearDraft(dKey) } else kept.current = null
      setMsg(null) // the header's "✓ Saved" says it; a message left from before is cleared
      if (slow) setMsg({ tone: 'warn', text: slow })
      qc.invalidateQueries({ queryKey: ['quotations', 'list'] })
      quoteQ.refetch()
    } catch (e) {
      setMsg({ tone: errorKind(e) === 'stale' ? 'warn' : 'bad', text: errorText(e) })
    } finally { setSaving(false) }
  }, [base, h, areas, lines, saving, filesComing, supabase, qc, quoteQ, dKey])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (dirtyRef.current) save() } }
    const onLeave = (e: BeforeUnloadEvent) => { if (dirtyRef.current) { e.preventDefault(); e.returnValue = '' } }
    const onLink = askBeforeLeaving(() => dirtyRef.current)
    window.addEventListener('keydown', onKey)
    window.addEventListener('beforeunload', onLeave)
    document.addEventListener('click', onLink, true)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('beforeunload', onLeave); document.removeEventListener('click', onLink, true) }
  }, [save])

  const act = async (run: () => Promise<unknown>, done: string) => {
    setBusy(true)
    try { await run(); setMsg({ tone: 'ok', text: done }); await quoteQ.refetch(); qc.invalidateQueries({ queryKey: ['quotations', 'list'] }) }
    catch (e) { setMsg({ tone: 'bad', text: errorText(e) }) }
    finally { setBusy(false) }
  }
  const moveTo = (status: QuotationStatus, note?: string, reason?: string) => act(() => setStatusRpc(supabase, id, status, note, reason), `Marked ${STATUS_LABEL[status]}.`)

  // What the product rows ask of the builder. They are above the early returns because the hook below must be, and the rows are memoized
  // (typing in one product used to redraw them all): `rowActions` is one object that never changes, and each call goes to the
  // newest of these, so an action always sees the products as they are now.
  const upload = async (key: string, file: File | undefined) => {
    if (!file || !profile) return
    setMsg({ tone: 'warn', text: 'Uploading the picture…' })
    try { const path = await uploadPicture(supabase, profile.id, file); updLine(key, { image_path: path }); setMsg({ tone: 'warn', text: 'Picture added. Save to keep it.' }) }
    catch (e) { setMsg({ tone: 'bad', text: errorText(e) }) }
  }
  const addFile = async (key: string, file: File) => {
    if (!profile) throw new Error('sign in again')
    setFilesComing(n => n + 1)
    try {
      const f = await uploadQuoteFile(supabase, profile.id, file)
      if (!latest.current.lines.some(l => l.key === key)) { setMsg({ tone: 'bad', text: `${file.name} was not added: its product changed while it uploaded. Attach it again.` }); return }
      // onto the product as it is now: the person may have typed or attached more while it uploaded
      setLines(p => p.map(l => (l.key === key ? { ...l, files: [...(l.files ?? []), f] } : l))); touch()
      setMsg({ tone: 'warn', text: 'File added. Save to keep it.' })
    } finally { setFilesComing(n => n - 1) }
  }
  const step = (r: ReturnType<typeof undoRemove>, show = false) => {
    if (!r) return
    setLines(r.lines); setSteps(r.steps); touch()
    // The page may be scrolled far from the product that came back.
    if (show) setTimeout(() => document.getElementById(`line-${r.line.key}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 0)
  }
  const moveLine = (key: string, dir: -1 | 1) => {
    setLines(p => {
      const i = p.findIndex(l => l.key === key)
      let j = i + dir
      while (j >= 0 && j < p.length && p[j].area_key !== p[i].area_key) j += dir
      if (j < 0 || j >= p.length) return p
      const next = [...p]; [next[i], next[j]] = [next[j], next[i]]; return next
    })
    touch()
  }
  const duplicateLine = (key: string) => {
    setLines(p => { const i = p.findIndex(x => x.key === key); if (i < 0) return p; const n = [...p]; n.splice(i + 1, 0, { ...p[i], key: newKey() }); return n })
    touch()
  }
  const moveToArea = (key: string, target: string) => {
    let areaKey: string | null = target || null
    if (target === NEW_AREA) { areaKey = newKey(); const k = areaKey; setAreas(p => [...p, { key: k, name: `Area ${p.length + 1}`, style: '', multiplier: 1, unit_label: 'rooms' }]) }
    setLines(p => moveLineToArea(p, key, areaKey)); touch()
  }
  const openChoices = (key: string, open: boolean) => setChOpen(p => { const n = new Set(p); if (open) n.add(key); else n.delete(key); return n })
  const rowActions = useRowActions({
    change: updLine, upload, addFile, improve: setStudioFor, view: setViewing, remove: setRemoving, move: moveLine, duplicate: duplicateLine, moveToArea,
    choicesOpen: openChoices, copyChoice: (key, choice) => setCopying({ from: key, key: choice }), teach: (key, note) => setTeachFor({ key, note }), editTaught: (key, caseId) => setTeachFor({ key, note: '', caseId }),
  })
  const uploadSwatch = useCallback((f: File) => (profile ? uploadPicture(supabase, profile.id, f) : Promise.reject(new Error('Sign in again to add a picture'))), [supabase, profile])

  const layout =(title: React.ReactNode, body: React.ReactNode, subtitle?: string, actions?: React.ReactNode) => (
    <QuotationsLayout profile={profile} access={access} onSignOut={signOut} title={title} subtitle={subtitle} actions={actions} contentMaxWidth={1360}>{body}</QuotationsLayout>
  )
  // While the quotation is on its way the Quotations frame stays and the body is a skeleton (the same one src/app/quotations/[id]/loading.tsx
  // draws), instead of the full-page spinner that took the sidebar away and fades in only after 0.8 s.
  const skeleton = () => layout('Quotation', <ModulePageSkeleton variant="record" label="Loading quotation" />)
  if (loading) return skeleton()
  if (notSetUp) return layout('Quotation', <div className={`${s.notice} ${s.noticeWarn}`}><b>Quotations is being set up.</b> Its database part has not been applied yet.</div>)
  if (quoteQ.isError) return layout('Quotation', <div className={`${s.notice} ${s.noticeBad}`}>{errorText(quoteQ.error)} <Link href="/quotations">Back to quotations</Link></div>)
  if (!accessLoaded || !base || !h || !totals) return skeleton()

  const issued = istDateOf(issuedAt(versionsQ.data, base.sent_at, base.created_at))
  const link = base.share_token ? `${typeof window === 'undefined' ? '' : window.location.origin}/q/${base.share_token}` : ''
  const waText = `Hello${h.contact_name ? ' ' + h.contact_name.split(' ')[0] : ''}, here is our quotation ${base.quote_no} for ${h.project_name || h.client_name}: ${formatINR(totals.grand)} including GST, valid until ${formatDateIN(validUntil(issued, h.valid_days))}.\nView it with pictures and save the PDF here: ${link}\n– ${profile?.full_name ?? ''}, Best of Exports`
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1800) }
    catch { setMsg({ tone: 'warn', text: `Copy this link: ${link}` }) }
  }
  // The Excel of the saved quotation for the client (owner, 18 Nov 2026): styled, a picture beside each product, live formulas for editing; never the internal PI sheet.
  const downloadExcel = async () => {
    if (busy) return
    setBusy(true)
    try {
      const { downloadClientWorkbook } = await import('@/lib/quotations/clientWorkbookDownload')
      const { missing } = await downloadClientWorkbook({
        head: {
          quoteNo: base.quote_no, clientName: h.client_name, projectName: h.project_name, issuedOn: formatDateIN(issued), validUntilOn: formatDateIN(validUntil(issued, h.valid_days)),
          unit: h.dimension_unit, transportNote: h.transport_note, notes: h.notes,
          preparedBy: { name: base.owner_display_name ?? base.owner_name ?? '', title: base.owner_title ?? '', phone: base.owner_phone ?? '', email: base.owner_email ?? '' },
        },
        money: money ?? h, areas, lines, srcOf: picSrc,
        payment: await fetchPaymentDetails(supabase).catch(() => null), // the bank account and QR; the Excel is still made without them
      })
      if (missing > 0) setMsg({ tone: 'warn', text: `The Excel was downloaded, but ${missing} picture${missing === 1 ? '' : 's'} could not be loaded and ${missing === 1 ? 'is' : 'are'} left out.` })
    } catch (e) { setMsg({ tone: 'bad', text: errorText(e) }) }
    finally { setBusy(false) }
  }
  const removeArea =(key: string) => {
    setAreas(p => p.filter(a => a.key !== key))
    setLines(p => p.map(l => (l.area_key === key ? { ...l, area_key: null } : l)))
    touch()
  }
  const groups: { area: QuoteArea | null; lines: QuoteLine[] }[] = [
    ...areas.map(a => ({ area: a, lines: lines.filter(l => l.area_key === a.key) })),
    { area: null, lines: lines.filter(l => !l.area_key || !areas.some(a => a.key === l.area_key)) },
  ]
  // The pictures in the order they are on the page: the pop-up's ← and → follow it.
  const unit = h.dimension_unit
  const viewerItems = viewerItemsOf(groups.flatMap(g => g.lines), unit)
  const viewerAt = viewing ? viewerItems.findIndex(x => x.key === viewing) : -1
  // The running number of each product on the page (its badge), area after area as the page shows them.
  const pageLines = groups.flatMap(g => g.lines)
  const lineNo = new Map(pageLines.map((l, i) => [l.key, i + 1] as const))
  // The Client choices bar (owner, 25 Nov 2026, "when there are around 50 products"): how many products have choices, how many wait.
  const withChoices = pageLines.filter(l => choiceCounts(l.choices).total > 0)
  const waitingChoices = pageLines.filter(l => choiceCounts(l.choices).open > 0)
  const copyChoice =(to: ReadonlySet<string>) => {
    if (!copying) return
    const before = lines
    const src = lines.find(l => l.key === copying.from)?.choices?.[copying.key]
    const r = copyChoiceTo(lines, copying.from, copying.key, to)
    setCopying(null)
    if (!r.copied && !r.full) return
    setLines(r.lines); touch()
    const name = src ? choiceLabel(copying.key, src) : 'The choice'
    // 'ok' on purpose: the next edit clears it, so its Undo can never roll back later work
    setMsg({
      tone: 'ok',
      text: `${name} copied to ${r.copied} product${r.copied === 1 ? '' : 's'}.${r.full ? ` ${r.full} already had ${MAX_CHOICES} choices and were left as they were.` : ''}`,
      undo: () => { setLines(before); setMsg(null) },
    })
  }
  const addLine = (areaKey: string | null) => { setLines(p => [...p, blankLine(areaKey, startRate)]); touch() }
  // An area starts with one empty product, as a room type did.
  const addArea = () => { const k = newKey(); setAreas(p => [...p, { key: k, name: `Area ${p.length + 1}`, style: '', multiplier: 1, unit_label: 'rooms' }]); setLines(p => [...p, blankLine(k, startRate)]); touch() }
  // A city the list knows fills in the state, and with it the tax; any other city leaves the state as it is.
  const setCity = (v: string) => {
    const st = stateOfCity(v)
    setH(p => (p ? { ...p, delivery_city: v, ...(st ? { supply_state: st, gst_mode: gstModeForState(st) } : {}) } : p)); touch()
  }
  const setState = (v: string) => {
    setH(p => (p ? { ...p, supply_state: v, gst_mode: SUPPLY_STATES.some(x => x.toLowerCase() === v.trim().toLowerCase()) ? gstModeForState(v) : p.gst_mode } : p)); touch()
  }
  const docs = docsQ.data ?? []
  const fileCount = docs.length + lines.reduce((n, l) => n + (l.files?.length ?? 0), 0)
  const reloadDocs = () => qc.invalidateQueries({ queryKey: ['quotations', 'documents', id] })
  const putDocument = async (f: QuoteFile) => { await addDocument(supabase, id, f); await reloadDocs() }
  const removingLine = removing ? lines.find(l => l.key === removing) : undefined
  const actions = (
    <>
      {editable && <UndoRedo undo={steps.undo.at(-1)?.line ?? null} redo={nextRedo(lines, steps)} count={steps.undo.length} disabled={saving}
        onUndo={() => step(undoRemove(lines, areas, steps), true)} onRedo={() => step(redoRemove(lines, areas, steps))} />}
      {fileCount > 0 && <a href="#q-docs" className={`${s.chip} ${s.fileCount}`}><Paperclip size={13} aria-hidden /> {fileCount} {fileCount === 1 ? 'file' : 'files'}</a>}
      {dirty ? <span className={`${s.dirty} ${s.saveState}`}>Unsaved changes</span> : <span className={`${s.small} ${s.muted} ${s.saveState} ${s.hideOnPhone}`}><Check size={13} aria-hidden /> Saved</span>}
      {editable && <button className={`${s.btn} ${s.btnPrimary}`} onClick={save} disabled={!dirty || saving}><Save size={15} aria-hidden /> {saving ? 'Saving…' : 'Save'}</button>}
    </>
  )

  const body = (
    <div className={`${s.wrap} ${s.builder}`}>
      {msg && (
        <div className={`${s.notice} ${msg.tone === 'ok' ? s.noticeOk : msg.tone === 'bad' ? s.noticeBad : s.noticeWarn}`} role={msg.tone === 'bad' ? 'alert' : 'status'}>
          <div className={s.row}><span>{msg.text}</span>{msg.undo && <button className={`${s.btn} ${s.btnSm}`} onClick={msg.undo}>{msg.undoLabel ?? 'Undo'}</button>}<span className={s.spacer} /><button className={s.iconBtn} onClick={() => setMsg(null)} aria-label="Dismiss"><X size={14} /></button></div>
        </div>
      )}
      {/* until the owner has filled in the details their quotations print (20270801000000) */}
      {base.may_edit && profile?.id === base.owner_id && <MyDetailsReminder supabase={supabase} />}
      {!base.may_edit && <div className={s.notice}>You can read this quotation. Only its owner, or someone with Edit and See all, can change it.</div>}
      {base.may_edit && LOCKED.includes(base.status) && (
        <div className={`${s.notice} ${s.noticeWarn}`}><div className={s.row}>
          <span>This quotation is {STATUS_LABEL[base.status].toLowerCase()} and cannot be changed.{base.status === 'confirmed' && !access.admin ? ' Only an administrator can reopen it.' : ''}</span>
          {(base.status !== 'confirmed' || access.admin) && <button type="button" className={`${s.btn} ${s.btnSm}`} disabled={busy} onClick={() => moveTo('negotiating')}>Reopen</button>}
        </div></div>
      )}

      {teachFor && (() => {
        const l = lines.find(x => x.key === teachFor.key)
        const kase = teachFor.caseId ? libraryQ.data?.cases.find(c => c.id === teachFor.caseId) : null
        return l ? <TeachPanel lineName={kase ? `#${kase.case_no} ${kase.name}` : l.name.trim() || 'This product'} caseId={teachFor.caseId} onClose={() => setTeachFor(null)} onTaught={taughtDone}
          prefill={teachFor.caseId ? null : { name: l.name.trim() || 'A product', size: l.size_text || null, material: l.material || null, qty: totals?.lineQty[l.key] ?? l.qty, price: l.unit_price, note: teachFor.note.trim() || null,
            photoUrl: l.image_path ? picSrc(l.image_path) : null, feedbackId: null, quoteNo: base?.quote_no ?? null }} /> : null
      })()}
      {deleting && <DeleteQuotationDialog onClose={() => setDeleting(false)}
        target={{ id, quote_no: base.quote_no, client_name: h.client_name, project_name: h.project_name || null, status: base.status }}
        onDeleted={() => { dirtyRef.current = false; router.push('/quotations') }} />}
      {duplicating && profile && <DuplicateQuotationDialog supabase={supabase} id={id} userId={profile.id} canAssign={isDesk} canAddLead={canAddLead}
        onClose={() => setDuplicating(false)} onMade={newId => { setDuplicating(false); router.push(`/quotations/${newId}`) }} />}
      {reassigning && profile && <ChangeSalesPersonDialog supabase={supabase} id={id} quoteNo={base.quote_no} ownerId={base.owner_id} ownerName={base.owner_name} userId={profile.id}
        onClose={() => setReassigning(false)} onChanged={() => { setReassigning(false); setMsg({ tone: 'ok', text: 'The sales person is changed.' }) }} />}
      {/* the stamp goes with the rename and the new one comes back, so unsaved changes on screen still save after it */}
      {renaming && <RenameQuotationDialog supabase={supabase} id={id} quoteNo={base.quote_no} name={base.quote_name ?? null} expectedUpdatedAt={base.updated_at}
        onClose={() => setRenaming(false)}
        onRenamed={r => { setRenaming(false); setBase(b => (b ? { ...b, quote_name: r.quote_name, updated_at: r.updated_at } : b)); quoteQ.refetch() }} />}

      {/* no product yet (owner, 6 Dec 2026): the quickest start is on top, so nobody types what the client already sent */}
      {editable && profile && !lines.some(l => l.name.trim()) && (
        <div className={s.notice}><div className={s.row}>
          <span><b>Has the client sent a message, photos or a file?</b> Let BOE read it: the products, sizes and quantities fill in by themselves.</span><span className={s.spacer} />
          <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => setImporting(true)}><FileUp size={15} aria-hidden /> Read the client&apos;s message or file</button>
        </div></div>
      )}
      {/* the top panel (owner, 25 Nov 2026, version 2): the request when there is one, then ONE card of slim rows (Status from the lead, Lead, Senior, Share) */}
      <div className={s.topStack}>
        {profile && <RequestCard id={REQUEST_CARD_ID} supabase={supabase} base={base} userId={profile.id} dirty={dirty} onDone={text => { setMsg({ tone: 'ok', text }); quoteQ.refetch(); router.push('/quotations/requests') }} />}
        <TopPanel supabase={supabase} id={id} base={base} me={profile?.id} dirty={dirty} busy={busy}
          lineCount={lines.length} phone={h.contact_phone} waText={waText} copied={copied}
          markOn={markQ.data} onMark={on => act(async () => { await setPictureMark(supabase, id, on); qc.setQueryData(pictureMarkKey(id), on) }, on ? 'The Best of Exports logo is on the pictures.' : 'The pictures are clean, without the logo.')}
          onCopy={copy} onExcel={downloadExcel} onShare={on => act(async () => { await shareQuotation(supabase, id, on) }, on ? 'The client link is on.' : 'The client link is off.')}
          canDelete={delQ.data?.may === true} onDelete={() => setDeleting(true)}
          onDuplicate={access.create || access.admin ? () => setDuplicating(true) : undefined}
          onRename={() => setRenaming(true)}
          onSalesPerson={isDesk ? () => setReassigning(true) : undefined}
          onChanged={() => { quoteQ.refetch() }}
          documents={docsQ.data && <DocumentsRow docs={docs} editable={editable && !!profile} onOpen={openFile}
            onAdd={async file => putDocument(await uploadQuoteFile(supabase, profile!.id, file))} onRestore={putDocument}
            onRemove={async d => { try { await removeDocument(supabase, d.id) } catch (e) { setMsg({ tone: 'bad', text: errorText(e) }); throw e } await reloadDocs() }} />} />
      </div>

      {/* Products and the Fabric and packing sheet: ONE card whose head is the two tabs (owner, 25 Nov 2026: the separate tab strip and the
          card's own "Products" heading read as two headings). Areas (were "room types") are optional and each gets a light tint of its own. */}
      <section className={`${s.card} ${s.tabCard}`} aria-label="Products and costing">
        <div className={s.tabHead}>
          <div className={s.tabs2} role="tablist" aria-label="Products and costing">
            <button type="button" role="tab" id="q-tab-products" aria-controls="q-tabpanel" aria-selected={tab === 'products'} className={s.tab2} onClick={() => setTab('products')}>
              Products <span className={`${s.chip} ${s.tabChip}`}>{lines.length} lines · {totals.pieces.toLocaleString('en-IN')} pieces</span>
            </button>
            <button type="button" role="tab" id="q-tab-costing" aria-controls="q-tabpanel" aria-selected={tab === 'costing'} className={s.tab2} onClick={() => setTab('costing')}>
              Fabric and packing{costSums.waiting.length > 0 && <span className={`${s.chip} ${s.chWait}`}>{costSums.waiting.length} to price</span>}
            </button>
          </div>
          {tab === 'products' ? (
            <div className={s.tabTools}>
              <span className={s.segLab} id="q-unit-label">Dimensions in</span>
              <span className={s.seg} role="group" aria-labelledby="q-unit-label">
                {DIMENSION_UNITS.map(u => (
                  <button key={u.value} type="button" aria-pressed={unit === u.value} disabled={!editable} onClick={() => unit !== u.value && updH('dimension_unit', u.value)}>{u.label}</button>
                ))}
              </span>
              {editable && <button className={`${s.btn} ${s.btnSm}`} onClick={addArea}><LayoutGrid size={14} aria-hidden /> Add area</button>}
              {editable && profile && <button className={`${s.btn} ${s.btnSm}`} onClick={() => setImporting(true)}><FileUp size={14} aria-hidden /> Import client message or file</button>}
            </div>
          ) : <div className={s.tabTools}><span className={`${s.small} ${s.muted}`}>Added to the totals below</span></div>}
        </div>
        <div id="q-tabpanel" role="tabpanel" aria-labelledby={tab === 'products' ? 'q-tab-products' : 'q-tab-costing'}>
          {tab === 'costing' ? (
            <CostingPage groups={groups} areas={areas} lines={lines} editable={editable} qtyOf={k => totals.lineQty[k] ?? 0} url={picSrc}
              onChange={(key, patch) => updLine(key, patch)} />
          ) : (
            <>
              {withChoices.length > 0 && (
                <div className={s.chBar} role="group" aria-label="Client choices of all products">
                  <Palette size={15} aria-hidden /><b>Client choices</b>
                  <span className={s.muted}>{withChoices.length} of {pageLines.length} products</span>
                  {waitingChoices.length > 0 ? <span className={`${s.chip} ${s.chWait}`}>{waitingChoices.length} to confirm</span> : <span className={`${s.chip} ${s.chDone}`}>all confirmed</span>}
                  <span className={s.spacer} />
                  {waitingChoices.length > 0 && <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={() => setChOpen(new Set(waitingChoices.map(l => l.key)))}>Open only “to confirm”</button>}
                  <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={() => setChOpen(new Set(pageLines.map(l => l.key)))}>Open all</button>
                  {chOpen.size > 0 && <button type="button" className={`${s.btn} ${s.btnSm} ${s.btnQuiet}`} onClick={() => setChOpen(new Set())}>Close all</button>}
                </div>
              )}
              {groups.map((g, gi) => (g.area || g.lines.length > 0) && (
                <div key={g.area?.key ?? `none${gi}`} className={g.area ? s.agroup : undefined} style={g.area ? tintStyle(areas.findIndex(a => a.key === g.area!.key)) : undefined}>
                  {g.area ? (
                    <div className={s.areaBand}>
                      <span className={s.areaDot} aria-hidden />
                      <input aria-label="Area name" list="q-area-names" className={`${s.input} ${s.areaName}`} placeholder="Area, e.g. Outdoor" value={g.area.name} onChange={e => updArea(g.area!.key, { name: e.target.value })} disabled={!editable} />
                      <input aria-label="Style" className={`${s.input} ${s.areaStyle}`} placeholder="Style (optional)" value={g.area.style} onChange={e => updArea(g.area!.key, { style: e.target.value })} disabled={!editable} />
                      <span className={s.small} aria-hidden>×</span>
                      <span className={s.areaCount}>
                        <input aria-label={`Number of ${g.area.unit_label}`} className={s.areaMult} type="number" min={1} value={g.area.multiplier || ''} onChange={e => updArea(g.area!.key, { multiplier: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} disabled={!editable} />
                        <input aria-label="Of what (rooms, areas, floors)" className={s.areaUnit} value={g.area.unit_label} onChange={e => updArea(g.area!.key, { unit_label: e.target.value })} onBlur={e => { if (!e.target.value.trim()) updArea(g.area!.key, { unit_label: 'rooms' }) }} disabled={!editable} />
                      </span>
                      <span className={s.atot}><span>Area total</span><b className={s.num}>{formatINR(totals.areaTotal[g.area.key] ?? 0)}</b></span>
                      {editable && <button className={s.iconBtn} onClick={() => removeArea(g.area!.key)} aria-label={`Remove area ${g.area.name}`} title="Remove the area (its products stay, outside any area)"><Trash2 size={15} /></button>}
                    </div>
                  ) : areas.length > 0 ? (
                    <div className={s.areaBand}>
                      <b className={s.areaNone}>Not in an area</b>
                      <span className={s.atot}><span>Total</span><b className={s.num}>{formatINR(totals.areaTotal[''] ?? 0)}</b></span>
                      {editable && <button className={`${s.btn} ${s.btnSm}`} onClick={() => addLine(null)}><Plus size={14} aria-hidden /> Add product</button>}
                    </div>
                  ) : null}
                  {g.lines.map((l, li) => (
                    <ProductRow key={l.key} l={l} n={lineNo.get(l.key) ?? li + 1} area={g.area} areas={areas} unit={unit} editable={editable} qty={totals.lineQty[l.key] ?? 0} total={totals.lineTotal[l.key] ?? 0}
                      first={li === 0} last={li === g.lines.length - 1} url={picSrc} actions={rowActions} onUploadSwatch={uploadSwatch}
                      choicesOpen={chOpen.has(l.key)} onOpenFile={docsQ.data ? openFile : undefined} canCopyChoice={editable && lines.length > 1} canTeach={mayTeach && editable}
                      hint={suggestOn ? hintFor.get(l.name.trim()) : undefined} model={suggestOn ? modelFor.get(l.key) : null} taught={suggestOn ? taught : undefined}
                      feedbackCtx={seesWhy ? { clientType: h?.client_type ?? null, quotationId: id, isDesk,
                        facts: l.image_path ? factsQ.data?.[`quotation-images/${l.image_path}`] ?? null : null } : undefined} />

                  ))}
                  {g.area && editable && (
                    <div className={s.listFoot}><button type="button" className={s.addLine} onClick={() => addLine(g.area!.key)}><Plus size={15} aria-hidden /> Add product to {g.area.name.trim() || 'this area'}</button></div>
                  )}
                </div>
              ))}
              <div className={s.listFoot}>
                {editable && (areas.length
                  ? <button type="button" className={s.addLine} onClick={addArea}><Plus size={15} aria-hidden /> Add another area</button>
                  : <button type="button" className={s.addLine} onClick={() => addLine(null)}><Plus size={15} aria-hidden /> Add product</button>)}
                <span className={s.listTotal}><span>Products total</span><b className={s.num}>{formatINR(totals.subtotal)}</b></span>
              </div>
              <datalist id="q-area-names">{AREA_SUGGESTIONS.map(n => <option key={n} value={n} />)}</datalist>
              {copying && <CopyChoiceDialog lines={pageLines} from={copying.from} choiceKey={copying.key} url={picSrc} onCopy={copyChoice} onClose={() => setCopying(null)} />}
            </>
          )}
        </div>
      </section>

      <section className={s.card} aria-labelledby="q-extra">
        <div className={s.cardHead}><h2 id="q-extra">Adjustments and totals</h2></div>
        <div className={s.cardBody}>
          <div className={s.totGrid}>
            <div style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
              <div className={s.grid4}>
                {/* the discount as a % or a ₹ amount (owner, 15 Dec 2026); a div, not a label: a label would pass its clicks to the first button */}
                <div className={s.field}>
                  <span id="q-disc-label">Discount</span>
                  <div className={s.discRow}>
                    <div className={s.discSeg} role="group" aria-label="Discount as">
                      <button type="button" aria-pressed={!discIsAmount} onClick={() => discountAs('pct')} disabled={!editable}>%</button>
                      <button type="button" aria-pressed={discIsAmount} onClick={() => discountAs('amount')} disabled={!editable}>₹</button>
                    </div>
                    {discIsAmount
                      ? <input id="q-disc" aria-labelledby="q-disc-label" className={`${s.input} ${s.money}`} type="number" min={0} step={1} value={h.discount_amount ?? 0} onChange={e => updH('discount_amount', Math.max(0, Math.round(Number(e.target.value) || 0)))} disabled={!editable} />
                      : <input id="q-disc" aria-labelledby="q-disc-label" className={`${s.input} ${s.money}`} type="number" min={0} max={100} step={0.5} value={h.discount_pct} onChange={e => updH('discount_pct', Math.max(0, Math.min(100, Number(e.target.value) || 0)))} disabled={!editable} />}
                  </div>
                  {totals.discount > 0 && <span className={`${s.small} ${s.muted}`}>{discIsAmount ? `= ${discountShare(totals)}% of the products` : `= ${formatINR(totals.discount)} off`}</span>}
                </div>
                <label className={s.field}><span>Fabric (₹)</span><input id="q-fabric" className={`${s.input} ${s.money}`} type="number" min={0} value={costSums.any ? costSums.fabric : (h.fabric_amount || '')} placeholder="0" onChange={e => updH('fabric_amount', Math.max(0, Math.round(Number(e.target.value) || 0)))} disabled={!editable || costSums.any} />{costSums.any && <span className={`${s.small} ${s.muted}`}>From the costing page</span>}</label>
                <label className={s.field}><span>Packing (₹)</span><input id="q-packing" className={`${s.input} ${s.money}`} type="number" min={0} value={costSums.any ? costSums.packing : (h.packing_amount || '')} placeholder="0" onChange={e => updH('packing_amount', Math.max(0, Math.round(Number(e.target.value) || 0)))} disabled={!editable || costSums.any} />{costSums.any && <span className={`${s.small} ${s.muted}`}>From the costing page</span>}</label>
                <label className={s.field}><span>Transport</span><input id="q-transport" className={s.input} value={h.transport_note} placeholder="As per actual" onChange={e => updH('transport_note', e.target.value)} disabled={!editable} /></label>
              </div>
              <div className={`${s.small} ${s.muted}`}>Valid until {formatDateIN(validUntil(issued, h.valid_days))}{base.sent_at ? '' : ' (counted from the day it is sent)'}</div>
            </div>
            <div className={s.sumBox}>
              <table className={s.sum}><tbody>
                <tr><td>Products</td><td>{formatINR(totals.subtotal)}</td></tr>
                {totals.discount > 0 && <tr><td>{discIsAmount ? `Discount (${discountShare(totals)}%)` : `Discount ${h.discount_pct}%`}</td><td>− {formatINR(totals.discount)}</td></tr>}
                {/* the products after the discount, before fabric and packing (owner, 15 Dec 2026); with no discount it would repeat Products */}
                {totals.discount > 0 && <tr className={`${s.hr} ${s.strong}`}><td>Sub total</td><td>{formatINR(totals.subtotal - totals.discount)}</td></tr>}
                {(money ?? h).fabric_amount > 0 && <tr><td>Fabric</td><td>{formatINR((money ?? h).fabric_amount)}</td></tr>}
                {(money ?? h).packing_amount > 0 && <tr><td>Packing</td><td>{formatINR((money ?? h).packing_amount)}</td></tr>}
                <tr className={s.hr}><td>Before GST</td><td>{formatINR(totals.taxable)}</td></tr>
                {totals.gst.map(r => <tr key={r.rate} className={s.sub}><td>GST @{r.rate}%</td><td>{formatINR(r.gst)}</td></tr>)}
                <tr className={s.tot}><td>Grand total</td><td>{formatINR(totals.grand)}</td></tr>
              </tbody></table>
            </div>
          </div>
        </div>
      </section>

      {/* the Client, below the totals (owner, 25 Nov 2026) */}
      <ClientCard h={h} areas={areas} editable={editable} advOpen={advOpen} onAdv={() => setAdvOpen(o => !o)} onField={updH}
        onPatch={patch => { setH(p => (p ? { ...p, ...patch } : p)); touch() }} onCity={setCity} onState={setState} />

      <div className={s.pair}>
      <section className={s.card} aria-labelledby="q-terms">
        <div className={s.cardHead}><h2 id="q-terms">Terms and notes</h2></div>
        <div className={s.cardBody} style={{ display: 'grid', gap: 12 }}>
            <label className={s.field}><span>Notes the client sees</span><textarea id="q-notes" className={s.input} rows={3} value={h.notes} placeholder={DEFAULT_CLIENT_NOTE} onChange={e => updH('notes', e.target.value)} disabled={!editable} /></label>
            <label className={s.field}><span>Internal notes (never shown to the client)</span><textarea id="q-internal" className={s.input} rows={3} value={h.internal_notes} onChange={e => updH('internal_notes', e.target.value)} disabled={!editable} /></label>
          {editable && !h.notes && <div><button className={`${s.btn} ${s.btnSm}`} onClick={() => updH('notes', DEFAULT_CLIENT_NOTE)}>Use the standard note</button></div>}
          <details className={s.stdTerms}>
            <summary><ChevronRight size={16} className={s.chev} aria-hidden /> Standard terms printed with every quotation <span className={s.hintTxt}>{EXPECTATIONS.length} expectations and {TERMS.length} terms, word for word. Read only.</span></summary>
            <div className={s.termsBody}>
              <h3>{EXPECTATIONS_TITLE}</h3>
              <dl>{EXPECTATIONS.map(x => <div key={x.title}><dt>{x.title}</dt><dd>{x.text}</dd></div>)}</dl>
              <h3>Terms and Conditions</h3>
              <dl>{TERMS.map(x => <div key={x.title}><dt>{x.title}</dt><dd>{x.text}</dd></div>)}</dl>
              <p className={s.muted}>{CLOSING}</p>
            </div>
          </details>
        </div>
      </section>
      <section className={s.card}>
        <div className={s.cardHead}><h2>History</h2></div>
        <div className={s.cardBody} style={{ paddingTop: 4, paddingBottom: 4 }}>
          {base.events.length === 0 && <div className={s.small}>Nothing yet.</div>}
          {base.events.slice(0, 12).map((e, i) => (
            <div key={i} className={s.event}><span className={s.muted} style={{ minWidth: 92 }}>{formatDateIN(istDateOf(e.at))}</span><span>{describe(e)}{e.actor_name ? ` · ${e.actor_name}` : ''}</span></div>
          ))}
        </div>
      </section>
      </div>

      <div className={s.bottom}>
        <VersionsCard supabase={supabase} base={base} dirty={dirty} busy={busy} onSent={text => { setMsg({ tone: 'ok', text }); quoteQ.refetch() }} />
      </div>

      {importing && profile && (
        <ImportDialog supabase={supabase} userId={profile.id} areas={areas} requestId={base?.request?.id} onClose={() => setImporting(false)}
          onAdd={(nextAreas, added) => { setAreas(nextAreas); setLines(p => [...p.filter(l => l.name.trim() || l.unit_price !== null), ...added.map(l => ({ ...l, tax_rate: startRate }))]); touch(); setImporting(false); const priced = added.filter(l => l.unit_price !== null).length; setMsg({ tone: 'ok', text: `Added ${added.length} products${priced ? `, ${priced} with their price` : ''}. Check them${priced < added.length ? ', add the missing prices' : ''}, then Save.` }) }} />
      )}
      {studioFor && profile && (() => {
        const line = lines.find(x => x.key === studioFor)
        return line?.image_path ? (
          <StudioDialog supabase={supabase} userId={profile.id} path={line.image_path} url={picSrc} onClose={() => setStudioFor(null)}
            name={line.name.trim() || undefined} details={lineDetails(line, unit)} table={tableSize(line.name, line.size_text, unit, line.material ?? '')}
            wants={line.spec.split('\n').find(t => t.startsWith(WANTS))?.slice(WANTS.length)} swatch={line.references?.find(r => r.kind === 'swatch')?.path}
            onUse={p => { updLine(line.key, { image_path: p }); setStudioFor(null); setMsg({ tone: 'ok', text: 'Picture changed. Save to keep it.' }) }} />
        ) : null
      })()}
      {viewing && viewerAt >= 0 && (
        <PictureViewer items={viewerItems} index={viewerAt} url={picSrc} onIndex={i => setViewing(viewerItems[i]?.key ?? null)} onClose={() => setViewing(null)} />
      )}
      {removingLine && (
        <DeleteProductDialog line={removingLine} n={lineNo.get(removingLine.key) ?? 1} url={picSrc} onClose={() => setRemoving(null)}
          onDelete={() => { setRemoving(null); step(removeLine(lines, areas, steps, removingLine.key)) }} />
      )}
      {saving && <SavingCover />}
    </div>
  )
  // No name yet (needed before Ask a senior, 20271015000000): "Add name" beside the number opens the same Rename box as the ⋯ menu.
  const title = base.quote_name ? `${base.quote_no} · ${base.quote_name}` : base.may_edit
    ? <>{base.quote_no} <button type="button" className={s.titleAdd} onClick={() => setRenaming(true)}>Add name</button></>
    : base.quote_no
  return layout(title, body, `${h.project_name || h.client_name}${base.owner_name ? ` · ${base.owner_name}` : ''}`, actions)
}

function describe(e: { kind: string; detail: Record<string, unknown> }): string {
  switch (e.kind) {
    case 'created': return e.detail.from_request ? 'Started from a quotation request' : 'Started'
    case 'saved': return `Saved: ${e.detail.lines ?? 0} lines, ${formatINR(Number(e.detail.value_before_gst ?? 0))} before GST`
    case 'status': return `${STATUS_LABEL[e.detail.from as QuotationStatus] ?? e.detail.from} → ${STATUS_LABEL[e.detail.to as QuotationStatus] ?? e.detail.to}${e.detail.note ? `: ${e.detail.note}` : ''}`
    case 'shared': return 'Client link created'
    case 'unshared': return 'Client link turned off'
    case 'opened': return 'Opened by the client'
    case 'converted': return `Confirmed into PI draft ${e.detail.draft_reference ?? ''}`.trim()
    case 'version': return `Sent as v${e.detail.version_no}${e.detail.note ? `: ${e.detail.note}` : ''}`
    case 'price': return e.detail.decision === 'requested' ? 'Price approval asked' : e.detail.decision === 'approved' ? 'Prices approved' : `Prices sent back${e.detail.note ? `: ${e.detail.note}` : ''}`
    default: return e.kind
  }
}
