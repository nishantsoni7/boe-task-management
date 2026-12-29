'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { AppLink } from '@/components/ui/AppLink'
import { metaLine, type Photo } from '@/lib/portfolio/portfolio'
import { PortfolioLayout } from './PortfolioLayout'
import ProjectForm from './ProjectForm'
import { DropZone } from './photos'
import { addPhotos, removePhotos, usePortfolio, useProject, useRefresh } from './data'
import styles from './portfolio.module.css'

const KINDS = [['site', 'Site photos'], ['factory', 'Factory and product photos']] as const

export default function ProjectDetail({ id }: { id: string }) {
  const { supabase, profile, canCreate, canEdit, signOut } = usePortfolio()
  const { data, error, isPending } = useProject(supabase, id)
  const refresh = useRefresh()
  const router = useRouter()
  const [busy, setBusy] = useState('')
  const [problem, setProblem] = useState('')
  const [saved, setSaved] = useState(false)
  const [picked, setPicked] = useState<Set<string> | null>(null) // null: not selecting
  const [progress, setProgress] = useState('')
  const project = data?.project

  const chosen = project?.portfolio_photos.filter(p => picked?.has(p.id)) ?? []

  async function run(label: string, work: () => Promise<void>) {
    setBusy(label)
    setProblem('')
    try { await work() } catch (err) {
      setProblem(err instanceof Error ? err.message : 'Something went wrong.')
    } finally {
      await refresh()
      setBusy('')
    }
  }

  const upload = (kind: Photo['kind'], files: File[]) => run(kind, async () => {
    const failed = await addPhotos(supabase, id, kind, files, setProgress)
    if (failed.length) setProblem(failed.join(' '))
  })

  const toggle = (photoId: string) => setPicked(was => {
    const next = new Set(was)
    if (!next.delete(photoId)) next.add(photoId)
    return next
  })

  return (
    <PortfolioLayout profile={profile} onSignOut={signOut} title={project?.name ?? 'Project'} subtitle={project ? metaLine(project) : undefined}>
      <p><AppLink href="/portfolio" className="boe-btn boe-btn-text">← All projects</AppLink></p>
      {error && <div className={styles.error} role="alert">The project could not be loaded. Reload the page. ({error.message})</div>}
      {problem && <div className={styles.error} role="alert">{problem}</div>}
      {isPending && <div className={styles.meta}>Loading…</div>}
      {data && !project && <div className={styles.meta}>This project is not in the portfolio.</div>}

      {project && (
        <div className={styles.detail}>
          <div className={styles.panel}>
            {canEdit && !!project.portfolio_photos.length && (
              <div className={styles.bulk}>
                {!picked
                  ? <button className="boe-btn boe-btn-secondary" onClick={() => setPicked(new Set())}>Select photos</button>
                  : <>
                      <strong>{chosen.length} selected</strong>
                      <button className="boe-btn boe-btn-secondary" onClick={() => setPicked(new Set(project.portfolio_photos.map(x => x.id)))}>Select all</button>
                      <button className="boe-btn boe-btn-secondary" disabled={!!busy || !chosen.length}
                        onClick={() => {
                          if (!window.confirm(`Remove ${chosen.length} photos? It cannot be undone.`)) return
                          run('remove', async () => { await removePhotos(supabase, chosen); setPicked(null) })
                        }}>
                        Remove selected
                      </button>
                      <button className="boe-btn boe-btn-text" onClick={() => setPicked(null)}>Done</button>
                    </>}
              </div>
            )}
            {KINDS.map(([kind, title]) => (
              <section key={kind}>
                <h2 className={styles.heading}>{title}</h2>
                <div className={styles.photos}>
                  {project.portfolio_photos.filter(p => p.kind === kind)
                    .sort((a, b) => a.created_at.localeCompare(b.created_at))
                    .map(photo => (
                      <div key={photo.id} className={styles.pic}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link */}
                        <img src={data!.urls[photo.path]} alt={`${title}: ${project.name}`} loading="lazy" />
                        {canEdit && (picked
                          ? <label className={`${styles.tick} ${picked.has(photo.id) ? styles.selected : ''}`}>
                              <input type="checkbox" aria-label="Select photo" checked={picked.has(photo.id)} onChange={() => toggle(photo.id)} />
                            </label>
                          : <button className="boe-btn boe-btn-secondary" disabled={!!busy}
                              onClick={() => { if (window.confirm('Remove this photo? It cannot be undone.')) run('remove', () => removePhotos(supabase, [photo])) }}>
                              Remove
                            </button>
                        )}
                      </div>
                    ))}
                  {(canCreate || canEdit) && (
                    <DropZone className={styles.pic} disabled={!!busy} onFiles={files => upload(kind, files)}
                      label={busy === kind ? progress || 'Uploading…' : '+ Drag photos here, or click'} />
                  )}
                </div>
              </section>
            ))}
          </div>

          <div className={styles.panel}>
            <h2 className={styles.heading}>Details</h2>
            {/* A fieldset switches the whole form off for someone who may only look. */}
            <fieldset disabled={!canEdit} style={{ border: 0, padding: 0, margin: 0 }}>
              <ProjectForm
                project={project}
                submitLabel="Save"
                onSave={async row => {
                  setSaved(false)
                  const { error: failed } = await supabase.from('portfolio_projects').update(row).eq('id', id)
                  if (failed) throw new Error(failed.message)
                  await refresh()
                  setSaved(true)
                }}
              />
            </fieldset>
            {saved && <div className={styles.meta} role="status">Saved.</div>}
            {canEdit && (
              <button className="boe-btn boe-btn-text" style={{ marginTop: 12 }} disabled={!!busy}
                onClick={async () => {
                  if (!window.confirm(`Remove "${project.name}" from the portfolio?`)) return
                  const { error: failed } = await supabase.from('portfolio_projects')
                    .update({ removed_at: new Date().toISOString() }).eq('id', id)
                  if (failed) { setProblem(failed.message); return }
                  await refresh()
                  router.push('/portfolio')
                }}>
                Remove from portfolio
              </button>
            )}
          </div>
        </div>
      )}
    </PortfolioLayout>
  )
}
