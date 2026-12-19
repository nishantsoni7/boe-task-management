'use client'

import { useState } from 'react'
import { useParams } from 'next/navigation'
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
import { fetchCandidate, readResume, readResumeNote, removeFile } from '@/lib/hiring/api'
import { FIELD_LABELS, FILE_KINDS, HIRING_KEY, NOT_SUITABLE_REASONS, OFFER_STATUSES, ROUNDS, SOURCES, STAGES, labelOf, type CandidateEvent, type CandidateFile } from '@/lib/hiring/constants'
import { HIRING_FILE_ACCEPT, deleteStoredFile, refuseFile, signedFileUrl, uploadCandidateFiles } from '@/lib/hiring/files'
import v from '@/components/vendors/vendors.module.css'
import h from './hiring.module.css'
import { Stars, rupeesMonth, years } from './HiringBits'
import { MoveStage, StageTag } from './StageControls'
import { CandidateOpenings, ScreeningCall } from './CandidateOpeningsAndScreening'
import { CandidateInterviews } from './CandidateInterviews'
import { CandidateOffer } from './CandidateOffer'

// One candidate: where they stand (and moving them on), how to reach them, what they are applying for, the resume one tap away, every detail, and the
// history of who added and changed what.

export default function CandidateDetailScreen() {
  const { id } = useParams<{ id: string }>()
  const qc = useQueryClient()
  const { supabase, profile, canCreate, canEdit, loading, signOut } = useHiring()
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<{ url: string; file: CandidateFile } | null>(null)
  const [aiNote, setAiNote] = useState<string | null>(null)

  const { data, isLoading, error } = useQuery({
    queryKey: [HIRING_KEY, 'detail', id],
    queryFn: () => fetchCandidate(supabase, id),
    enabled: !!profile,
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

  return (
    <HiringLayout profile={profile} onSignOut={signOut} title={c?.full_name ?? 'Candidate'}
                  subtitle={c ? `#${c.candidate_no}${work ? ` · ${work}` : ''}` : undefined}
                  actions={c && canEdit ? <Link className={v.secondary} href={`/hiring/${c.id}/edit`}><Pencil size={15} aria-hidden="true" /> Edit</Link> : undefined}>
      <div className={v.wrapWide}>
        {error && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{error instanceof Error ? error.message : 'This candidate is not available to you.'}</div>}
        {problem && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{problem}</div>}
        {c && (
          <>
            {!c.phone && (
              <div className={`${v.banner} ${v.bannerWarn}`}>
                No phone number yet{canEdit ? <>. Read the resume and <Link className={v.linkBtn} href={`/hiring/${c.id}/edit`}>fill in the details</Link>.</> : '.'}
              </div>
            )}
            <section className={v.hero} aria-label="Candidate summary">
              <div className={v.heroTop}>
                <div className={v.heroId}>
                  <span className={`${v.avatar} ${v.avatarLg}`} aria-hidden="true">{(c.full_name.trim()[0] ?? '?').toUpperCase()}</span>
                  <div className={v.rowMain}>
                    <div className={v.heroName}>{c.full_name}</div>
                    <div className={v.rowMeta}>{[c.city, years(c.total_experience_years)].filter(Boolean).join(' · ') || 'No details yet'}</div>
                  </div>
                </div>
                <Stars value={c.rating} />
              </div>
              <div className={v.actionRow}>
                {c.phone && <a className={v.actionBtn} href={telHref(c.phone)}><Phone size={18} aria-hidden="true" /><span>Call</span></a>}
                {c.phone && <a className={v.actionBtn} href={whatsappHref(c.phone)} target="_blank" rel="noopener noreferrer"><MessageCircle size={18} aria-hidden="true" /><span>WhatsApp</span></a>}
                {c.email && <a className={v.actionBtn} href={`mailto:${c.email}`}><Mail size={18} aria-hidden="true" /><span>Email</span></a>}
              </div>
              {roles.length > 0
                ? <div className={v.rowTags}>{roles.map(r => <span key={r.id} className={`${v.tag} ${v.tagPlain}`}>{r.name} · {r.department_name}</span>)}</div>
                : <div className={v.muted}>Not sorted into a role yet.</div>}
              {c.summary && <div>{c.summary}</div>}
            </section>

            <section className={v.section}>
              <h2 className={v.sectionTitle}>Stage</h2>
              <div>
                <StageTag stage={c.stage} reason={c.stage_reason} />
                {c.stage_changed_at && <span className={v.muted}> since {formatDay(c.stage_changed_at)}</span>}
              </div>
              {c.stage_note && <div className={v.muted}>{c.stage_note}</div>}
              {canEdit && <MoveStage supabase={supabase} candidateId={c.id} current={c.stage} />}
            </section>

            <ScreeningCall supabase={supabase} candidate={c} canEdit={canEdit} />
            <CandidateOpenings supabase={supabase} candidateId={c.id} canEdit={canEdit} />
            <CandidateInterviews supabase={supabase} candidateId={c.id} name={c.full_name} phone={c.phone} canEdit={canEdit} />
            <CandidateOffer supabase={supabase} candidate={c} canEdit={canEdit} isAdmin={profile.role === 'admin'} />

            <section className={v.section}>
              <h2 className={v.sectionTitle}>Resume and files</h2>
              {files.length === 0 && <div className={v.muted}>No files yet.</div>}
              {files.map(f => (
                <div key={f.id} className={h.fileRow}>
                  <Paperclip size={16} aria-hidden="true" />
                  <span className={h.fileName}>
                    <button type="button" className={v.linkBtn} onClick={() => void open(f)}>{f.file_name}</button>
                    <span className={h.fileMeta}> {labelOf(FILE_KINDS, f.kind)} · {formatBytes(f.size_bytes)} · {formatDay(f.created_at)}</span>
                  </span>
                  {canEdit && <span className={h.fileBtns}><button type="button" className={v.linkBtn} disabled={busy} onClick={() => remove(f)}>Remove</button></span>}
                </div>
              ))}
              {(canCreate || canEdit) && (
                <label className={v.secondary} style={{ alignSelf: 'flex-start', cursor: 'pointer' }}>
                  <Paperclip size={15} aria-hidden="true" /> {busy ? 'Working…' : 'Add files'}
                  <input className="boe-sr-only" type="file" multiple accept={HIRING_FILE_ACCEPT} disabled={busy}
                         onChange={e => { addFiles(e.target.files); e.target.value = '' }} />
                </label>
              )}
              {canEdit && files.length > 0 && (
                <button type="button" className={v.secondary} style={{ alignSelf: 'flex-start' }} disabled={busy}
                        onClick={() => void run(async () => setAiNote(readResumeNote(await readResume(supabase, id))))}>
                  <Sparkles size={15} aria-hidden="true" /> {busy ? 'Working…' : 'Read with AI'}
                </button>
              )}
              {aiNote && <div className={v.hint} role="status">{aiNote}</div>}
              {c.ai_read_at && <div className={h.fileMeta}>Read by AI on {formatWhen(c.ai_read_at)}. It fills only empty boxes; check what it filled.</div>}
            </section>

            <section className={v.section}>
              <h2 className={v.sectionTitle}>Details</h2>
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
            </section>

            <section className={v.section}>
              <h2 className={v.sectionTitle}>History</h2>
              <div>
                {(data?.events ?? []).map((e, i) => (
                  <div key={i} className={h.event}>
                    <span>{eventText(e)}{e.actor_name ? ` — ${e.actor_name}` : ''}</span>
                    <span className={h.eventWhen}>{formatWhen(e.at)}</span>
                  </div>
                ))}
              </div>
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
