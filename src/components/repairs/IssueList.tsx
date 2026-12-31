'use client'

import { Plus } from 'lucide-react'
import { AppLink } from '@/components/ui/AppLink'
import { useListUrlState } from '@/hooks/useListUrlState'
import { istDateOf, istToday } from '@/lib/istDate'
import { enumParam, textParam } from '@/lib/listState'
import { STATUS, isLate, issueTitle, listIssues, openFor, type Issue, type Tab } from '@/lib/repairs/repairs'
import { formatShortDate } from '@/lib/ui'
import { RepairsLayout } from './RepairsLayout'
import { Picture } from './parts'
import { useIssues, useRepairs, useWaiting } from './data'
import styles from './repairs.module.css'

const TABS: [Tab, string][] = [['open', 'Open'], ['mine', 'Waiting on you'], ['resolved', 'Resolved']]
const PARAMS = { tab: enumParam(['open', 'mine', 'resolved'] as const, 'open'), q: textParam() }

export default function IssueList() {
  const { supabase, profile, canReport, signOut } = useRepairs()
  const { state, setState } = useListUrlState(PARAMS, { shallow: true })
  const { data: issues, error, isPending, urls } = useIssues(supabase)
  const waits = useWaiting(supabase)
  const waiting = new Map((waits.data ?? []).map(w => [w.id, w]))
  const today = istToday()
  const all = issues ?? []
  const shown = listIssues(all, new Set(waiting.keys()), state.tab, state.q)

  const note = (i: Issue) => {
    const w = waiting.get(i.id)
    if (w?.why === 'asked') return <strong>{w.who} asks you</strong>
    if (i.status === 'to_plan') return i.approval_due ? 'Plan was rejected' : null
    if (i.status !== 'repair' || !i.finish_by) return null
    return isLate(i, today)
      ? <span className={styles.late}>Was due {formatShortDate(i.finish_by)}</span>
      : `Finish by ${formatShortDate(i.finish_by)}`
  }

  return (
    <RepairsLayout supabase={supabase} canReport={canReport} profile={profile} onSignOut={signOut}
      title="Repair issues" subtitle="Problems reported after delivery"
      actions={canReport && <AppLink className="boe-btn boe-btn-primary" href="/repairs/new"><Plus size={18} aria-hidden="true" />Report an issue</AppLink>}
    >
      <div className={styles.tools}>
        <div className={styles.tabs} role="group" aria-label="Which issues">
          {TABS.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={state.tab === key} onClick={() => setState({ tab: key })}>
              {label} {issues && listIssues(all, new Set(waiting.keys()), key, '').length}
            </button>
          ))}
        </div>
        <input className="boe-input" type="search" aria-label="Search issues" placeholder="Search order, product, project or city"
          value={state.q} onChange={e => setState({ q: e.target.value })} />
      </div>

      {error && <div className={styles.error} role="alert">The issues could not be loaded. Reload the page. ({error.message})</div>}
      {waits.error && <div className={styles.error} role="alert">What waits on you could not be read. Reload the page.</div>}
      {isPending && <div className={styles.muted}>Loading issues…</div>}
      {issues && !shown.length && (
        <div className={`${styles.panel} ${styles.empty}`}>
          {state.q ? 'No issue matches your search.' : state.tab === 'mine' ? 'Nothing is waiting on you.' : state.tab === 'resolved' ? 'Nothing resolved yet.' : 'No open issue.'}
        </div>
      )}

      {!!shown.length && (
        <ul className={`${styles.panel} ${styles.list}`}>
          {shown.map(i => (
            <li key={i.id}>
              <AppLink href={`/repairs/${i.id}`} className={styles.row}>
                <Picture url={urls[i.id]} />
                <div className={styles.what}>
                  <b>{issueTitle(i)}</b>
                  <div className={styles.muted}>{i.product_name}</div>
                </div>
                <div className={styles.problem}>{i.problem}</div>
                <div className={styles.where}>{i.project}<div className={styles.muted}>{i.city}</div></div>
                <div className={styles.state}>
                  <span className={`boe-badge ${STATUS[i.status].badge}`}>{STATUS[i.status].label}</span>
                  <div className={styles.muted}>{note(i)}</div>
                </div>
                <div className={`${styles.muted} ${styles.age}`}>
                  {i.status === 'resolved' && i.resolved_at ? formatShortDate(i.resolved_at) : openFor(i.created_at, today, istDateOf)}
                  <div>Issue {i.number}</div>
                </div>
              </AppLink>
            </li>
          ))}
        </ul>
      )}
    </RepairsLayout>
  )
}
