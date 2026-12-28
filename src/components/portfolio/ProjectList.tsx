'use client'

import { useRef } from 'react'
import { useRouter } from 'next/navigation'
import { AppLink } from '@/components/ui/AppLink'
import { useListUrlState } from '@/hooks/useListUrlState'
import { textParam } from '@/lib/listState'
import {
  CATEGORIES, CLIENT_ALLOWS, cityOptions, coverOf, filterProjects, labelOf, metaLine,
} from '@/lib/portfolio/portfolio'
import { PortfolioLayout } from './PortfolioLayout'
import ProjectForm from './ProjectForm'
import { usePortfolio, useProjects, useRefresh } from './data'
import styles from './portfolio.module.css'

const PARAMS = { q: textParam(), city: textParam(), category: textParam(), year: textParam(), showcase: textParam(), website: textParam() }

export default function ProjectList() {
  const { supabase, profile, canCreate, signOut } = usePortfolio()
  const { data, error, isPending } = useProjects(supabase)
  const { state: filters, setState } = useListUrlState(PARAMS, { shallow: true })
  const refresh = useRefresh()
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)

  const all = data?.projects ?? []
  const shown = filterProjects(all, filters)
  const years = [...new Set(all.map(p => p.year).filter(Boolean))].sort((a, b) => b! - a!)

  return (
    <PortfolioLayout
      profile={profile} onSignOut={signOut} title="Portfolio" subtitle="Projects you can filter and show"
      actions={canCreate && <button className="boe-btn boe-btn-primary" onClick={() => dialog.current?.showModal()}>Add project</button>}
    >
      <div className={styles.filters}>
        <input className="boe-input" type="search" aria-label="Search" placeholder="Search name, city or order number"
          value={filters.q} onChange={e => setState({ q: e.target.value })} />
        <select className="boe-input" aria-label="City" value={filters.city} onChange={e => setState({ city: e.target.value })}>
          <option value="">All cities</option>
          {cityOptions(all).map(c => <option key={c}>{c}</option>)}
        </select>
        <select className="boe-input" aria-label="Category" value={filters.category} onChange={e => setState({ category: e.target.value })}>
          <option value="">All categories</option>
          {CATEGORIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="boe-input" aria-label="Year" value={filters.year} onChange={e => setState({ year: e.target.value })}>
          <option value="">All years</option>
          {years.map(y => <option key={y} value={String(y)}>{y}</option>)}
        </select>
        <label className={styles.check}>
          <input type="checkbox" checked={!!filters.showcase} onChange={e => setState({ showcase: e.target.checked ? '1' : '' })} />
          Important only
        </label>
        <select className="boe-input" aria-label="Website" value={filters.website} onChange={e => setState({ website: e.target.value })}>
          <option value="">Website: all</option>
          <option value="yes">On website</option>
          <option value="no">Not on website</option>
        </select>
        {data && <span className={styles.count} aria-live="polite">{shown.length} of {all.length} projects</span>}
      </div>

      {error && <div className={styles.error} role="alert">The projects could not be loaded. Reload the page. ({error.message})</div>}
      {isPending && <div className={styles.meta}>Loading projects…</div>}
      {data && !shown.length && (
        <div className={styles.meta}>{all.length ? 'No project matches. Clear a filter.' : 'No projects yet. Add your first one; only the name is needed.'}</div>
      )}

      <div className={styles.grid}>
        {shown.map(p => {
          const cover = coverOf(p)
          return (
            <AppLink key={p.id} href={`/portfolio/${p.id}`} className={styles.card}>
              <div className={styles.pic}>
                {cover && data?.urls[cover.path]
                  // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not an optimiser host
                  ? <img src={data.urls[cover.path]} alt={p.name} loading="lazy" />
                  : 'No photo yet'}
                {p.showcase && <span className={styles.star}>★ Important</span>}
              </div>
              <div className={styles.body}>
                <div className={styles.name}>{p.name}</div>
                <div className={styles.meta}>{metaLine(p)}</div>
                <span className={`${styles.badge} ${styles[p.client_allows]}`}>{labelOf(CLIENT_ALLOWS, p.client_allows)}</span>
                {p.on_website && <span className={`${styles.badge} ${styles.web}`}>On website</span>}
              </div>
            </AppLink>
          )
        })}
      </div>

      <dialog ref={dialog} className={styles.dialog} aria-label="Add project">
        <div className={styles.heading}>Add project</div>
        <ProjectForm
          submitLabel="Add project"
          onCancel={() => dialog.current?.close()}
          onSave={async row => {
            const { data: added, error: failed } = await supabase.from('portfolio_projects').insert(row).select('id').single()
            if (failed) throw new Error(failed.message)
            await refresh()
            router.push(`/portfolio/${added.id}`) // straight to its photos
          }}
        />
      </dialog>
    </PortfolioLayout>
  )
}
