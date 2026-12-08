'use client'

// The review passbook: one line per review with the dates that decide it and where its credit went.
//
//   ReviewPassbook      the employee's own, on My Reviews
//   ReviewMonthReport   the reviewer's month table on Reports: one row per person, tap a name for their lines
//
// Both read customer_review_passbook() (20271001000000), which decides who may see whom; the logic is in
// src/lib/customerReviews/passbook.ts.

import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { SupabaseClient } from '@supabase/supabase-js'
import { colors } from '@/lib/tokens'
import { formatCredits, reviewMonthLabel } from '@/lib/boeCredits/ledger'
import { CUSTOM_REVIEW_TYPE_LABELS, customSubmissionErrorMessage, formatSubmissionDay, submissionStatusMeta } from '@/lib/customerReviews/customSubmissions'
import {
  MONTH_BASIS_LABELS,
  creditTrails,
  monthOptions,
  monthTable,
  parsePassbook,
  passbookDay,
  passbookLines,
  type MonthBasis,
  type MonthRow,
  type Passbook,
  type PassbookLine,
} from '@/lib/customerReviews/passbook'
import { ReviewBadge } from './ReviewPieces'
import { ReviewSheet } from './ReviewSheet'
import styles from './passbook.module.css'

const DELETED_META = { label: 'Deleted', bg: '#F1EFEC', color: '#4C5352', border: 'rgba(76,83,82,0.30)' }

async function fetchPassbook(supabase: SupabaseClient, employee: string | null): Promise<Passbook> {
  const { data, error } = await supabase.rpc('customer_review_passbook', { p_employee: employee })
  if (error) throw new Error(customSubmissionErrorMessage(error.message, 'The passbook could not be loaded.'))
  const pb = parsePassbook(data)
  if (!pb) throw new Error('The passbook came back in a shape this screen does not understand.')
  return pb
}

const card: React.CSSProperties = {
  padding: '12px 14px', borderRadius: '8px', border: `1px solid ${colors.borderSoft}`, background: colors.base, minWidth: 0,
}
const h2: React.CSSProperties = {
  margin: 0, fontSize: '12px', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: colors.primary,
}
const note: React.CSSProperties = { margin: '4px 0 10px', fontSize: '12px', color: colors.muted, lineHeight: 1.5 }
const selectStyle: React.CSSProperties = {
  width: '100%', minHeight: '44px', padding: '8px 10px', borderRadius: '8px', fontSize: '13px',
  border: `1px solid ${colors.borderSoft}`, background: colors.base, color: colors.primary, fontFamily: 'inherit',
}
const th = (left: boolean): React.CSSProperties => ({
  padding: '6px 10px', textAlign: left ? 'left' : 'right', fontSize: '12px', fontWeight: 700, letterSpacing: '0.03em',
  textTransform: 'uppercase', color: colors.secondary, borderBottom: `1px solid ${colors.border}`, whiteSpace: 'nowrap',
})
const td = (left: boolean): React.CSSProperties => ({
  padding: '6px 10px', textAlign: left ? 'left' : 'right', color: colors.primary, verticalAlign: 'top',
  borderBottom: `1px solid ${colors.borderSoft}`, fontVariantNumeric: 'tabular-nums',
})

function StatusBadge({ line }: { line: PassbookLine }) {
  return <ReviewBadge meta={line.review.deleted_at ? DELETED_META : submissionStatusMeta(line.review)} />
}

function Problem({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" style={{
      padding: '12px 14px', borderRadius: '8px', border: '1px solid #E9B9C1', background: '#FBE9EC', color: '#B42332',
      fontSize: '13px', display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', justifyContent: 'space-between',
    }}>
      <span>{message}</span>
      <button type="button" className="boe-btn boe-btn-ghost" onClick={onRetry} style={{ minHeight: '44px', padding: '7px 14px', fontSize: '12.5px' }}>
        Try again
      </button>
    </div>
  )
}

