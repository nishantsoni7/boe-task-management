'use client'

// Pricing > Training > Questions (owner, 7 Dec 2026, step B part 1): the list of what Training asks is the admin's. The six
// built-in questions (ask.ts) each have a switch; the admin adds questions of his own for one kind of product or for every
// kind, answered with a number, a few words, or yes or no. Everyone Pricing is open to can read the list; only an admin
// changes it (pricing_training_question_save, 20270919000000). A question never blocks a save or a submit.
// Part 2 (20270920000000): Training proposes questions from what is usual in the submitted products of one kind (learn.ts); the
// admin approves or declines each one here, and can switch a decided one on or off later. Nothing is asked before he approves.

import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AppLink as Link } from '@/components/ui/AppLink'
import { createClient } from '@/lib/supabase/client'
import { fetchAccess, fetchPartsReview, fetchQuestions, saveQuestion, trainingKeys, type TrainingError } from '@/lib/pricing/training/api'
import { BUILTIN, BUILTIN_TYPES, kindLabel, type Question } from '@/lib/pricing/training/ask'
import { LEARN_MIN, proposals, type Proposal } from '@/lib/pricing/training/learn'
import { PRODUCT_KINDS } from '@/lib/pricing/training/parts'
import t from './training.module.css'

const ANSWER_LABEL: Record<Question['answer'], string> = { number: 'A number', text: 'A few words', yesno: 'Yes or no' }
type Draft = { key: string | null; family: string; ask: string; answer: Question['answer']; unit: string }
const EMPTY: Draft = { key: null, family: '', ask: '', answer: 'number', unit: '' }

