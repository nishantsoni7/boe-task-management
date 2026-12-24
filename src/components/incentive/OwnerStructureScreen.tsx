'use client'

// One person's structure page, for the owner only: the finished page he shows that person, and his "Adjust figures"
// panel. The page's words and months come from its stored row, the bands, caps and order types from the shared rule
// set, and the FIGURES from (in order) what he is typing, what he saved, or the page's own. Everything is worked out by
// the same engine as the calculator (lib/incentive/senior/page.ts), so a changed figure changes the whole page.
// NO rule value, and no person's name, is in this file.

import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { SeniorInputError } from '@/lib/incentive/senior/calculate'
import { isBlocksPage, parseBlocksPage } from '@/lib/incentive/senior/blocks'
import { baseFigures, parseFigures, sameFigures, type Figures } from '@/lib/incentive/senior/figures'
import { buildPage, type PageModel } from '@/lib/incentive/senior/page'
import { parseSeniorRules, SENIOR_RULES_DOC_KEY, SeniorRulesError, type SeniorRules } from '@/lib/incentive/senior/rules'
import { parseStructureDoc, type StructureDoc } from '@/lib/incentive/senior/structure'
import { fetchOfferState, fetchOwnerDoc, ownerKeys, saveFigures } from './ownerClient'
import { NotAvailable } from './NotAvailable'
import { FiguresPanel } from './FiguresPanel'
import { OfferVersionView } from './OfferHistory'
import { OfferLock } from './OfferLock'
import { BlocksBody } from './BlocksBody'
import { StructureBody } from './StructureBody'
import p from './ownerPage.module.css'
import s from './incentive.module.css'

type Ready = { rules: SeniorRules; doc: StructureDoc; saved: Figures; note: string | null }

const problemOf = (e: unknown): string => (e instanceof SeniorRulesError || e instanceof SeniorInputError ? e.message : 'This page could not be read.')

type ViewProps = {
  bar?: ReactNode // the sharing control: it sits with Adjust figures in one owner bar above the page
  docKey: string
  title: string
  payload: unknown
  figures: unknown
  figuresUpdatedAt: string | null
  pageAt: string // when the page's content last changed: locking refuses if it moved on
  person: string | null // who the page is shared with
}

export function StructureView(props: ViewProps) {
  return isBlocksPage(props.payload) ? <BlocksView {...props} /> : <FiguresView {...props} />
}

/** A page of blocks: its figures are part of the stored page, so there is nothing to adjust; sharing and locking are the same. */
function BlocksView({ docKey, title, payload, pageAt, figures, figuresUpdatedAt, person, bar }: ViewProps) {
  const [version, setVersion] = useState<string | null>(null)
  const offer = useQuery({ queryKey: ownerKeys.offerState(docKey), queryFn: () => fetchOfferState(docKey), enabled: version !== null, staleTime: 60_000, retry: false })
  const copy = useMemo(() => ({ title, payload, figures, rules: null }), [title, payload, figures])
  const page = useMemo(() => { try { return parseBlocksPage(payload) } catch (e) { return { problem: problemOf(e) } } }, [payload])
  if ('problem' in page) return <div className={`${s.banner} ${s.bannerErr}`} role="alert">The saved page does not fit: {page.problem} Load it again.</div>
  if (version) return <OfferVersionView id={version} history={offer.data?.history ?? []} onBack={() => setVersion(null)} />
  return (
    <>
      <section className={`${p.ownerBar} ${p.noPrint}`} aria-label="Owner controls">
        {bar}
        <div className={p.ownerTools}><button type="button" className={p.adjBtn} onClick={() => window.print()} title="Opens the print window: choose Save as PDF">Download PDF</button></div>
      </section>
      <OfferLock docKey={docKey} copy={copy} pageAt={pageAt} figuresAt={figuresUpdatedAt} person={person} unsaved={false} onOpen={id => { setVersion(id); window.scrollTo(0, 0) }} />
      <BlocksBody page={page} />
    </>
  )
}

