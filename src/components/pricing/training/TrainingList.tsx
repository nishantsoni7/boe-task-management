'use client'

// Pricing > Training: every training case and where it stands. Submitting is what makes a case count; anyone who
// may teach can change any case later, and it then waits to be resubmitted (20270724000000).

import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus, Upload } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { createClient } from '@/lib/supabase/client'
import { formatINR } from '@/lib/currency'
import { shortDate, statusLabel } from '@/lib/pricing/training/doc'
import { fetchAccess, fetchCases, photoUrl, trainingKeys, type CaseRow, type TrainingError } from '@/lib/pricing/training/api'
import { PartsReview } from './PartsReview'
import { Questions } from './Questions'
import { TaughtTwice } from './TaughtTwice'
import t from './training.module.css'

type Filter = 'all' | 'draft' | 'changed' | 'submitted'

export function TrainingList() {
  const supabase = useMemo(() => createClient(), [])
  const [filter, setFilter] = useState<Filter>('all')
  const access = useQuery({ queryKey: trainingKeys.access, queryFn: () => fetchAccess(supabase), retry: false })
  const list = useQuery({ queryKey: trainingKeys.list, queryFn: () => fetchCases(supabase), enabled: access.isSuccess, retry: false })
  const a = access.data
  const rows = useMemo(() => list.data ?? [], [list.data])

  const is: Record<Filter, (c: CaseRow) => boolean> = {
    all: () => true,
    draft: c => c.status === 'draft' && c.submit_count === 0,
    changed: c => c.status === 'draft' && c.submit_count > 0,
    submitted: c => c.status === 'submitted',
  }
  const FILTERS: [Filter, string][] = [['all', 'All'], ['draft', 'Saved, not submitted'], ['changed', 'Changed, not resubmitted'], ['submitted', 'Submitted']]
  const shown = rows.filter(is[filter])
  const err = (access.error ?? list.error) as TrainingError | null

  return (
    <div className={t.wrap}>
      <div className={t.head}>
        <div>
          <h1 className={t.h1}>Training</h1>
          <p className={t.sub}>Teach the price of one product at a time. A case counts once it is submitted, and can be changed and resubmitted at any time.</p>
        </div>
        {a?.create && <div className={t.row}>
          {a.admin && <Link href="/pricing/training/questions" className="boe-btn boe-btn-secondary">Questions</Link>}
          <Link href="/pricing/training/upload" className="boe-btn boe-btn-secondary"><Upload size={16} aria-hidden /> Upload workings</Link>
          <Link href="/pricing/training/new" className="boe-btn boe-btn-primary"><Plus size={16} aria-hidden /> New case</Link>
        </div>}
      </div>

      {err && <div className={`boe-callout ${err.kind === 'not_set_up' ? 'boe-callout-warning' : 'boe-callout-error'}`} role="alert">{err.message}</div>}
      {a && !a.create && <div className="boe-callout boe-callout-info">You can read the cases. To teach or change them, ask an admin for Create on Pricing.</div>}

      {a?.create && <PartsReview />}
      {a?.create && <Questions />}
      {a?.admin && <TaughtTwice rows={rows} />}

      {list.isSuccess && <>
        <div className={t.chips} role="group" aria-label="Filter cases">
          {FILTERS.map(([k, label]) => (
            <button key={k} type="button" className={t.chip} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} {rows.filter(is[k]).length}</button>
          ))}
        </div>
        {rows.length === 0 ? (
          <div className="boe-empty">
            <div className="boe-empty-title">No cases yet</div>
            <p>Start with a photo of a product. You list what its price is made of, then submit it.</p>
            {a?.create && <Link href="/pricing/training/new" className="boe-btn boe-btn-primary">Teach the first product</Link>}
          </div>
        ) : shown.length === 0 ? (
          <div className="boe-empty"><div className="boe-empty-title">Nothing here</div><p>No case matches this filter.</p></div>
        ) : (
          <div className={`boe-table-wrap ${t.scroll}`}>
            <table className="boe-table">
              <thead><tr><th>Product</th><th>Taught by</th><th>Updated</th><th className="num">Elements</th><th className="num">Total</th><th>Status</th></tr></thead>
              <tbody>
                {shown.map(c => (
                  <tr key={c.id}>
                    <td>
                      <div className={t.nameCell}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- a stored product photo, shown as it is */}
                        {c.image_path ? <img className={t.thumbLg} src={photoUrl(supabase, c.image_path)} alt="" loading="lazy" /> : <span className={t.thumbLg} aria-hidden />}
                        <div style={{ minWidth: 0 }}>
                          <Link href={`/pricing/training/${c.id}`} className={t.name}>{c.name}</Link>
                          <div className={t.muted}>#{c.case_no}{c.variant ? ` · ${c.variant}` : ''}</div>
                        </div>
                      </div>
                    </td>
                    <td>{c.created_by === a?.uid ? 'You' : c.created_by_name ?? '—'}</td>
                    <td className={t.muted}>{shortDate(c.updated_at)}</td>
                    <td className="num">{c.line_count}</td>
                    <td className="num"><b>{formatINR(Number(c.total))}</b></td>
                    <td><span className={`boe-badge ${statusLabel(c).badge}`}>{statusLabel(c).label}</span>{c.submitted_at && <div className={t.muted}>{shortDate(c.submitted_at)}</div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </>}
    </div>
  )
}
