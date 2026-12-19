'use client'

import { useState } from 'react'
import { useParams } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Paperclip } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { LoadingScreen } from '@/components/ui/atoms'
import { AttachmentPreviewModal } from '@/components/ui/AttachmentPreviewModal'
import { HiringLayout } from '@/components/layout/HiringLayout'
import { Field } from '@/components/vendors/VendorBits'
import { useHiring } from '@/hooks/useHiring'
import { formatPhone } from '@/lib/exhibitionLeads/phone'
import { fetchInterview, saveScorecard, type ScorecardInput } from '@/lib/hiring/api'
import { DECISIONS, HIRING_KEY, INTERVIEW_STATUSES, RELOCATE, SALARY_FITS, SCORE_POINTS, labelOf, type CandidateFile, type Decision, type InterviewDetail, type SalaryFit } from '@/lib/hiring/constants'
import { signedFileUrl } from '@/lib/hiring/files'
import v from '@/components/vendors/vendors.module.css'
import h from './hiring.module.css'
import { rupeesMonth, years } from './HiringBits'
import { CardList, roundLine } from './InterviewBits'

// One round, for its interviewers (who may have no Hiring access) and for Hiring staff: the person, their resume,
// what the opening needs, and the scorecard. The database decides what this reader may see; the other cards stay
// hidden from a panel member until they submit their own.

export default function InterviewScreen() {
  const { id } = useParams<{ id: string }>()
  const { supabase, profile, loading, signOut } = useHiring()
  const round = useQuery({ queryKey: [HIRING_KEY, 'interview', id], queryFn: () => fetchInterview(supabase, id), enabled: !!profile })
  const [preview, setPreview] = useState<{ url: string; file: CandidateFile } | null>(null)
  const [fileProblem, setFileProblem] = useState<string | null>(null)
  if (loading || !profile || (round.isLoading && !round.data)) return <LoadingScreen />
  const i = round.data
  const c = i?.candidate

  async function openFile(file: CandidateFile) {
    setFileProblem(null)
    const url = await signedFileUrl(supabase, file.path)
    if (url) setPreview({ url, file })
    else setFileProblem('Could not open the file. Try again.')
  }

  return (
    <HiringLayout profile={profile} onSignOut={signOut} title={c ? c.full_name : 'Interview'} subtitle={i ? roundLine(i) : undefined}>
      <div className={v.wrapWide}>
        {round.error && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{round.error instanceof Error ? round.error.message : 'This interview is not yours to open.'}</div>}
        {i && c && (
          <>
            <section className={v.section}>
              <div className={v.muted}>
                {labelOf(INTERVIEW_STATUSES, i.status)} · Interviewers: {i.panel.map(p => `${p.full_name ?? 'Someone'}${p.submitted ? ' ✓' : ''}`).join(', ')}
              </div>
              {i.notes && <div className={v.card} style={{ whiteSpace: 'pre-wrap' }}>{i.notes}</div>}
              <dl className={v.facts}>
                <Fact label="Phone">{c.phone ? formatPhone(c.phone) : null}</Fact>
                <Fact label="City">{c.city}</Fact>
                <Fact label="Now at">{[c.current_job_title, c.current_company].filter(Boolean).join(', ')}</Fact>
                <Fact label="Experience">{years(c.total_experience_years)}</Fact>
                <Fact label="Furniture experience">{years(c.furniture_experience_years)}</Fact>
                <Fact label="Expected salary">{rupeesMonth(c.expected_salary)}</Fact>
                <Fact label="Notice period">{c.notice_period}</Fact>
                <Fact label="Will relocate">{c.will_relocate ? labelOf(RELOCATE, c.will_relocate) : null}</Fact>
                <Fact label="Why leaving">{c.leaving_reason}</Fact>
                <Fact label="Skills">{c.skills.join(', ')}</Fact>
              </dl>
              {c.summary && <div>{c.summary}</div>}
              {i.opening && (
                <div className={v.card}>
                  <strong>For {i.opening.title || i.opening.role_name} #{i.opening.opening_no}</strong>
                  {i.opening.must_haves.length > 0 && <div>Must have: {i.opening.must_haves.join(', ')}</div>}
                  {(i.opening.salary_min !== null || i.opening.salary_max !== null) && (
                    <div className={v.muted}>Salary: {[rupeesMonth(i.opening.salary_min), rupeesMonth(i.opening.salary_max)].filter(Boolean).join(' to ')}</div>
                  )}
                </div>
              )}
              {i.files.map(f => (
                <div key={f.id} className={h.fileRow}>
                  <span className={h.fileName}><Paperclip size={14} aria-hidden="true" /> {f.file_name}</span>
                  <span className={h.fileBtns}><button type="button" className={v.linkBtn} onClick={() => void openFile(f)}>Open</button></span>
                </div>
              ))}
              {fileProblem && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{fileProblem}</div>}
              {i.can_manage && <Link className={v.linkBtn} href={`/hiring/${c.id}`}>Full candidate page</Link>}
            </section>

            {i.on_panel && i.status !== 'cancelled' && (
              <ScorecardForm key={i.my_card?.updated_at ?? 'new'} supabase={supabase} round={i} />
            )}

            <section className={v.section}>
              <h2 className={v.sectionTitle}>Scorecards</h2>
              {i.cards.length === 0 && (
                <div className={v.muted}>
                  {i.on_panel && !i.my_card ? 'The other cards show here once you submit yours.' : 'No card yet.'}
                </div>
              )}
              <CardList cards={i.cards} />
            </section>
          </>
        )}
      </div>
      {preview && (
        <AttachmentPreviewModal url={preview.url} fileName={preview.file.file_name} onClose={() => setPreview(null)}
                                getDownloadUrl={() => signedFileUrl(supabase, preview.file.path, preview.file.file_name)} />
      )}
    </HiringLayout>
  )
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className={v.fact}><dt>{label}</dt><dd>{children || <span className={v.muted}>—</span>}</dd></div>
}

