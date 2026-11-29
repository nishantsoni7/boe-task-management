'use client'

// Pricing > Rates: the taught cases that are behind Rates (29 Nov 2026, owner approved the mock-up). A case is behind when a row that follows a
// Rates entry differs from today's rate; the person ticks the ones to re-price. Re-pricing changes only the rows that follow a rate, saves the
// case and submits it again, so the estimator learns the new price; the old price stays in the case's history. "Keep as taught" leaves a case as
// it is until one of its rates changes again. Nothing is re-priced by saving a rate (reprice.ts).

import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Replace } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { createClient } from '@/lib/supabase/client'
import { formatINR } from '@/lib/currency'
import { fetchFollowers, fetchPartRates, trainingKeys, type TrainingError } from '@/lib/pricing/training/api'
import { behindRates, changeText, keepCase, repriceCase } from '@/lib/pricing/training/reprice'
import t from './training.module.css'

const money = (v: number) => (v < 0 ? '−' : '+') + formatINR(Math.abs(v))

/** `client` is for tests; the page uses the browser's own. */
export function RepriceList({ ready, may, client }: { ready: boolean; may: boolean; client?: ReturnType<typeof createClient> }) {
  const supabase = useMemo(() => client ?? createClient(), [client])
  const qc = useQueryClient()
  const rates = useQuery({ queryKey: trainingKeys.partRates, queryFn: () => fetchPartRates(supabase), enabled: ready, retry: false })
  const followers = useQuery({ queryKey: trainingKeys.followers, queryFn: () => fetchFollowers(supabase), enabled: ready, retry: false })
  const [off, setOff] = useState<readonly string[]>([])
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string[]>([])
  const [failed, setFailed] = useState<string[]>([])

  const behind = useMemo(() => (followers.data ?? []).flatMap(c => behindRates(c, rates.data ?? []) ?? []), [followers.data, rates.data])
  const picked = behind.filter(b => !off.includes(b.id))

  async function run(what: 'reprice' | 'keep') {
    setBusy(true); setSaid([]); setFailed([])
    const ok: string[] = [], bad: string[] = []
    for (const b of picked) {
      try {
        if (what === 'reprice') { const r = await repriceCase(supabase, b.id, rates.data ?? []); ok.push(`#${b.case_no} ${b.name} re-priced and submitted: ${formatINR(r.before)} → ${formatINR(r.after)}.`) }
        else { await keepCase(supabase, b.id, b.changes); ok.push(`#${b.case_no} ${b.name} kept as taught.`) }
      } catch (e) { bad.push(`#${b.case_no} ${b.name}: ${(e as TrainingError)?.message || 'something went wrong'}`) }
    }
    setSaid(ok); setFailed(bad); setOff([])
    await qc.invalidateQueries({ queryKey: ['pricing', 'training'] })
    setBusy(false)
  }

  // Before the migration of 29 Nov is applied, or before anything follows a rate, the card has nothing to say.
  if (!followers.isSuccess || !Array.isArray(followers.data) || followers.data.length === 0) return null
  return (
    <div className={t.card}>
      <div className={t.cardH}><span>{behind.length ? `Taught cases behind Rates · ${behind.length}` : 'Taught cases follow Rates'}</span></div>
      <p className={t.partNote}>{behind.length
        ? 'These cases were taught at an older rate. Tick the ones to re-price. A case you leave as it is keeps the price you taught.'
        : "Every taught case that follows a rate is at today's rates."}</p>
      {said.length > 0 && <div className="boe-callout boe-callout-success" role="status"><div>{said.map(x => <div key={x}>{x}</div>)}</div></div>}
      {failed.length > 0 && <div className="boe-callout boe-callout-error" role="alert"><div>{failed.map(x => <div key={x}>{x}</div>)}</div></div>}
      {behind.map(b => (
        <label key={b.id} className={t.behind}>
          {may
            ? <input type="checkbox" checked={!off.includes(b.id)} disabled={busy} aria-label={`Re-price case #${b.case_no} ${b.name}`} onChange={e => setOff(o => (e.target.checked ? o.filter(x => x !== b.id) : [...o, b.id]))} />
            : <span />}
          <span className={t.behindName}><b><Link href={`/pricing/training/${b.id}`}>#{b.case_no} {b.name}</Link></b><small>{b.changes.map(changeText).join(' · ')}</small></span>
          <span className={t.behindPrice}>{formatINR(b.before)} → <b>{formatINR(b.after)}</b> <b className={b.after >= b.before ? t.barUp : undefined}>{money(b.after - b.before)}</b></span>
        </label>
      ))}
      {may && behind.length > 0 && (
        <div className={t.behindFoot}>
          <span className={t.muted}>Re-pricing a case changes only the rows that follow a rate, saves the case and submits it again, so the estimator learns the new price. The old price stays in the case&apos;s history.</span>
          <button type="button" className="boe-btn boe-btn-secondary" disabled={busy || picked.length === 0} onClick={() => run('keep')}>Keep as taught</button>
          <button type="button" className="boe-btn boe-btn-primary" disabled={busy || picked.length === 0} onClick={() => run('reprice')}><Replace size={16} aria-hidden /> {busy ? 'Working…' : `Re-price ${picked.length} case${picked.length === 1 ? '' : 's'}`}</button>
        </div>
      )}
    </div>
  )
}