function FiguresView({ docKey, title, payload, pageAt, figures, figuresUpdatedAt, person, bar }: ViewProps) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ownerKeys.doc(SENIOR_RULES_DOC_KEY), queryFn: () => fetchOwnerDoc(SENIOR_RULES_DOC_KEY), staleTime: 5 * 60_000, retry: false })

  const ready = useMemo((): Ready | { problem: string } | null => {
    if (!q.data) return null
    if (q.data.kind !== 'rules') return { problem: 'The shared rules are not loaded.' }
    try {
      const rules = parseSeniorRules(q.data.payload)
      const doc = parseStructureDoc(payload, rules)
      const base = baseFigures(rules, doc)
      if (figures == null) return { rules, doc, saved: base, note: null }
      try {
        return { rules, doc, saved: parseFigures(figures, base, rules), note: null }
      } catch (e) {
        return { rules, doc, saved: base, note: `The saved figures could not be read (${problemOf(e)}), so the page shows its original figures.` }
      }
    } catch (e) {
      return { problem: problemOf(e) }
    }
  }, [q.data, payload, figures])

  // What the owner is typing, tied to the saved set it started from: when the saved set changes (a save, or another
  // window), the page simply shows the saved set again.
  const stamp = figuresUpdatedAt ?? 'original'
  const [typed, setTyped] = useState<{ from: string; f: Figures } | null>(null)
  const [open, setOpen] = useState(false)
  const [resets, setResets] = useState(0)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const saved = ready && 'saved' in ready ? ready.saved : null
  const draft = typed && typed.from === stamp ? typed.f : saved
  const adjusted = !!(draft && saved && !sameFigures(draft, saved))

  const model = useMemo((): PageModel | { problem: string } | null => {
    if (!ready || 'problem' in ready || !draft) return null
    try {
      return buildPage(ready.rules, ready.doc, draft, title)
    } catch (e) {
      return { problem: problemOf(e) }
    }
  }, [ready, draft, title])

  const save = useMutation({
    mutationFn: (f: Figures) => saveFigures(docKey, f, figuresUpdatedAt),
    onSuccess: async () => {
      setMessage({ ok: true, text: 'Saved. The page now opens with these figures.' })
      await qc.invalidateQueries({ queryKey: ownerKeys.doc(docKey) })
    },
    onError: (e: Error) => setMessage({ ok: false, text: e.message }),
  })

  // The final offer: an earlier version opened from the history replaces the working page while it is read.
  const [version, setVersion] = useState<string | null>(null)
  const offer = useQuery({ queryKey: ownerKeys.offerState(docKey), queryFn: () => fetchOfferState(docKey), enabled: version !== null, staleTime: 60_000, retry: false })
  const copy = useMemo(() => ({ title, payload, figures, rules: q.data?.payload }), [title, payload, figures, q.data])

  const close = useCallback(() => setOpen(false), [])
  const reset = () => { setTyped(null); setResets(n => n + 1); setMessage(null) }

  if (q.error) return <NotAvailable />
  if (q.isLoading || !ready) return <div className={s.panel} aria-busy="true"><div className={s.stateBox}><p>Opening…</p></div></div>
  if ('problem' in ready) return <div className={`${s.banner} ${s.bannerErr}`} role="alert">The saved page does not fit: {ready.problem} Load it again.</div>
  if (!model) return null
  if ('problem' in model) return <div className={`${s.banner} ${s.bannerErr}`} role="alert">These figures do not work: {model.problem}</div>

  if (version) return <OfferVersionView id={version} history={offer.data?.history ?? []} onBack={() => setVersion(null)} />

  const tools = (
    <>
      {adjusted && <span className={p.chipAdj}>Adjusted, not saved</span>}
      <button type="button" className={p.adjBtn} onClick={() => window.print()} title="Opens the print window: choose Save as PDF">Download PDF</button>
      <button type="button" className={p.adjBtn} aria-expanded={open} onClick={() => setOpen(o => !o)}>
        {adjusted && <span className={p.dot} aria-hidden />}{open ? 'Hide figures' : 'Adjust figures'}
      </button>
    </>
  )
  return (
    <>
      <section className={`${p.ownerBar} ${p.noPrint}`} aria-label="Owner controls">
        {bar}
        <div className={p.ownerTools}>{tools}</div>
      </section>
      <OfferLock docKey={docKey} copy={copy} pageAt={pageAt} figuresAt={figuresUpdatedAt} person={person} unsaved={adjusted} onOpen={id => { setVersion(id); window.scrollTo(0, 0) }} />
      <StructureBody model={model} shifted={open} />
      {open && draft && (
        <FiguresPanel
          key={`${stamp}-${resets}`}
          rules={ready.rules}
          draft={draft}
          onDraft={f => { setTyped({ from: stamp, f }); setMessage(null) }}
          adjusted={adjusted}
          savedAt={figuresUpdatedAt}
          note={ready.note}
          saving={save.isPending}
          message={message}
          onReset={reset}
          onSave={() => draft && save.mutate(draft)}
          onClose={close}
        />
      )}
    </>
  )
}