/** The lines, newest first: a table on a desktop, cards on a phone. */
export function PassbookLinesView({ lines, showName = false }: { lines: PassbookLine[]; showName?: boolean }) {
  const ordered = [...lines].sort((a, b) => (a.review.submitted_at < b.review.submitted_at ? 1 : -1))
  const posted = (l: PassbookLine) => (l.review.published_on ? formatSubmissionDay(l.review.published_on) : '—')
  const approved = (l: PassbookLine) => passbookDay(l.review.approved_at) || '—'
  return (
    <>
      <ul className={styles.narrowList}>
        {ordered.map(l => (
          <li key={l.review.id} className={styles.rowCard}>
            <h3 className={styles.rowTitle}>
              <span>{l.review.ref} · {CUSTOM_REVIEW_TYPE_LABELS[l.review.review_type]}{showName ? ` · ${l.name}` : ''}</span>
              <StatusBadge line={l} />
            </h3>
            <dl className={styles.facts}>
              <div><dt>Posted on Google</dt><dd>{posted(l)}</dd></div>
              <div><dt>Sent</dt><dd>{passbookDay(l.review.submitted_at)}</dd></div>
              <div><dt>Approved</dt><dd>{approved(l)}</dd></div>
              <div><dt>Credits</dt><dd>{l.earned > 0 ? formatCredits(l.earned) : '—'}</dd></div>
            </dl>
            <p className={styles.where}><strong>Where it went:</strong> {l.where}</p>
          </li>
        ))}
      </ul>
      <div className={styles.wideOnly}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', minWidth: '760px' }}>
          <thead>
            <tr>
              {['Review', ...(showName ? ['Employee'] : []), 'Posted on Google', 'Sent', 'Status', 'Approved', 'Credits', 'Where it went'].map((h, i) => (
                <th key={h} scope="col" style={th(i === 0 || h === 'Employee' || h === 'Status' || h === 'Where it went')}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ordered.map(l => (
              <tr key={l.review.id}>
                <th scope="row" style={{ ...td(true), fontWeight: 700, whiteSpace: 'nowrap' }}>
                  {l.review.ref}
                  <div style={{ fontSize: '12px', fontWeight: 400, color: colors.muted }}>{CUSTOM_REVIEW_TYPE_LABELS[l.review.review_type]}</div>
                </th>
                {showName && <td style={td(true)}>{l.name}</td>}
                <td style={{ ...td(false), whiteSpace: 'nowrap' }}>{posted(l)}</td>
                <td style={{ ...td(false), whiteSpace: 'nowrap' }}>{passbookDay(l.review.submitted_at)}</td>
                <td style={td(true)}><StatusBadge line={l} /></td>
                <td style={{ ...td(false), whiteSpace: 'nowrap' }}>{approved(l)}</td>
                <td style={{ ...td(false), whiteSpace: 'nowrap' }}>{l.earned > 0 ? formatCredits(l.earned) : '—'}</td>
                <td style={{ ...td(true), minWidth: '220px' }}>{l.where}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

// ─── The employee's own ───────────────────────────────────────────────────────

export function ReviewPassbook({ supabase, profileId }: { supabase: SupabaseClient; profileId: string }) {
  const query = useQuery({
    queryKey: ['customer-reviews', 'passbook', profileId],
    queryFn: () => fetchPassbook(supabase, profileId),
    staleTime: 30 * 1000,
    retry: false,
  })
  const lines = useMemo(() => (query.data ? passbookLines(query.data) : []), [query.data])
  const owed = query.data ? (creditTrails(query.data.ledger).owed.get(profileId) ?? 0) : 0

  return (
    <section aria-label="My review passbook" style={card}>
      <h2 style={h2}>My review passbook</h2>
      <p style={note}>
        Every review you sent: when it was posted and sent, when it was approved, and where its credits went.
        A salary uses your oldest credits first.
      </p>
      {query.isPending ? (
        <p role="status" style={{ margin: 0, fontSize: '12.5px', color: colors.muted }}>Loading your passbook…</p>
      ) : query.isError ? (
        <Problem message={query.error instanceof Error ? query.error.message : 'The passbook could not be loaded.'} onRetry={() => { void query.refetch() }} />
      ) : lines.length === 0 ? (
        <p style={{ margin: 0, fontSize: '13px', color: colors.muted }}>You have not sent a review yet.</p>
      ) : (
        <>
          {owed > 0 && (
            <p role="note" style={{ margin: '0 0 10px', padding: '8px 10px', borderRadius: '8px', background: '#FFF4E0', color: '#8A5A00', fontSize: '12.5px' }}>
              {formatCredits(owed)} taken back after it was paid will come out of your next credits. Nothing is cut from your salary.
            </p>
          )}
          <PassbookLinesView lines={lines} />
        </>
      )}
    </section>
  )
}

// ─── The reviewer's month table ───────────────────────────────────────────────

export function ReviewMonthReport({ supabase }: { supabase: SupabaseClient }) {
  const [basis, setBasis] = useState<MonthBasis>('sent')
  const [picked, setPicked] = useState<string | null>(null)
  const [open, setOpen] = useState<MonthRow | null>(null)
  const query = useQuery({
    queryKey: ['customer-reviews', 'passbook', 'all'],
    queryFn: () => fetchPassbook(supabase, null),
    staleTime: 30 * 1000,
    retry: false,
  })
  const lines = useMemo(() => (query.data ? passbookLines(query.data) : []), [query.data])
  const months = useMemo(() => monthOptions(lines, basis), [lines, basis])
  const month = picked && months.includes(picked) ? picked : (months[0] ?? null)
  const table = month && query.data ? monthTable(lines, basis, month, query.data.periods) : null
  const monthName = month ? reviewMonthLabel(month) : ''
  const cols: { key: keyof MonthRow; label: string; credits?: boolean }[] = [
    { key: 'reviews', label: 'Reviews' }, { key: 'waiting', label: 'Waiting' }, { key: 'onHold', label: 'On hold' },
    { key: 'approved', label: 'Approved' }, { key: 'rejected', label: 'Rejected' }, { key: 'earned', label: 'Credits earned', credits: true },
    { key: 'paid', label: basis === 'salary' ? 'Paid in this salary' : 'Paid in salary', credits: true },
    { key: 'inWallet', label: 'In wallet', credits: true }, { key: 'takenBack', label: 'Taken back', credits: true },
  ]
  const cell = (r: MonthRow, c: (typeof cols)[number]) => {
    const v = r[c.key] as number
    return c.credits ? (v === 0 ? '—' : formatCredits(v).replace(/ credits?$/, '')) : v
  }

  return (
    <section aria-label="Month report" style={card}>
      <h2 style={h2}>Month report: sent, approved and paid</h2>
      <p style={note}>
        Every review with its dates and where its credits went. Pick which date puts a review in a month.
        Salary use is stored per payroll, not per review, so it is worked out with the oldest credits spent first.
        Credits, not rupees.
      </p>
      {query.isPending ? (
        <p role="status" style={{ margin: 0, fontSize: '12.5px', color: colors.muted }}>Loading the month report…</p>
      ) : query.isError ? (
        <Problem message={query.error instanceof Error ? query.error.message : 'The month report could not be loaded.'} onRetry={() => { void query.refetch() }} />
      ) : (
        <>
          <div style={{ display: 'grid', gap: '10px', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', marginBottom: '12px' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', fontWeight: 600, color: colors.secondary }}>
              Count a review by
              <select value={basis} onChange={e => { setBasis(e.target.value as MonthBasis); setPicked(null) }} style={selectStyle}>
                {(Object.keys(MONTH_BASIS_LABELS) as MonthBasis[]).map(b => <option key={b} value={b}>{MONTH_BASIS_LABELS[b]}</option>)}
              </select>
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', fontWeight: 600, color: colors.secondary }}>
              Month
              <select value={month ?? ''} onChange={e => setPicked(e.target.value)} style={selectStyle} disabled={months.length === 0}>
                {months.length === 0 && <option value="">No months yet</option>}
                {months.map(m => <option key={m} value={m}>{reviewMonthLabel(m)}</option>)}
              </select>
            </label>
          </div>

          {!table || table.rows.length === 0 ? (
            <p style={{ margin: 0, fontSize: '13px', color: colors.muted }}>Nothing for this choice yet.</p>
          ) : (
            <>
              <ul className={styles.narrowList}>
                {[...table.rows, table.total].map(r => (
                  <li key={r.employeeId || 'total'} className={styles.rowCard}>
                    <h3 className={styles.rowTitle}>
                      {r.employeeId ? (
                        <button type="button" onClick={() => setOpen(r)} style={nameButton}>{r.name}</button>
                      ) : <span>Total</span>}
                    </h3>
                    <dl className={styles.facts}>
                      {cols.map(c => <div key={c.key}><dt>{c.label}</dt><dd>{cell(r, c)}</dd></div>)}
                    </dl>
                  </li>
                ))}
              </ul>
              <div className={styles.wideOnly}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', minWidth: '820px' }}>
                  <caption style={{ textAlign: 'left', fontSize: '12px', color: colors.muted, paddingBottom: '6px' }}>
                    {MONTH_BASIS_LABELS[basis]} · {monthName} · credits
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col" style={th(true)}>Employee</th>
                      {cols.map(c => <th key={c.key} scope="col" style={th(false)}>{c.label}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {table.rows.map(r => (
                      <tr key={r.employeeId}>
                        <th scope="row" style={td(true)}>
                          <button type="button" onClick={() => setOpen(r)} style={nameButton}>{r.name}</button>
                        </th>
                        {cols.map(c => <td key={c.key} style={td(false)}>{cell(r, c)}</td>)}
                      </tr>
                    ))}
                    <tr>
                      <th scope="row" style={{ ...td(true), fontWeight: 700 }}>Total</th>
                      {cols.map(c => <td key={c.key} style={{ ...td(false), fontWeight: 700 }}>{cell(table.total, c)}</td>)}
                    </tr>
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}

      {open && (
        <ReviewSheet
          title={open.name}
          subtitle={`${MONTH_BASIS_LABELS[basis]} · ${monthName}`}
          onClose={() => setOpen(null)}
          maxWidth="980px"
        >
          <PassbookLinesView lines={open.lines} />
        </ReviewSheet>
      )}
    </section>
  )
}

const nameButton: React.CSSProperties = {
  background: 'none', border: 0, padding: '6px 0', minHeight: '44px', cursor: 'pointer', textAlign: 'left',
  fontFamily: 'inherit', fontSize: '13px', fontWeight: 700, color: colors.primary, overflowWrap: 'anywhere',
  textDecoration: 'underline', textDecorationColor: colors.borderSoft,
}
