'use client'

import { useEffect, useRef } from 'react'
import { useParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, Download, FileText, ExternalLink } from 'lucide-react'
import { PageBackButton } from '@/components/layout/PageBackButton'
import { createClient } from '@/lib/supabase/client'
import { AnnouncementsShell } from '../AnnouncementsShell'
import {
  useMyAnnouncements, useAcknowledgeAnnouncement, signAnnouncementFile,
} from '@/hooks/queries/useAnnouncements'
import {
  ANNOUNCEMENT_FILE_URL_TTL_SECONDS, announcementErrorMessage, announcementFileKind, formatAnnouncementDate, formatFileSize,
  type AnnouncementAttachment,
} from '@/lib/announcements'

type Shown = {
  id: string
  title: string
  body: string
  starts_on: string
  ends_on: string
  attachments: AnnouncementAttachment[]
  read_at: string | null
  /** False for an admin previewing an announcement they are not a recipient of. */
  recipient: boolean
}

export default function AnnouncementDetailPage() {
  const { id } = useParams<{ id: string }>()
  return (
    <AnnouncementsShell title="Announcement">
      {({ userId, isAdmin }) => <AnnouncementDetail id={id} userId={userId} isAdmin={isAdmin} />}
    </AnnouncementsShell>
  )
}

function AnnouncementDetail({ id, userId, isAdmin }: { id: string; userId: string; isAdmin: boolean }) {
  const mine = useMyAnnouncements(userId)
  const own = mine.data?.find(a => a.id === id)

  // An administrator may open any announcement (from Control Center) without
  // being one of its recipients. RLS returns the row to admins only; for
  // anybody else a missing row means "not active for you".
  const preview = useQuery({
    queryKey: ['announcements', 'admin-preview', id],
    enabled: isAdmin && mine.isSuccess && !own,
    queryFn: async () => {
      const { data, error } = await createClient()
        .from('announcements')
        .select('id, title, body, starts_on, ends_on, announcement_attachments(path, name, size, position)')
        .eq('id', id)
        .maybeSingle()
      if (error) throw error
      if (!data) return null
      const { announcement_attachments: rows, ...rest } = data
      return { ...rest, attachments: [...rows].sort((a, b) => a.position - b.position) }
    },
  })

  const shown: Shown | null = own
    ? { ...own, recipient: true }
    : preview.data ? { ...preview.data, read_at: null, recipient: false } : null
  const files = shown?.attachments ?? []

  // One signed link per file; a file that cannot be signed shows its own message, the rest still open.
  const links = useQuery({
    queryKey: ['announcements', 'files', files.map(f => f.path)],
    enabled: files.length > 0,
    queryFn: async () => Object.fromEntries(await Promise.all(files.map(async f => [
      f.path,
      await signAnnouncementFile(f.path, ANNOUNCEMENT_FILE_URL_TTL_SECONDS,
        announcementFileKind(f.path) === 'download' ? f.name : undefined).catch(() => null),
    ] as const))),
    // Re-sign before the links expire, so a page left open still opens.
    staleTime: (ANNOUNCEMENT_FILE_URL_TTL_SECONDS - 60) * 1000,
    refetchInterval: (ANNOUNCEMENT_FILE_URL_TTL_SECONDS - 60) * 1000,
  })
  const pending = (what: string) => (links.isPending ? 'Preparing…' : `The ${what} could not be opened.`)

  // Opening the page marks it read and records one view (owner, 2026-12-14: the read button
  // is gone). Once per opening: the ref survives the list refetch that follows and StrictMode's re-run.
  const ack = useAcknowledgeAnnouncement(userId)
  const recorded = useRef<string | null>(null)
  const { mutate } = ack
  useEffect(() => {
    if (!own || recorded.current === own.id) return
    recorded.current = own.id
    mutate(own.id)
  }, [own, mutate])

  const loading = mine.isPending || (isAdmin && !own && preview.isPending && preview.fetchStatus !== 'idle')
  if (loading) return <p className="boe-announce-muted">Loading…</p>

  if (!shown) {
    return (
      <div className="boe-announce-page">
        <BackLink />
        <p className="boe-announce-empty">
          This announcement is not available. It may have ended, or it was not addressed to you.
        </p>
      </div>
    )
  }

  return (
    <article className="boe-announce-page boe-announce-detail">
      <BackLink />

      <header className="boe-announce-detail-head">
        <h2 className="boe-announce-detail-title">{shown.title}</h2>
        <p className="boe-announce-card-meta">
          Active {formatAnnouncementDate(shown.starts_on)} – {formatAnnouncementDate(shown.ends_on)}
        </p>
      </header>

      <div className="boe-announce-detail-body">{shown.body}</div>

      {files.length > 0 && (
        <section className="boe-announce-pdf" aria-label="Attached files">
          {files.map(f => {
            const url = links.data?.[f.path] ?? null
            const kind = announcementFileKind(f.path)
            if (kind === 'picture') {
              return url ? (
                <a key={f.path} href={url} target="_blank" rel="noopener noreferrer" title="Open the picture full size">
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from a private bucket */}
                  <img className="boe-announce-picture" src={url} alt={f.name} />
                </a>
              ) : (
                <span key={f.path} className="boe-announce-muted">{pending('picture')}</span>
              )
            }
            return (
              <div key={f.path} className="boe-announce-pdf-row">
                <FileText size={18} aria-hidden="true" />
                <span className="boe-announce-pdf-name">
                  {f.name}<span className="boe-announce-muted"> · {formatFileSize(f.size)}</span>
                </span>
                {!url ? (
                  <span className="boe-announce-muted">{pending('file')}</span>
                ) : kind === 'pdf' ? (
                  <a className="boe-announce-btn" href={url} target="_blank" rel="noopener noreferrer">
                    Open <ExternalLink size={14} aria-hidden="true" />
                  </a>
                ) : (
                  // The signed link carries the file's own name, so it saves as that name.
                  <a className="boe-announce-btn" href={url}>
                    Download <Download size={14} aria-hidden="true" />
                  </a>
                )}
              </div>
            )
          })}
        </section>
      )}

      <footer className="boe-announce-ack">
        {!shown.recipient ? (
          <p className="boe-announce-muted">Admin preview — you are not one of this announcement&apos;s recipients.</p>
        ) : ack.isError ? (
          <p className="boe-announce-error" role="alert">
            This could not be marked as read. {announcementErrorMessage(ack.error)}
          </p>
        ) : shown.read_at ? (
          <p className="boe-announce-ack-done">
            <CheckCircle2 size={16} aria-hidden="true" />
            Read on {new Date(shown.read_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}.
          </p>
        ) : null}
      </footer>
    </article>
  )
}

// This page has no module header of its own, so it carries the app's one Back button itself.
function BackLink() {
  return <div style={{ marginBottom: 12 }}><PageBackButton /></div>
}
