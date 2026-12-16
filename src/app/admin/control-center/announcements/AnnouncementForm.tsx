'use client'

import { useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  MeetingModal, MeetingField, MeetingModalActions, MeetingModalError,
} from '@/components/meetings/MeetingModal'
import { ChosenFileThumb, ViewLargeButton } from '@/components/ui/ChosenFilePreview'
import { ModuleMemberPicker, type PickableMember } from '../ModuleMemberPicker'
import {
  ANNOUNCEMENT_BUCKET, ANNOUNCEMENT_FILE_ACCEPT, ANNOUNCEMENT_LIMITS, ANNOUNCEMENT_MAX_FILES, announcementErrorMessage,
  announcementFileType, announcementSummaryFromBody, buildAnnouncementFilePath, defaultAnnouncementWindow, formatFileSize,
  validateAnnouncementDraft, validateAnnouncementFile, type AdminAnnouncement, type AnnouncementAttachment,
} from '@/lib/announcements'

// Create or edit one announcement. A form modal, so it follows the Form Modal
// Dismissal Rule through the shared Meetings modal shell: a backdrop click does
// nothing, and a failed save keeps every value.
//
// THE WRITE ORDER, and why:
//   1. upload each newly chosen file (up to 10 in all) under {id}/ — storage
//      lets only an admin do this;
//   2. call create/update_announcement with the whole list (kept + new, in
//      order), which refuses a path naming no object;
//   3. on failure, remove the just-uploaded files (unclaimed objects, which the
//      delete policy allows); on success, remove the old files no longer listed.
// The database re-checks admin in step 2; this screen being admin-only is the
// UI half.
export function AnnouncementForm({
  existing, members, onClose, onSaved,
}: {
  existing: AdminAnnouncement | null
  members: PickableMember[]
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const initialWindow = useMemo(() => defaultAnnouncementWindow(), [])
  const [title, setTitle]       = useState(existing?.title ?? '')
  const [body, setBody]         = useState(existing?.body ?? '')
  const [startsOn, setStartsOn] = useState(existing?.starts_on ?? initialWindow.startsOn)
  const [endsOn, setEndsOn]     = useState(existing?.ends_on ?? initialWindow.endsOn)
  const [recipientIds, setRecipientIds] = useState<string[]>(
    existing?.announcement_recipients.map(r => r.user_id) ?? [])
  // Files already saved that stay attached, in their order; then the newly chosen ones.
  const [kept, setKept] = useState<AnnouncementAttachment[]>(() =>
    [...(existing?.announcement_attachments ?? [])].sort((a, b) => a.position - b.position)
      .map(({ path, name, size }) => ({ path, name, size })))
  const [files, setFiles] = useState<File[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const fileCount = kept.length + files.length

  const toggle = (id: string) =>
    setRecipientIds(ids => (ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]))

  const onPickFiles = (list: FileList | null) => {
    const picked = Array.from(list ?? [])
    if (fileRef.current) fileRef.current.value = ''  // so the same file can be chosen again
    const problems: string[] = []
    const ok = picked.filter(f => {
      const problem = validateAnnouncementFile(f)
      if (problem) problems.push(problem)
      return !problem
    })
    const room = Math.max(ANNOUNCEMENT_MAX_FILES - fileCount, 0)
    if (ok.length > room) problems.push(`Up to ${ANNOUNCEMENT_MAX_FILES} files; ${ok.length - room} not added.`)
    setFiles(fs => [...fs, ...ok.slice(0, room)])
    setError(problems.length ? problems.join(' ') : null)
  }

  const save = async () => {
    if (saving) return
    const draftError = validateAnnouncementDraft(
      { title, body, startsOn, endsOn, recipientIds },
      undefined,
      { allowPastEnd: !!existing },
    )
    if (draftError) { setError(draftError); return }

    setSaving(true)
    setError(null)
    const supabase = createClient()
    const id = existing?.id ?? crypto.randomUUID()
    const uploaded: AnnouncementAttachment[] = []

    try {
      for (const f of files) {
        const contentType = announcementFileType(f)!  // onPickFiles only keeps files that have one
        const newPath = buildAnnouncementFilePath(id, { name: f.name, type: contentType })
        const { error: upErr } = await supabase.storage
          .from(ANNOUNCEMENT_BUCKET)
          .upload(newPath, f, { contentType, upsert: false })
        if (upErr) throw new Error(`ANNOUNCEMENT_UPLOAD: ${f.name} could not be uploaded. Please try again.`)
        uploaded.push({ path: newPath, name: f.name, size: f.size })
      }

      const { error: rpcErr } = await supabase.rpc(existing ? 'update_announcement' : 'create_announcement', {
        p_id: id,
        p_title: title.trim(),
        p_summary: announcementSummaryFromBody(body),
        p_body: body.trim(),
        p_starts_on: startsOn,
        p_ends_on: endsOn,
        p_recipient_ids: recipientIds,
        p_attachments: [...kept, ...uploaded],
      })
      if (rpcErr) throw rpcErr

      // Files the announcement no longer names may go.
      const keptPaths = new Set(kept.map(k => k.path))
      const gone = (existing?.announcement_attachments ?? []).map(a => a.path).filter(p => !keptPaths.has(p))
      if (gone.length) await supabase.storage.from(ANNOUNCEMENT_BUCKET).remove(gone)
      onSaved(existing ? 'Announcement updated.' : 'Announcement published.')
    } catch (e) {
      if (uploaded.length) await supabase.storage.from(ANNOUNCEMENT_BUCKET).remove(uploaded.map(u => u.path))
      setError(announcementErrorMessage(e))
      setSaving(false)
    }
  }

  const activeCount = members.length

  return (
    <MeetingModal
      title={existing ? 'Edit announcement' : 'New announcement'}
      subtitle="Only the people you choose will see it, from the start date to the end date (India time, inclusive)."
      onClose={onClose}
      width={620}
    >
      <MeetingField label="Title">
        <input className="boe-input" value={title} maxLength={ANNOUNCEMENT_LIMITS.title}
          onChange={e => setTitle(e.target.value)} placeholder="e.g. Exhibition staff guidelines" />
      </MeetingField>

      <MeetingField label="Full text">
        <textarea className="boe-input" value={body} rows={7} maxLength={ANNOUNCEMENT_LIMITS.body}
          onChange={e => setBody(e.target.value)} style={{ resize: 'vertical', minHeight: 120 }} />
      </MeetingField>

      <MeetingField label="Attachments" optional group
        hint={`Up to ${ANNOUNCEMENT_MAX_FILES} files: PDF, Word, Excel, PowerPoint or pictures (JPG, PNG, WebP), each up to 10 MB.`}>
        {fileCount > 0 && (
          <ul className="boe-announce-form-files">
            {kept.map(k => (
              <li key={k.path} className="boe-announce-form-file">
                <span>{k.name} · {formatFileSize(k.size)}</span>
                <button type="button" className="boe-btn boe-btn-ghost"
                  onClick={() => setKept(ks => ks.filter(x => x.path !== k.path))}>Remove</button>
              </li>
            ))}
            {files.map((f, i) => (
              <li key={`new-${i}-${f.name}`} className="boe-announce-form-file">
                <ChosenFileThumb file={f} fallback={null} />
                <span>{f.name} · {formatFileSize(f.size)}</span>
                <ViewLargeButton file={f} />
                <button type="button" className="boe-btn boe-btn-ghost"
                  onClick={() => setFiles(fs => fs.filter((_, j) => j !== i))}>Remove</button>
              </li>
            ))}
          </ul>
        )}
        {fileCount < ANNOUNCEMENT_MAX_FILES && (
          <button type="button" className="boe-btn boe-btn-ghost" style={{ alignSelf: 'flex-start' }}
            onClick={() => fileRef.current?.click()}>{fileCount > 0 ? 'Add files…' : 'Choose files…'}</button>
        )}
        <input ref={fileRef} type="file" multiple hidden aria-label="Attachments" accept={ANNOUNCEMENT_FILE_ACCEPT}
          onChange={e => onPickFiles(e.target.files)} />
      </MeetingField>

      <div className="boe-announce-form-dates">
        <MeetingField label="Start date">
          <input className="boe-input" type="date" value={startsOn} onChange={e => setStartsOn(e.target.value)} />
        </MeetingField>
        <MeetingField label="End date" hint="Last day it shows, inclusive.">
          <input className="boe-input" type="date" value={endsOn} min={startsOn} onChange={e => setEndsOn(e.target.value)} />
        </MeetingField>
      </div>

      <div role="group" aria-label="Recipients">
        <ModuleMemberPicker
          members={members}
          selectedIds={recipientIds}
          onToggle={toggle}
          onRemove={id => setRecipientIds(ids => ids.filter(x => x !== id))}
          label="Show to"
          describeSelection={n => (n === 0
            ? 'Nobody selected yet. Only the people you choose will see this announcement.'
            : `Only ${n === 1 ? 'this person' : `these ${n} people`} will see it. Nobody else can open it or its attachment.`)}
        />
        <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          <button type="button" className="boe-btn boe-btn-ghost" style={{ fontSize: 12, padding: '4px 10px' }}
            onClick={() => setRecipientIds(members.map(m => m.id))}>
            Select all active employees ({activeCount})
          </button>
          {recipientIds.length > 0 && (
            <button type="button" className="boe-btn boe-btn-ghost" style={{ fontSize: 12, padding: '4px 10px' }}
              onClick={() => setRecipientIds([])}>Clear</button>
          )}
        </div>
      </div>

      {error && <MeetingModalError message={error} />}

      <MeetingModalActions
        onClose={onClose}
        onSave={save}
        saving={saving}
        saveLabel={existing ? 'Save changes' : `Publish to ${recipientIds.length} ${recipientIds.length === 1 ? 'person' : 'people'}`}
      />
    </MeetingModal>
  )
}
