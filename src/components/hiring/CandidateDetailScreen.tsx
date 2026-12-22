'use client'

import { useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Mail, MessageCircle, Paperclip, Pencil, Phone, Sparkles } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { LoadingScreen } from '@/components/ui/atoms'
import { AttachmentPreviewModal } from '@/components/ui/AttachmentPreviewModal'
import { HiringLayout } from '@/components/layout/HiringLayout'
import { formatDay, formatWhen } from '@/components/vendors/VendorBits'
import { useHiring } from '@/hooks/useHiring'
import { formatPhone, telHref, whatsappHref } from '@/lib/exhibitionLeads/phone'
import { formatBytes } from '@/lib/orderRequestAttachments'
import { IMAGE_EXTS, getExt } from '@/lib/attachment-utils'
import { pickResume } from '@/lib/hiring/resumeReader'
import { fetchCandidate, fetchCandidateInterviews, listOrder, readResume, readResumeNote, removeFile } from '@/lib/hiring/api'
import { FIELD_LABELS, FILE_KINDS, HIRING_KEY, NOT_SUITABLE_REASONS, OFFER_STATUSES, RELOCATE, ROUNDS, SOURCES, STAGES, labelOf, type CandidateEvent, type CandidateFile } from '@/lib/hiring/constants'
import { HIRING_FILE_ACCEPT, deleteStoredFile, refuseFile, signedFileUrl, uploadCandidateFiles } from '@/lib/hiring/files'
import v from '@/components/vendors/vendors.module.css'
import h from './hiring.module.css'
import { Stars, rupeesMonth, years } from './HiringBits'
import { StageBar, StageTag, useMove } from './StageControls'
import { Assessment, CandidateOpenings, ScreeningCall } from './CandidateOpeningsAndScreening'
import { CandidateInterviews, MyRemarks } from './CandidateInterviews'
import { CandidateOffer } from './CandidateOffer'

// One candidate, laid out the way HR screens: who they are and the next step; the facts that decide (what is unknown
// says "Ask on call"); the stage bar; then tabs (profile and resume, interviews, offer, all details, history) with the
// screening call, openings and private remarks beside them. Previous / Next walk the list they were opened from.

type Tab = 'profile' | 'interviews' | 'offer' | 'details' | 'history'

export default function CandidateDetailScreen() {
  const { id } = useParams<{ id: string }>()
  // Keyed, so nothing typed or opened for one person shows on the next.
  return <Candidate key={id} id={id} />
}