/** `client` is for tests; the screen uses the signed-in browser client. */
export function QuestionSetup({ client }: { client?: ReturnType<typeof createClient> }) {
  const supabase = useMemo(() => client ?? createClient(), [client])
  const qc = useQueryClient()
  const access = useQuery({ queryKey: trainingKeys.access, queryFn: () => fetchAccess(supabase), retry: false })
  const list = useQuery({ queryKey: trainingKeys.questions, queryFn: () => fetchQuestions(supabase), enabled: access.isSuccess, retry: false })
  const [draft, setDraft] = useState<Draft>(EMPTY)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const admin = !!access.data?.admin
  // The products are read only for an admin: proposing is for the person who can decide.
  const review = useQuery({ queryKey: trainingKeys.partsReview, queryFn: () => fetchPartsReview(supabase), enabled: admin, retry: false })
  const rows = useMemo(() => list.data ?? [], [list.data])
  const own = rows.filter(q => !q.builtin && !q.rule)
  const learned = rows.filter(q => q.rule)
  const proposed = useMemo(() => proposals(review.data ?? [], rows), [review.data, rows])
  const loadErr = (access.error ?? list.error) as TrainingError | null

  async function save(id: string, key: string | null, doc: Parameters<typeof saveQuestion>[2], after?: () => void) {
    setError(''); setBusy(id)
    try {
      await saveQuestion(supabase, key, doc)
      await qc.invalidateQueries({ queryKey: trainingKeys.questions })
      after?.()
    } catch (e) { setError((e as TrainingError)?.message || 'Something went wrong. Try again.') } finally { setBusy('') }
  }
  function submit() {
    const ask = draft.ask.replace(/\s+/g, ' ').trim()
    if (ask.length < 3) { setError('Write the question first.'); return }
    void save('form', draft.key, { family: draft.family || null, ask, answer: draft.answer, unit: draft.answer === 'number' ? draft.unit.trim() || null : null }, () => setDraft(EMPTY))
  }
  const decide = (p: Proposal, active: boolean) => void save(p.key, p.key, { rule: p.rule, family: p.family, part: p.part, ask: p.ask, active })
  const toggle = (q: Pick<Question, 'key' | 'active'>, label: string) => (
    <label className={t.row} style={{ whiteSpace: 'nowrap' }}>
      <input type="checkbox" checked={q.active} disabled={!admin || busy !== ''} aria-label={`Ask: ${label}`} onChange={e => void save(q.key, q.key, { active: e.target.checked })} /> Ask this
    </label>
  )

  return (
    <div className={t.wrap}>
      <div className={t.head}>
        <div>
          <div className={t.muted}><Link href="/pricing/training">Training</Link> / Questions</div>
          <h1 className={t.h1}>Questions</h1>
          <p className={t.sub}>What Training asks about each taught product. A question never blocks a save or a submit, and each one can be answered &quot;Not needed for this product&quot;.</p>
        </div>
      </div>

      {loadErr && <div className={`boe-callout ${loadErr.kind === 'not_set_up' ? 'boe-callout-warning' : 'boe-callout-error'}`} role="alert">{loadErr.message}</div>}
      {access.data && !admin && <div className="boe-callout boe-callout-info">You can read the questions. Only an admin changes them.</div>}
      {error && <div className="boe-callout boe-callout-error" role="alert">{error}</div>}

      {list.isSuccess && <>
        <section className={t.card} aria-label="Standing questions">
          <div className={t.cardH}><span>Standing questions <span className={t.muted}>· asked whenever a product leaves this unsaid</span></span></div>
          {BUILTIN_TYPES.map(type => (
            <div key={type} className={`${t.oldCase} ${t.head}`}>
              <div style={{ minWidth: 0 }}><b>{BUILTIN[type].title}</b><div className={t.muted}>{BUILTIN[type].when}</div></div>
              {toggle(rows.find(q => q.key === type) ?? { key: type, active: true }, BUILTIN[type].title)}
            </div>
          ))}
        </section>

        <section className={t.card} aria-label="Learned from your products">
          <div className={t.cardH}><span>Learned from your products <span className={t.muted}>· {proposed.length ? `${proposed.length} to decide` : learned.length}</span></span></div>
          {proposed.length === 0 && learned.length === 0 && <div className={t.cardB}><p className={t.muted} style={{ margin: 0 }}>Nothing yet. Training proposes a question once {LEARN_MIN} submitted products of one kind agree. Example: most chairs have a wood finish row, so a chair without one is asked where it is priced. Only products whose kind someone chose are counted, so do &quot;Check the old cases&quot; on the Training page first.</p></div>}
          {proposed.map(p => (
            <div key={p.key} className={`${t.oldCase} ${t.head}`}>
              <div style={{ minWidth: 0 }}><b>{p.ask}</b><div className={t.muted}>Proposed · {p.evidence}</div></div>
              <div className={t.row}>
                <button type="button" className="boe-btn boe-btn-primary" disabled={busy !== ''} aria-label={`Approve: ${p.ask}`} onClick={() => decide(p, true)}>Approve</button>
                <button type="button" className="boe-btn boe-btn-secondary" disabled={busy !== ''} aria-label={`No: ${p.ask}`} onClick={() => decide(p, false)}>No</button>
              </div>
            </div>
          ))}
          {learned.map(q => (
            <div key={q.key} className={`${t.oldCase} ${t.head}`}>
              <div style={{ minWidth: 0 }}><b>{q.ask}</b><div className={t.muted}>{q.active ? 'Approved' : 'Declined'} · proposed by Training</div></div>
              {toggle(q, q.ask ?? '')}
            </div>
          ))}
        </section>

        <section className={t.card} aria-label="Your own questions">
          <div className={t.cardH}><span>Your own questions <span className={t.muted}>· {own.length}</span></span></div>
          {own.length === 0 && <div className={t.cardB}><p className={t.muted} style={{ margin: 0 }}>None yet. Example: for Sofa, &quot;How many metres of fabric?&quot;, answered with a number in m. Every sofa is then asked it once.</p></div>}
          {own.map(q => (
            <div key={q.key} className={`${t.oldCase} ${t.head}`}>
              <div style={{ minWidth: 0 }}><b>{q.ask}</b><div className={t.muted}>{kindLabel(q.family)} · answered with {ANSWER_LABEL[q.answer].toLowerCase()}{q.answer === 'number' && q.unit ? ` in ${q.unit}` : ''}</div></div>
              <div className={t.row}>
                {toggle(q, q.ask ?? '')}
                {admin && <button type="button" className="boe-btn boe-btn-secondary" disabled={busy !== ''} aria-label={`Change: ${q.ask}`} onClick={() => { setError(''); setDraft({ key: q.key, family: q.family ?? '', ask: q.ask ?? '', answer: q.answer, unit: q.unit ?? '' }) }}>Change</button>}
              </div>
            </div>
          ))}
          {admin && <div className={t.oldCase}>
            <b>{draft.key ? 'Change this question' : 'Add a question'}</b>
            <div className={t.fields}>
              <label className={t.field}><span className="boe-input-label">For which kind of product</span>
                <select className="boe-input" value={draft.family} onChange={e => setDraft(d => ({ ...d, family: e.target.value }))}>
                  <option value="">Every kind</option>
                  {PRODUCT_KINDS.map(k => <option key={k.type} value={k.type}>{k.label}</option>)}
                </select></label>
              <label className={`${t.field} ${t.span2}`}><span className="boe-input-label">The question</span>
                <input className="boe-input" maxLength={200} placeholder="How many metres of fabric?" value={draft.ask} onChange={e => setDraft(d => ({ ...d, ask: e.target.value }))} /></label>
              <label className={t.field}><span className="boe-input-label">Answered with</span>
                <select className="boe-input" value={draft.answer} onChange={e => setDraft(d => ({ ...d, answer: e.target.value as Question['answer'] }))}>
                  {(Object.keys(ANSWER_LABEL) as Question['answer'][]).map(a => <option key={a} value={a}>{ANSWER_LABEL[a]}</option>)}
                </select></label>
              {draft.answer === 'number' && <label className={t.field}><span className="boe-input-label">Unit (optional)</span>
                <input className="boe-input" maxLength={20} placeholder="m, kg, pieces" value={draft.unit} onChange={e => setDraft(d => ({ ...d, unit: e.target.value }))} /></label>}
            </div>
            <div className={t.row}>
              <button type="button" className="boe-btn boe-btn-primary" disabled={busy !== ''} onClick={submit}>{busy === 'form' ? 'Saving…' : draft.key ? 'Save changes' : 'Add question'}</button>
              {draft.key && <button type="button" className="boe-btn boe-btn-secondary" disabled={busy !== ''} onClick={() => setDraft(EMPTY)}>Cancel</button>}
              <span className={t.muted}>Products already answered keep their answer. A question that is switched off is not asked; its old answers stay.</span>
            </div>
          </div>}
        </section>
      </>}
    </div>
  )
}
