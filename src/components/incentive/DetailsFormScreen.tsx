'use client'

// The incentive details of one of the signed-in person's own orders: the client kind, new or repeat, and whether a
// senior helped. A preview shows what it would earn (not final, nothing is saved by looking). Short payment is not
// here: it is the approver's to enter. The database door decides everything that matters; this form carries the choice.

import { useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { IncentivesLayout } from '@/components/layout/IncentivesLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useIncentiveSession } from '@/hooks/useIncentiveSession'
import { istToday } from '@/lib/istDate'
import type { PreviewAnswer } from '@/lib/incentive/api'
import { MONTH_RE, formatPaise, monthLabel } from '@/lib/incentive/format'
import { fetchMonthView, fetchPreview, incentiveKeys, saveNote } from './incentiveClient'
import s from './incentive.module.css'

type Repeat = 'new' | 'repeat'

export default function DetailsFormScreen({ orderId }: { orderId: string }) {
  const { profile, loading, signOut } = useIncentiveSession()
  const router = useRouter()
  const params = useSearchParams()
  const queryClient = useQueryClient()
  const asked = params.get('month') ?? ''
  const month = MONTH_RE.test(asked) ? asked : istToday().slice(0, 7)
  const q = useQuery({ queryKey: incentiveKeys.month(month), queryFn: () => fetchMonthView(month), enabled: !!profile, staleTime: 30_000, retry: false })

  const view = q.data?.kind === 'ok' ? q.data : null
  const order = view?.orders.find(o => o.orderId === orderId)

  const [kind, setKind] = useState<string | null>(null)
  const [repeat, setRepeat] = useState<Repeat | null>(null)
  const [helped, setHelped] = useState<boolean | null>(null)
  const [busy, setBusy] = useState<'save' | 'send' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<PreviewAnswer | null>(null)
  const [previewing, setPreviewing] = useState(false)

  // The person's own saved details are the starting point; what they change is theirs until saved.
  const chosenKind = kind ?? order?.clientKind ?? null
  const chosenRepeat = repeat ?? order?.clientRepeat ?? null
  const chosenHelped = helped ?? (order?.helpedBySenior ?? false)

  const back = `/my-incentive/orders/${orderId}?month=${month}`
  const home = '/my-incentive'
  const senior = view?.podSenior ?? null
  const seniorName = senior?.name?.trim() || 'your pod senior'
  const editable = !!order && (order.state === 'details_needed' || order.state === 'returned' || order.noteStatus === 'draft')

  // What it would earn, for the choice made so far (nothing is saved).
  useEffect(() => {
    if (!view || !chosenKind || !chosenRepeat) { setPreview(null); return }
    let live = true
    setPreviewing(true)
    const timer = setTimeout(() => {
      fetchPreview(orderId, month, chosenKind, chosenRepeat)
        .then(p => { if (live) setPreview(p) })
        .catch(() => { if (live) setPreview(null) })
        .finally(() => { if (live) setPreviewing(false) })
    }, 250)
    return () => { live = false; clearTimeout(timer) }
  }, [view, orderId, month, chosenKind, chosenRepeat])

  const shown = useMemo(() => (chosenHelped ? preview?.withHelpPaise : preview?.withoutHelpPaise) ?? null, [preview, chosenHelped])

  if (loading) return <LoadingScreen />

  async function submit(send: boolean) {
    setError(null)
    if (send && (!chosenKind || !chosenRepeat)) {
      setError(!chosenKind ? 'Choose the client kind before sending.' : 'Choose new or repeat client before sending.')
      return
    }
    setBusy(send ? 'send' : 'save')
    try {
      await saveNote(orderId, {
        clientKind: chosenKind, clientRepeat: chosenRepeat,
        assistedBy: chosenHelped && senior ? senior.userId : null, submit: send,
      })
      await queryClient.invalidateQueries({ queryKey: ['incentive'] })
      router.push(send ? home : back)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That could not be saved. Please try again.')
      setBusy(null)
    }
  }

  return (
    <IncentivesLayout profile={profile} title={order ? `Order ${order.number ?? ''} details` : 'Incentive details'} subtitle={order?.client ?? monthLabel(month)} onSignOut={signOut}>
      <div className={s.page}>
        {q.isLoading && <div className={s.panel} aria-busy="true"><div className={s.stateBox}><p>Loading…</p></div></div>}
        {q.isError && (
          <div className={s.panel}><div className={s.stateBox}>
            <h2>We could not load this order</h2>
            <p>{q.error instanceof Error ? q.error.message : 'Please try again.'}</p>
            <button className={`${s.btn} ${s.btnPrimary}`} type="button" onClick={() => q.refetch()}>Try again</button>
          </div></div>
        )}
        {q.data && !view && (
          <div className={s.panel}><div className={s.stateBox}>
            <h2>Nothing to edit for {monthLabel(month)}</h2>
            <p>Your month cannot be shown yet, so details cannot be added. Go back to My Incentive to see why.</p>
            <button className={s.lnk} type="button" onClick={() => router.push(home)}>Back to My Incentive</button>
          </div></div>
        )}
        {view && !order && (
          <div className={s.panel}><div className={s.stateBox}>
            <h2>This order is not one of yours in {monthLabel(month)}</h2>
            <button className={s.lnk} type="button" onClick={() => router.push(home)}>Back to My Incentive</button>
          </div></div>
        )}

        {view && order && !editable && (
          <div className={s.panel}><div className={s.stateBox}>
            <h2>These details are already with the approver</h2>
            <p>{order.noteStatus === 'approved' ? 'Approved details are fixed. To change them, ask the approver to return the order.' : 'To change them, ask the approver to return the order.'}</p>
            <button className={s.lnk} type="button" onClick={() => router.push(back)}>Back to the order</button>
          </div></div>
        )}

        {view && order && editable && (
          <>
            {order.state === 'returned' && (
              <div className={`${s.banner} ${s.bannerErr}`} role="alert">
                <span><b>The approver sent this back.</b>{order.decisionNote ? ` “${order.decisionNote}”` : ''} Fix it and send it again.</span>
              </div>
            )}
            <section className={`${s.panel} ${s.formSection}`} aria-labelledby="q1">
              <h2 id="q1">1. What kind of client is this?</h2>
              <div className={s.hint}>Your approver checks this against the order. Pick the one that fits best.</div>
              {view.kinds.length === 0 && <div className={`${s.banner} ${s.bannerWarn}`}>No client kinds are set up yet. Please tell the administrator.</div>}
              <div role="radiogroup" aria-labelledby="q1" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {view.kinds.map(k => (
                  <button key={k.id} type="button" role="radio" aria-checked={chosenKind === k.id} className={`${s.option} ${chosenKind === k.id ? s.optionOn : ''}`} onClick={() => setKind(k.id)}>
                    <span className={s.radio} aria-hidden="true" />
                    <span><span className={s.optionName}>{k.label}</span>{k.description && <span className={s.optionDesc} style={{ display: 'block' }}>{k.description}</span>}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className={`${s.panel} ${s.formSection}`} aria-labelledby="q2">
              <h2 id="q2">2. New or repeat client?</h2>
              <div className={s.hint}>A repeat client is one we have already sold to before. If you are not sure, ask your approver.</div>
              <div className={s.segRow} role="radiogroup" aria-labelledby="q2">
                {(['new', 'repeat'] as Repeat[]).map(r => (
                  <button key={r} type="button" role="radio" aria-checked={chosenRepeat === r} className={`${s.option} ${chosenRepeat === r ? s.optionOn : ''}`} onClick={() => setRepeat(r)}>
                    <span className={s.optionName}>{r === 'new' ? 'New' : 'Repeat'}</span>
                  </button>
                ))}
              </div>
            </section>

            {senior && (
              <section className={`${s.panel} ${s.formSection}`} aria-labelledby="q3">
                <h2 id="q3">3. Did a senior help you win it?</h2>
                <button type="button" role="switch" aria-checked={chosenHelped} className={`${s.option} ${chosenHelped ? s.optionOn : ''}`} onClick={() => setHelped(!chosenHelped)}>
                  <span className={s.radio} aria-hidden="true" />
                  <span><span className={s.optionName}>{chosenHelped ? `Yes, ${seniorName} helped` : `No, ${seniorName} did not help`}</span><span className={s.optionDesc} style={{ display: 'block' }}>{seniorName} leads your pod.</span></span>
                </button>
                <div className={`${s.banner} ${s.bannerWarn}`}>
                  <span><b>What this changes.</b> You earn a reduced share on this order, and {seniorName}’s sales get credit for it. Both are shown to both of you.</span>
                </div>
              </section>
            )}
            {!senior && order.helpedBySenior && (
              <div className={`${s.banner} ${s.bannerWarn}`}>You are not in a pod this month, so senior help cannot be recorded. Saving will remove it.</div>
            )}

            <section className={s.panel} aria-label="Short payment">
              <div className={s.formSection}><div className={s.small} style={{ fontSize: 13 }}><b>Short payment</b> is added by your approver if the client pays less than agreed. You do not enter it.</div></div>
            </section>

            <section className={`${s.panel} ${s.preview}`} aria-label="Preview" aria-live="polite">
              <div className={s.small} style={{ fontWeight: 600 }}>Preview, not final</div>
              {chosenKind && chosenRepeat
                ? previewing && shown == null
                  ? <div className={s.explain}>Working it out…</div>
                  : shown != null
                    ? <>
                        <div className={`${s.heroBig} ${s.num}`} style={{ fontSize: 28, lineHeight: '34px' }}>about {formatPaise(shown)}</div>
                        {senior && preview && preview.withHelpPaise != null && preview.withoutHelpPaise != null &&
                          <div className={s.explain}>With {seniorName}’s help about {formatPaise(preview.withHelpPaise)}; without it about {formatPaise(preview.withoutHelpPaise)}. It becomes final when your approver approves.</div>}
                        {(!senior || !preview || preview.withHelpPaise == null) && <div className={s.explain}>It becomes final when your approver approves.</div>}
                      </>
                    : <div className={s.explain}>This cannot be worked out yet. You can still send the details.</div>
                : <div className={s.explain}>Choose the client kind and new or repeat to see what it would earn.</div>}
            </section>

            {error && <div className={`${s.banner} ${s.bannerErr}`} role="alert">{error}</div>}

            <div className={s.actions}>
              <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={busy != null || view.kinds.length === 0} onClick={() => submit(true)}>{busy === 'send' ? 'Sending…' : 'Send for approval'}</button>
              <button type="button" className={s.btn} disabled={busy != null || view.kinds.length === 0} onClick={() => submit(false)}>{busy === 'save' ? 'Saving…' : 'Save draft'}</button>
              <button type="button" className={s.lnk} style={{ minHeight: 44 }} onClick={() => router.push(back)}>Leave without saving</button>
            </div>
          </>
        )}
      </div>
    </IncentivesLayout>
  )
}