const EMPTY: ScorecardInput = { skill: null, experience: null, communication: null, attitude: null, stability: null, salary_fit: '', decision: '', remarks: '' }

function ScorecardForm({ supabase, round }: { supabase: ReturnType<typeof useHiring>['supabase']; round: InterviewDetail }) {
  const qc = useQueryClient()
  const mine = round.my_card
  const [form, setForm] = useState<ScorecardInput>(mine ? { ...mine, remarks: mine.remarks ?? '' } : EMPTY)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const set = (patch: Partial<ScorecardInput>) => setForm(f => ({ ...f, ...patch }))

  async function save() {
    if (SCORE_POINTS.some(p => form[p.value] === null)) { setProblem('Score every point from 1 to 5.'); return }
    if (!form.salary_fit || !form.decision) { setProblem('Choose the salary fit and your decision.'); return }
    setBusy(true)
    setProblem(null)
    try {
      await saveScorecard(supabase, round.id, form)
      await qc.invalidateQueries({ queryKey: [HIRING_KEY] })
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Could not save. Try again.')
      setBusy(false)
    }
  }

  return (
    <section className={v.section}>
      <h2 className={v.sectionTitle}>{mine ? 'Your scorecard (you can correct it)' : 'Your scorecard'}</h2>
      {SCORE_POINTS.map(p => (
        <div key={p.value} className={h.scoreRow} role="radiogroup" aria-label={p.label}>
          <span className={h.scoreLabel}>{p.label}</span>
          <span className={h.scoreBtns}>
            {[1, 2, 3, 4, 5].map(n => (
              <button key={n} type="button" role="radio" aria-checked={form[p.value] === n}
                      className={`${v.fbtn} ${form[p.value] === n ? v.fbtnOn : ''}`} onClick={() => set({ [p.value]: n })}>{n}</button>
            ))}
          </span>
        </div>
      ))}
      <div className={v.grid2}>
        <Field label="Salary fit" htmlFor="sc-fit">
          <select id="sc-fit" className={v.select} value={form.salary_fit} onChange={e => set({ salary_fit: e.target.value as SalaryFit })}>
            <option value="">Choose</option>
            {SALARY_FITS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <Field label="Decision" htmlFor="sc-dec">
          <select id="sc-dec" className={v.select} value={form.decision} onChange={e => set({ decision: e.target.value as Decision })}>
            <option value="">Choose</option>
            {DECISIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Remarks" hint="What they said, what worried you." htmlFor="sc-rem">
        <textarea id="sc-rem" className={v.textarea} rows={4} maxLength={2000} value={form.remarks} onChange={e => set({ remarks: e.target.value })} />
      </Field>
      {problem && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{problem}</div>}
      <button type="button" className={v.primary} style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={() => void save()}>
        {busy ? 'Saving…' : mine ? 'Save correction' : 'Submit scorecard'}
      </button>
    </section>
  )
}
