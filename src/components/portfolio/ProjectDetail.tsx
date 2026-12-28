'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { AppLink } from '@/components/ui/AppLink'
import { metaLine, type Photo } from '@/lib/portfolio/portfolio'
import { PortfolioLayout } from './PortfolioLayout'
import ProjectForm from './ProjectForm'
import { addPhoto, removePhoto, usePortfolio, useProject, useRefresh } from './data'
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
  const project = data?.project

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
    for (const file of files) await addPhoto(supabase, id, kind, file)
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
                        {canEdit && (
                          <button className="boe-btn boe-btn-secondary" disabled={!!busy}
                            onClick={() => { if (window.confirm('Remove this photo? It cannot be undone.')) run('remove', () => removePhoto(supabase, photo)) }}>
                            Remove
                          </button>
                        )}
                      </div>
                    ))}
                  {(canCreate || canEdit) && (
                    <label className={`${styles.pic} ${styles.add}`}>
                      {busy === kind ? 'Uploading…' : '+ Add photos'}
                      <input type="file" accept="image/*" multiple disabled={!!busy}
                        onChange={e => { const files = [...e.target.files ?? []]; e.target.value = ''; upload(kind, files) }} />
                    </label>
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
