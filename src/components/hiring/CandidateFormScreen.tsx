'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, Paperclip, X } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { LoadingScreen } from '@/components/ui/atoms'
import { ChosenFileThumb, ViewLargeButton } from '@/components/ui/ChosenFilePreview'
import { HiringLayout } from '@/components/layout/HiringLayout'
import { useHiring, useHiringCatalog } from '@/hooks/useHiring'
import { newSubmissionId } from '@/lib/exhibitionLeads/draft'
import { formatBytes } from '@/lib/orderRequestAttachments'
import { fetchCandidate, readResume, saveCandidate } from '@/lib/hiring/api'
import { HIRING_KEY } from '@/lib/hiring/constants'
import { EMPTY_CANDIDATE, formFromDetail, validateCandidate, type CandidateForm, type FormErrors } from '@/lib/hiring/form'
import { HIRING_FILE_ACCEPT, HIRING_FILE_TYPES_LABEL, refuseFile, uploadCandidateFiles } from '@/lib/hiring/files'
import v from '@/components/vendors/vendors.module.css'
import h from './hiring.module.css'
import CandidateFields from './CandidateFields'

// Add a candidate (no id) or edit one (an id). Adding also takes the resume: it is uploaded right after the save,
// into the new person's folder.

export default function CandidateFormScreen({ candidateId }: { candidateId?: string }) {
  const { supabase, profile, canCreate, canEdit, loading, signOut } = useHiring()
  const catalog = useHiringCatalog(supabase, !!profile)
  const editing = !!candidateId
  const detail = useQuery({
    queryKey: [HIRING_KEY, 'detail', candidateId],
    queryFn: () => fetchCandidate(supabase, candidateId as string),
    enabled: !!profile && editing,
  })
  const router = useRouter()
  const qc = useQueryClient()
  const [form, setForm] = useState<CandidateForm | null>(editing ? null : EMPTY_CANDIDATE)
  const [files, setFiles] = useState<File[]>([])
  const [errors, setErrors] = useState<FormErrors>({})
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [duplicate, setDuplicate] = useState<{ id: string; name: string } | null>(null)
  const [savedButFiles, setSavedButFiles] = useState<{ id: string; why: string } | null>(null)
  const key = useRef(newSubmissionId())

  // The loaded candidate becomes the form once (adjusting state during render, not in an effect).
  if (editing && form === null && detail.data) setForm(formFromDetail(detail.data))

  if (loading || !profile) return <LoadingScreen />
  const title = editing ? 'Edit Candidate' : 'Add Candidate'
  const allowed = editing ? canEdit : canCreate
  if (!allowed) {
    return (
      <HiringLayout profile={profile} onSignOut={signOut} title={title}>
        <div className={v.wrapWide}>
          <div className={`${v.banner} ${v.bannerWarn}`} role="alert">
            Your access level can view candidates but cannot {editing ? 'change them' : 'add them'}. Ask an administrator for Contributor access.
          </div>
        </div>
      </HiringLayout>
    )
  }
  if (detail.error) {
    return (
      <HiringLayout profile={profile} onSignOut={signOut} title={title}>
        <div className={v.wrapWide}><div className={`${v.banner} ${v.bannerErr}`} role="alert">{detail.error.message}</div></div>
      </HiringLayout>
    )
  }
  if (!form || catalog.isLoading) return <LoadingScreen />

  function pick(list: FileList | null) {
    const picked = Array.from(list ?? [])
    const refused = picked.map(refuseFile).filter(Boolean)
    setProblem(refused.length > 0 ? `${refused.join('. ')}.` : null)
    setFiles(f => [...f, ...picked.filter(x => !refuseFile(x))].slice(0, 10))
  }

  async function save() {
    if (busy || !form) return
    const e = validateCandidate(form)
    setErrors(e)
    setDuplicate(null)
    if (Object.keys(e).length > 0) { setProblem('Some details need attention.'); return }
    setBusy(true)
    setProblem(null)
    try {
      const res = await saveCandidate(supabase, editing ? null : key.current, candidateId ?? null, form)
      if (res.status === 'duplicate') {
        setDuplicate({ id: res.id, name: res.full_name })
        setBusy(false)
        return
      }
      if (files.length > 0) {
        try {
          await uploadCandidateFiles(supabase, res.id, files.map(file => ({ file, kind: 'resume' as const })))
        } catch (err) {
          await qc.invalidateQueries({ queryKey: [HIRING_KEY] })
          setSavedButFiles({ id: res.id, why: err instanceof Error ? err.message : 'The files did not upload.' })
          setBusy(false)
          return
        }
        // Read on upload (piece 5): it fills only boxes left empty here, and refreshes the page it lands on when done.
        if (canEdit) void readResume(supabase, res.id).then(() => qc.invalidateQueries({ queryKey: [HIRING_KEY] }))
      }
      await qc.invalidateQueries({ queryKey: [HIRING_KEY] })
      router.push(`/hiring/${res.id}`)
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'Could not save. Nothing was confirmed saved — try again.')
      setBusy(false)
    }
  }

  return (
    <HiringLayout profile={profile} onSignOut={signOut} title={title} subtitle={editing ? form.full_name : undefined}>
      <div className={v.wrap}>
        {!editing && (
          <section className={v.section}>
            <h2 className={v.sectionTitle}>Resume</h2>
            <label className={h.drop}>
              <Paperclip size={18} aria-hidden="true" />
              <span>Choose the resume, portfolio or photos of work</span>
              <span className={v.hint}>{HIRING_FILE_TYPES_LABEL}, up to 10 MB each</span>
              <input className="boe-sr-only" type="file" multiple accept={HIRING_FILE_ACCEPT}
                     onChange={e => { pick(e.target.files); e.target.value = '' }} />
            </label>
            {files.map((f, i) => (
              <div key={`${f.name}-${i}`} className={h.fileRow}>
                <ChosenFileThumb file={f} fallback={<FileText size={18} aria-hidden="true" />} />
                <span className={h.fileName}>{f.name} <span className={h.fileMeta}>{formatBytes(f.size)}</span></span>
                <span className={h.fileBtns}>
                  <ViewLargeButton file={f} />
                  <button type="button" className={v.linkBtn} aria-label={`Remove ${f.name}`}
                          onClick={() => setFiles(list => list.filter((_, j) => j !== i))}><X size={15} aria-hidden="true" /></button>
                </span>
              </div>
            ))}
          </section>
        )}

        <div className={v.formStack}>
          <CandidateFields value={form} errors={errors} departments={catalog.data?.departments ?? []} roles={catalog.data?.roles ?? []}
                           onChange={patch => setForm(f => (f ? { ...f, ...patch } : f))} />
        </div>

        {duplicate && (
          <div className={`${v.banner} ${v.bannerWarn}`} role="alert">
            This number already belongs to <strong>{duplicate.name}</strong>. Nothing new was added.{' '}
            <Link className={v.linkBtn} href={`/hiring/${duplicate.id}`}>Open {duplicate.name}</Link>
          </div>
        )}
        {savedButFiles && (
          <div className={`${v.banner} ${v.bannerWarn}`} role="alert">
            The candidate is saved, but {savedButFiles.why}{' '}
            <Link className={v.linkBtn} href={`/hiring/${savedButFiles.id}`}>Open the candidate to add the files</Link>
          </div>
        )}
        {problem && <div className={`${v.banner} ${v.bannerErr}`} role="alert">{problem}</div>}
        <div className={`${v.submitBar} ${v.submitBarEnd}`}>
          <Link className={v.secondary} href={editing ? `/hiring/${candidateId}` : '/hiring'}>Cancel</Link>
          <button type="button" className={v.primary} disabled={busy || !!savedButFiles} onClick={() => void save()}>
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Add candidate'}
          </button>
        </div>
      </div>
    </HiringLayout>
  )
}