function Candidate({ id }: { id: string }) {
  const router = useRouter()
  const qc = useQueryClient()
  const { supabase, profile, canCreate, canEdit, loading, signOut } = useHiring()
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<{ url: string; file: CandidateFile } | null>(null)
  const [aiNote, setAiNote] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('profile')
  const [picked, setPicked] = useState<string | null>(null)
  const quick = useMove(supabase, id)

  const { data, isLoading, error } = useQuery({
    queryKey: [HIRING_KEY, 'detail', id],
    queryFn: () => fetchCandidate(supabase, id),
    enabled: !!profile,
  })
  const interviews = useQuery({ queryKey: [HIRING_KEY, 'interviews', id], queryFn: () => fetchCandidateInterviews(supabase, id), enabled: !!profile })
  const shown = (data?.files ?? []).find(f => f.id === picked) ?? pickResume(data?.files ?? [])
  const shownUrl = useQuery({
    queryKey: [HIRING_KEY, 'file-url', shown?.path],
    queryFn: () => signedFileUrl(supabase, shown!.path),
    enabled: !!shown,
    staleTime: 4 * 60_000, // the link lasts 5 minutes
    refetchOnWindowFocus: false,
  })

  if (loading || !profile || (isLoading && !data)) return <LoadingScreen />

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setProblem(null)
    try {
      await action()
      await qc.invalidateQueries({ queryKey: [HIRING_KEY] })
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  async function open(file: CandidateFile) {
    const url = await signedFileUrl(supabase, file.path)
    if (url) setPreview({ url, file })
    else setProblem('Could not open the file. Try again.')
  }

  function addFiles(list: FileList | null) {
    const picked = Array.from(list ?? [])
    const refused = picked.map(refuseFile).filter(Boolean)
    if (refused.length > 0) { setProblem(`${refused.join('. ')}.`); return }
    if (picked.length > 0) void run(async () => {
      await uploadCandidateFiles(supabase, id, picked.map(file => ({ file, kind: 'resume' as const })))
      if (canEdit) setAiNote(readResumeNote(await readResume(supabase, id)))
    })
  }

  function remove(file: CandidateFile) {
    if (!window.confirm(`Remove ${file.file_name}? It is deleted for good.`)) return
    void run(async () => {
      const r = await removeFile(supabase, file.id)
      await deleteStoredFile(supabase, r.path)
    })
  }

  const c = data?.candidate
  const roles = data?.roles ?? []
  const files = data?.files ?? []
  const work = [c?.current_job_title, c?.current_company].filter(Boolean).join(' at ')
  const at = listOrder.ids.indexOf(id)
  const rounds = interviews.data?.interviews.length ?? 0
  const tabs: { key: Tab; label: string }[] = [
    { key: 'profile', label: 'Profile and resume' },
    { key: 'interviews', label: rounds ? `Interviews (${rounds})` : 'Interviews' },
    ...(c?.offer_status || canEdit ? [{ key: 'offer' as const, label: 'Offer' }] : []),
    { key: 'details', label: 'All details' },
    { key: 'history', label: 'History' },
  ]
  // The one button that moves this person forward from where they are.
  const next = !c || !canEdit ? null
    : c.stage === 'new' || c.stage === 'screening' ? { label: 'Shortlist', go: () => void quick.move('shortlisted') }
    : c.stage === 'shortlisted' ? { label: 'Book interview', go: () => setTab('interviews') }
    : c.stage === 'interview' ? { label: 'Make an offer', go: () => setTab('offer') }
    : c.stage === 'offer' ? { label: 'Update offer', go: () => setTab('offer') }
    : null
  const ext = shown ? getExt(shown.file_name) : ''
  const isImage = (IMAGE_EXTS as readonly string[]).includes(ext)
  const step = (to: number) => router.replace(`/hiring/${listOrder.ids[to]}`)

  return (
    <HiringLayout profile={profile} onSignOut={signOut} title="Candidate" subtitle={c ? `Resume Bank · #${c.candidate_no}` : undefined}
                  actions={at >= 0 ? (
                    <>
                      <button type="button" className={v.secondary} disabled={at === 0} onClick={() => step(at - 1)}>‹ Previous</button>
                      <span className={v.muted}>{at + 1} of {listOrder.ids.length}</span>
                      <button type="button" className={v.secondary} disabled={at === listOrder.ids.length - 1} onClick={() => step(at + 1)}>Next ›</button>
                    </>
                  ) : undefined}>
      <div className={h.profile}>
        {error && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{error instanceof Error ? error.message : 'This candidate is not available to you.'}</div>}
        {(problem || quick.problem) && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{problem || quick.problem}</div>}
        {c && (
          <>
            {!c.phone && (
              <div className={`${v.banner} ${v.bannerWarn}`}>
                No phone number yet{canEdit ? <>. Read the resume and <Link className={v.linkBtn} href={`/hiring/${c.id}/edit`}>fill in the details</Link>.</> : '.'}
              </div>
            )}
            <section className={h.card} aria-label="Candidate summary">
              <div className={h.idRow}>
                <span className={h.bigAvatar} aria-hidden="true">{c.full_name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()}</span>
                <div className={h.idText}>
                  <h2 className={h.name}>
                    {c.full_name} <StageTag stage={c.stage} reason={c.stage_reason} />
                    {c.stage_changed_at && <span className={v.muted}>since {formatDay(c.stage_changed_at)}</span>}
                    <Stars value={c.rating} />
                  </h2>
                  <div className={h.meta}>{[work, c.city].filter(Boolean).join(' · ') || 'No details yet'}</div>
                  {c.stage_note && <div className={h.meta}>{c.stage_note}</div>}
                  <div className={h.contact}>
                    {c.phone && <span>{formatPhone(c.phone)}</span>}
                    {c.email && <span>{c.email}</span>}
                    {roles.map(r => <span key={r.id} className={`${v.tag} ${v.tagPlain}`}>{r.name} · {r.department_name}</span>)}
                    {roles.length === 0 && <span className={v.muted}>No role yet{canEdit && <> · <Link className={v.linkBtn} href={`/hiring/${c.id}/edit`}>Add role</Link></>}</span>}
                  </div>
                </div>
                <div className={h.idActions}>
                  {c.phone && <a className={v.secondary} href={telHref(c.phone)}><Phone size={15} aria-hidden="true" /> Call</a>}
                  {c.phone && <a className={v.secondary} href={whatsappHref(c.phone)} target="_blank" rel="noopener noreferrer"><MessageCircle size={15} aria-hidden="true" /> WhatsApp</a>}
                  {c.email && <a className={v.secondary} href={`mailto:${c.email}`}><Mail size={15} aria-hidden="true" /> Email</a>}
                  {canEdit && <Link className={v.secondary} href={`/hiring/${c.id}/edit`}><Pencil size={15} aria-hidden="true" /> Edit</Link>}
                  {next && <button type="button" className={v.primary} disabled={quick.busy} onClick={next.go}>{quick.busy ? 'Saving…' : next.label}</button>}
                </div>
              </div>
              <dl className={h.keyFacts}>
                <Key label="Experience" sub={c.furniture_experience_years !== null ? `${c.furniture_experience_years} in furniture` : null}>{years(c.total_experience_years) ?? '—'}</Key>
                <Key label="Expected / month" sub={c.current_salary !== null ? `now Rs ${c.current_salary.toLocaleString('en-IN')}` : null}>{c.expected_salary === null ? null : `Rs ${c.expected_salary.toLocaleString('en-IN')}`}</Key>
                <Key label="Notice period">{c.notice_period}</Key>
                <Key label="Furniture exp.">{years(c.furniture_experience_years) && (c.furniture_experience_years === 0 ? 'None' : years(c.furniture_experience_years))}</Key>
                <Key label="Relocate">{c.will_relocate ? labelOf(RELOCATE, c.will_relocate) : null}</Key>
                <Key label="Came from" sub={formatDay(c.created_at)}>{labelOf(SOURCES, c.source)}</Key>
              </dl>
            </section>

            <StageBar supabase={supabase} candidateId={c.id} current={c.stage} canEdit={canEdit} />

            <div className={h.columns}>
              <div className={h.card}>
                <div className={h.tabs} role="tablist" aria-label="Candidate sections">
                  {tabs.map(t => (
                    <button key={t.key} type="button" role="tab" aria-selected={tab === t.key}
                            className={`${h.tab}${tab === t.key ? ` ${h.tabOn}` : ''}`} onClick={() => setTab(t.key)}>{t.label}</button>
                  ))}
                </div>

                {/* Panels stay mounted (hidden), so a half-typed booking or offer survives a look at the resume. */}
                <div className={h.tabBody} role="tabpanel" hidden={tab !== 'profile'}>
                  {c.summary && <div className={h.summary}>{c.summary}</div>}
                  {c.skills.length > 0 && <div className={h.skills}>{c.skills.map(k => <span key={k} className={`${v.tag} ${v.tagPlain}`}>{k}</span>)}</div>}
                  {files.length === 0 && <div className={v.muted}>No resume yet.</div>}
                  {files.map(f => (
                    <div key={f.id} className={h.fileRow}>
                      <Paperclip size={16} aria-hidden="true" />
                      <span className={h.fileName}>
                        <button type="button" className={v.linkBtn} aria-pressed={shown?.id === f.id} onClick={() => setPicked(f.id)}>{f.file_name}</button>
                        <span className={h.fileMeta}> {labelOf(FILE_KINDS, f.kind)} · {formatBytes(f.size_bytes)} · {formatDay(f.created_at)}</span>
                      </span>
                      <span className={h.fileBtns}>
                        <button type="button" className={v.linkBtn} onClick={() => void open(f)}>Open full</button>
                        {canEdit && <button type="button" className={v.linkBtn} disabled={busy} onClick={() => remove(f)}>Remove</button>}
                      </span>
                    </div>
                  ))}
                  <div className={h.quickBtns}>
                    {(canCreate || canEdit) && (
                      <label className={v.secondary} style={{ cursor: 'pointer' }}>
                        <Paperclip size={15} aria-hidden="true" /> {busy ? 'Working…' : 'Add files'}
                        <input className="boe-sr-only" type="file" multiple accept={HIRING_FILE_ACCEPT} disabled={busy}
                               onChange={e => { addFiles(e.target.files); e.target.value = '' }} />
                      </label>
                    )}
                    {canEdit && files.length > 0 && (
                      <button type="button" className={v.secondary} disabled={busy}
                              onClick={() => void run(async () => setAiNote(readResumeNote(await readResume(supabase, id))))}>
                        <Sparkles size={15} aria-hidden="true" /> {busy ? 'Working…' : 'Read with AI'}
                      </button>
                    )}
                  </div>
                  {aiNote && <div className={v.hint} role="status">{aiNote}</div>}
                  {c.ai_read_at && <div className={h.fileMeta}>Read by AI on {formatWhen(c.ai_read_at)}. It fills only empty boxes; check what it filled.</div>}
                  {shown && shownUrl.data && ext === 'pdf' && <iframe className={h.resume} src={shownUrl.data} title={shown.file_name} />}
                  {shown && shownUrl.data && isImage && (
                    // eslint-disable-next-line @next/next/no-img-element -- a signed, short-lived storage link of unknown size
                    <img className={h.resumeImg} src={shownUrl.data} alt={shown.file_name} />
                  )}
                  {shown && ext !== 'pdf' && !isImage && <div className={v.muted}>This type of file cannot be shown here: use Open full to download it.</div>}
                </div>

                <div className={h.tabBody} role="tabpanel" hidden={tab !== 'interviews'}>
                  <CandidateInterviews supabase={supabase} candidateId={c.id} name={c.full_name} phone={c.phone} canEdit={canEdit} />
                </div>

                <div className={h.tabBody} role="tabpanel" hidden={tab !== 'offer'}>
                  <CandidateOffer supabase={supabase} candidate={c} canEdit={canEdit} isAdmin={profile.role === 'admin'} />
                </div>

                <div className={h.tabBody} role="tabpanel" hidden={tab !== 'details'}>
                  <dl className={v.facts}>
                    <Fact label="Mobile">{c.phone && <a href={telHref(c.phone)}>{formatPhone(c.phone)}</a>}</Fact>
                    <Fact label="Email">{c.email}</Fact>
                    <Fact label="Current job">{work}</Fact>
                    <Fact label="Experience">{[years(c.total_experience_years), c.furniture_experience_years !== null ? `${years(c.furniture_experience_years)} in furniture` : null].filter(Boolean).join(', ')}</Fact>
                    <Fact label="Current salary">{rupeesMonth(c.current_salary)}</Fact>
                    <Fact label="Expected salary">{rupeesMonth(c.expected_salary)}</Fact>
                    <Fact label="Notice period">{c.notice_period}</Fact>
                    <Fact label="Languages">{c.languages}</Fact>
                    <Fact label="Skills">{c.skills.join(', ')}</Fact>
                    <Fact label="Source">{[labelOf(SOURCES, c.source), c.source_detail].filter(Boolean).join(' · ')}</Fact>
                    <Fact label="Agreed we keep the resume">{c.consent_at ? `Yes, ${formatDay(c.consent_at)}${c.consent_how ? ` (${c.consent_how})` : ''}` : 'Not recorded'}</Fact>
                    <Fact label="Added">{`${formatDay(c.created_at)}${c.created_by_name ? ` by ${c.created_by_name}` : ''}`}</Fact>
                  </dl>
                  {c.notes && <div className={v.card} style={{ whiteSpace: 'pre-wrap' }}>{c.notes}</div>}
                </div>

                <div className={h.tabBody} role="tabpanel" hidden={tab !== 'history'}>
                  <div>
                    {(data?.events ?? []).map((e, i) => (
                      <div key={i} className={h.event}>
                        <span>{eventText(e)}{e.actor_name ? ` — ${e.actor_name}` : ''}</span>
                        <span className={h.eventWhen}>{formatWhen(e.at)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <aside className={h.side}>
                <Assessment supabase={supabase} candidate={c} canEdit={canEdit} />
                <ScreeningCall supabase={supabase} candidate={c} canEdit={canEdit} />
                <CandidateOpenings supabase={supabase} candidateId={c.id} canEdit={canEdit} />
                <MyRemarks supabase={supabase} candidateId={c.id} />
              </aside>
            </div>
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

/** One of the deciding facts. Nothing known yet = ask it on the screening call. */
function Key({ label, sub, children }: { label: string; sub?: string | null; children: React.ReactNode }) {
  return (
    <div className={h.key}>
      <dt>{label}</dt>
      <dd>{children || <span className={h.askTag}>Ask on call</span>}</dd>
      {sub && <dd className={h.keySub}>{sub}</dd>}
    </div>
  )
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className={v.fact}>
      <dt>{label}</dt>
      <dd>{children || <span className={v.muted}>—</span>}</dd>
    </div>
  )
}

function eventText(e: CandidateEvent): string {
  switch (e.kind) {
    case 'added': return `Added (${labelOf(SOURCES, e.detail.source ?? '')})`
    case 'imported': return `Imported from ${[labelOf(SOURCES, e.detail.source ?? ''), e.detail.source_detail].filter(Boolean).join(', ')}`
    case 'files_added': return `Added ${(e.detail.files ?? []).join(', ')}`
    case 'file_removed': return `Removed ${e.detail.file ?? 'a file'}`
    case 'stage': {
      const to = e.detail.to === 'not_suitable' && e.detail.reason
        ? `Not suitable (${labelOf(NOT_SUITABLE_REASONS, e.detail.reason).replace(' (write why)', '')})`
        : labelOf(STAGES, e.detail.to ?? '')
      return `Moved from ${labelOf(STAGES, e.detail.from ?? '')} to ${to}${e.detail.note ? `: ${e.detail.note}` : ''}`
    }
    case 'opening_added': return `Put forward for opening #${e.detail.opening_no ?? ''}`
    case 'opening_removed': return `Taken off opening #${e.detail.opening_no ?? ''}`
    case 'screened': {
      const names = [...new Set((e.detail.fields ?? []).map(f => FIELD_LABELS[f] ?? f))]
      return `Screening call: ${names.join(', ')}`
    }
    case 'interview': {
      const what: Record<string, string> = { booked: 'Booked', moved: 'Moved', changed: 'Changed', scorecard: 'Scorecard in for', done: 'Came to', no_show: 'Did not come to', cancelled: 'Cancelled' }
      return `${what[e.detail.action ?? ''] ?? 'Interview'} ${labelOf(ROUNDS, e.detail.round ?? '').toLowerCase()} #${e.detail.interview_no ?? ''}`
    }
    case 'ai_read': {
      const names = [...new Set((e.detail.fields ?? []).map(f => FIELD_LABELS[f] ?? f))]
      return `AI read the resume and filled ${names.join(', ') || 'nothing'}`
    }
    case 'offer': {
      const names = [...new Set((e.detail.fields ?? []).map(f => FIELD_LABELS[f] ?? f))]
      return `Offer ${labelOf(OFFER_STATUSES, e.detail.status ?? '').toLowerCase()}${names.length ? ` (${names.join(', ')})` : ''}`
    }
    case 'edited': {
      const names = [...new Set((e.detail.fields ?? []).map(f => FIELD_LABELS[f] ?? f))]
      return `Changed ${names.join(', ')}`
    }
  }
}
