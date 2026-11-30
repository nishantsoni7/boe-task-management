'use client'

// Team and pods, for the person who manages incentives: who is on the scheme, who leads which pod, who cannot be
// worked out yet, and the forms to change any of it. Every change starts THIS MONTH OR LATER (the month lists begin
// with this month); past months stay as they were. The database doors enforce the same: this screen only makes the
// right thing the easy thing. Nothing here knows a rule: the server works the rows out.

import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AppLink } from '@/components/ui/AppLink'
import { IncentivesLayout } from '@/components/layout/IncentivesLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useIncentiveSession } from '@/hooks/useIncentiveSession'
import { formatPaise, monthLabel, rupeesToPaise, shiftMonth } from '@/lib/incentive/format'
import { startMonths, type TeamPod, type TeamRow, type TeamView } from '@/lib/incentive/team'
import {
  addTargetRequest, endPodRequest, endTargetRequest, fetchTeam, incentiveTeamKey, savePodRequest, saveProfileRequest,
} from './incentiveClient'
import s from './incentive.module.css'

type Editor =
  | { kind: 'person'; userId: string }
  | { kind: 'add' }
  | { kind: 'pod'; podId: string | null }
  | { kind: 'end'; podId: string }
  | null

const MEMBERS_EDITOR = '/admin/control-center/people'

export default function TeamScreen() {
  const { profile, loading, signOut } = useIncentiveSession()
  const queryClient = useQueryClient()
  const q = useQuery({ queryKey: incentiveTeamKey, queryFn: fetchTeam, enabled: !!profile, staleTime: 15_000, retry: false })
  const [editor, setEditor] = useState<Editor>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if (loading) return <LoadingScreen />
  const view = q.data

  async function run(job: () => Promise<void>, done: string, close = true) {
    setError(null); setNotice(null); setBusy(true)
    try {
      await job()
      await queryClient.invalidateQueries({ queryKey: ['incentive'] })
      if (close) setEditor(null)
      setNotice(done)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That could not be saved. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <IncentivesLayout profile={profile} title="Team and pods" subtitle="Who is on the scheme and who leads which pod" onSignOut={signOut}>
      <div className={s.page}>
        {q.isLoading && <div className={s.panel} aria-busy="true"><div className={s.stateBox}><p>Loading the team…</p></div></div>}
        {q.isError && (
          <div className={s.panel}><div className={s.stateBox}>
            <h2>We could not open Team and pods</h2>
            <p>{q.error instanceof Error ? q.error.message : 'Please try again.'}</p>
            <button className={`${s.btn} ${s.btnPrimary}`} type="button" onClick={() => q.refetch()}>Try again</button>
          </div></div>
        )}
        {notice && <div className={s.banner} role="status">{notice}</div>}
        {error && <div className={`${s.banner} ${s.bannerErr}`} role="alert">{error}</div>}
        {view && (
          <Body view={view} editor={editor} setEditor={e => { setError(null); setNotice(null); setEditor(e) }} busy={busy} run={run} />
        )}
      </div>
    </IncentivesLayout>
  )
}

function Body({ view, editor, setEditor, busy, run }: {
  view: TeamView
  editor: Editor
  setEditor: (e: Editor) => void
  busy: boolean
  run: (job: () => Promise<void>, done: string, close?: boolean) => Promise<void>
}) {
  const onScheme = view.people.filter(p => p.onScheme)
  const person = editor?.kind === 'person' ? view.people.find(p => p.userId === editor.userId) : undefined
  const pod = editor?.kind === 'pod' && editor.podId ? view.pods.find(p => p.id === editor.podId) : undefined
  const ending = editor?.kind === 'end' ? view.pods.find(p => p.id === editor.podId) : undefined

  return (
    <>
      {!view.rulesLoaded && (
        <div className={s.banner} role="note">The rules are not loaded for {monthLabel(view.month)} yet, so nobody’s month can be worked out. You can still set up people and pods.</div>
      )}
      {!view.canSeeSales && view.rulesLoaded && (
        <div className={s.banner} role="note">Sales and bands are shown only to people who can also see everybody’s incentive, so they are left out here.</div>
      )}

      {view.problems.length > 0 && (
        <section className={`${s.panel} ${s.need}`} aria-label="People who cannot be worked out">
          <h2>{view.problems.length === 1 ? '1 person cannot be worked out yet' : `${view.problems.length} people cannot be worked out yet`}</h2>
          {view.problems.map(p => (
            <div key={p.userId} className={s.needRow} style={{ cursor: 'default' }}>
              <div className={s.needText}>
                <div className={s.needTitle}>{p.name ?? 'A person'} has no joining date</div>
                <div className={s.needDesc}>We cannot tell which year of the scheme they are in, so their orders are held back until a joining date is added.</div>
              </div>
              <AppLink className={`${s.btn} ${s.btnPrimary}`} href={`${MEMBERS_EDITOR}?member=${p.userId}`}>Add the joining date</AppLink>
            </div>
          ))}
        </section>
      )}

      {editor?.kind === 'add' && <AddPerson view={view} busy={busy} run={run} close={() => setEditor(null)} />}
      {person && <PersonEditor key={person.userId} row={person} view={view} busy={busy} run={run} close={() => setEditor(null)} />}
      {editor?.kind === 'pod' && <PodEditor key={editor.podId ?? 'new'} pod={pod} view={view} busy={busy} run={run} close={() => setEditor(null)} />}
      {ending && <EndPod key={ending.id} pod={ending} view={view} busy={busy} run={run} close={() => setEditor(null)} />}

      <section className={s.panel} aria-label="Pods">
        <div className={s.sectionHead}>
          <h2>Pods</h2>
          <button className={`${s.btn} ${s.btnPrimary}`} type="button" onClick={() => setEditor({ kind: 'pod', podId: null })}>New pod</button>
        </div>
        <p className={s.small} style={{ padding: '0 16px' }}>A change to who is in a pod takes effect from the month you choose. Past months stay as they were.</p>
        {view.pods.length === 0 ? (
          <div className={s.empty}>No pods yet. A pod is a senior with juniors. Put people on the scheme first, then make a pod.</div>
        ) : (
          <ul className={s.cards}>
            {view.pods.map(p => <PodCard key={p.id} pod={p} onChange={() => setEditor({ kind: 'pod', podId: p.id })} onEnd={() => setEditor({ kind: 'end', podId: p.id })} />)}
          </ul>
        )}
      </section>

      <section className={s.panel} aria-label="Everyone on the scheme">
        <div className={s.sectionHead}>
          <h2>Everyone on the scheme</h2>
          <button className={`${s.btn} ${s.btnPrimary}`} type="button" onClick={() => setEditor({ kind: 'add' })}>Add a person</button>
        </div>
        <span className={s.small} style={{ padding: '0 16px' }}>{onScheme.length} {onScheme.length === 1 ? 'person' : 'people'}</span>
        {onScheme.length === 0 ? (
          <div className={s.empty}>Nobody is on the scheme yet. Add a person to start.</div>
        ) : (
          <ul className={s.cards}>
            {onScheme.map(p => <PersonCard key={p.userId} row={p} view={view} onEdit={() => setEditor({ kind: 'person', userId: p.userId })} />)}
          </ul>
        )}
      </section>
    </>
  )
}

// ── cards ────────────────────────────────────────────────────────────────────────────────────────
function PodCard({ pod, onChange, onEnd }: { pod: TeamPod; onChange: () => void; onEnd: () => void }) {
  return (
    <li className={s.orderCard} style={{ cursor: 'default', flexDirection: 'column' }}>
      <div className={s.orderTop}>
        <span className={s.orderCode}>{pod.name}</span>
        <span className={`${s.chip} ${pod.status === 'running' ? s.cDone : s.cWait}`}>{pod.status === 'running' ? 'Running' : `Starts ${monthLabel(pod.effectiveFrom)}`}</span>
      </div>
      <div className={s.orderMeta}>
        Senior: {pod.seniorName ?? 'Unknown'} · since {monthLabel(pod.effectiveFrom)}{pod.effectiveTo ? ` · until ${monthLabel(pod.effectiveTo)}` : ''}
      </div>
      <div className={s.chipRow}>
        {pod.juniors.map(j => <span key={j.userId} className={`${s.chip} ${s.cPend}`}>{j.name ?? 'A junior'}</span>)}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className={s.btn} type="button" onClick={onChange}>Change pod</button>
        <button className={s.btn} type="button" onClick={onEnd}>End pod</button>
      </div>
    </li>
  )
}

function PersonCard({ row, view, onEdit }: { row: TeamRow; view: TeamView; onEdit: () => void }) {
  const m = row.month
  return (
    <li className={s.orderCard} style={{ cursor: 'default', flexDirection: 'column' }}>
      <div className={s.orderTop}>
        <span className={s.orderCode}>{row.name ?? 'A person'}</span>
        <span className={`${s.chip} ${row.schemeActive ? s.cWork : s.cPend}`}>{row.role === 'senior' ? 'Senior' : 'Junior'}{row.schemeActive ? '' : ' · switched off'}</span>
      </div>
      <div className={s.orderMeta}>
        Joined {row.joiningDate ?? 'not on file'}{row.tenureYear ? ` · Year ${row.tenureYear}` : ''}{row.structureOverride ? ' · structure set by hand' : ''}
      </div>
      {m.kind === 'worked_out' && (
        <div className={`${s.orderMeta} ${s.num}`}>
          Target {formatPaise(m.targetUsedPaise)} of {formatPaise(m.targetPaise)} · Sales {formatPaise(m.salesPaise)} · Band {m.bandId} · {m.orders.total} {m.orders.total === 1 ? 'order' : 'orders'}{m.orders.withApprover ? ` · ${m.orders.withApprover} with approver` : ''}
        </div>
      )}
      {m.kind === 'cannot' && <div className={s.orderMeta}>{m.reason === 'no_joining_date' ? 'Cannot be worked out: no joining date.' : m.reason === 'not_on_scheme' ? 'Switched off.' : 'Cannot be worked out: a gap in the rules.'}</div>}
      {m.kind === 'not_shown' && <div className={s.orderMeta}>{view.rulesLoaded ? 'Sales are not shown to you.' : `Rules are not loaded for ${monthLabel(view.month)}.`}</div>}
      {row.targets.length > 0 && (
        <div className={s.orderMeta}>
          Custom target: {row.targets.map(t => `${formatPaise(t.amountPaise)} from ${monthLabel(t.fromMonth)}${t.toMonth ? ` to ${monthLabel(t.toMonth)}` : ''}`).join('; ')}
        </div>
      )}
      <div><button className={s.btn} type="button" onClick={onEdit}>Edit</button></div>
    </li>
  )
}

// ── forms ────────────────────────────────────────────────────────────────────────────────────────
type FormProps = {
  view: TeamView
  busy: boolean
  run: (job: () => Promise<void>, done: string, close?: boolean) => Promise<void>
  close: () => void
}

function MonthSelect({ id, value, onChange, view }: { id: string; value: string; onChange: (m: string) => void; view: TeamView }) {
  const months = useMemo(() => startMonths(view.month, shiftMonth), [view.month])
  return (
    <select id={id} className={s.input} value={value} onChange={e => onChange(e.target.value)}>
      {months.map(m => <option key={m} value={m}>{monthLabel(m)}{m === view.month ? ' (this month)' : ''}</option>)}
    </select>
  )
}

function AddPerson({ view, busy, run, close }: FormProps) {
  const candidates = view.people.filter(p => !p.onScheme && p.employeeActive)
  const [userId, setUserId] = useState('')
  const [role, setRole] = useState<'senior' | 'junior'>('junior')
  const chosen = candidates.find(c => c.userId === userId)
  return (
    <section className={s.panel} aria-label="Add a person">
      <div className={s.formSection}>
        <h2>Add a person to the scheme</h2>
        <div className={s.field}>
          <label htmlFor="add-person">Employee</label>
          <select id="add-person" className={s.input} value={userId} onChange={e => setUserId(e.target.value)}>
            <option value="">Choose a person</option>
            {candidates.map(c => <option key={c.userId} value={c.userId}>{c.name ?? 'Unnamed'}{c.code ? ` (${c.code})` : ''}</option>)}
          </select>
          {chosen && !chosen.joiningDate && <div className={s.hint}>They have no joining date yet. You can add them now; their month is held back until the date is on file.</div>}
        </div>
        <div className={s.field}>
          <label id="add-role">Role</label>
          <div className={s.segRow} role="radiogroup" aria-labelledby="add-role">
            {(['junior', 'senior'] as const).map(r => (
              <label key={r} className={`${s.option} ${role === r ? s.optionOn : ''}`}>
                <input type="radio" name="add-role" checked={role === r} onChange={() => setRole(r)} className={s.radio} />
                <span className={s.optionName}>{r === 'junior' ? 'Junior' : 'Senior'}</span>
              </label>
            ))}
          </div>
        </div>
        <div className={s.actions}>
          <button className={`${s.btn} ${s.btnPrimary}`} type="button" disabled={busy || !userId}
            onClick={() => run(() => saveProfileRequest({ userId, role, active: true, structureOverride: null, overrideReason: null }), `${chosen?.name ?? 'The person'} is on the scheme.`)}>Add to the scheme</button>
          <button className={s.btn} type="button" onClick={close} disabled={busy}>Cancel</button>
        </div>
      </div>
    </section>
  )
}

function PersonEditor({ row, view, busy, run, close }: FormProps & { row: TeamRow }) {
  const [role, setRole] = useState<'senior' | 'junior'>(row.role ?? 'junior')
  const [active, setActive] = useState(row.schemeActive)
  const [override, setOverride] = useState(row.structureOverride ?? '')
  const [reason, setReason] = useState('')
  const [tFrom, setTFrom] = useState(view.month)
  const [tAmount, setTAmount] = useState('')
  const [tReason, setTReason] = useState('')
  const [endFrom, setEndFrom] = useState(view.nextMonth)
  const amount = rupeesToPaise(tAmount)
  const overrideChanged = override.trim() !== (row.structureOverride ?? '')
  return (
    <section className={s.panel} aria-label={`Edit ${row.name ?? 'person'}`}>
      <div className={s.formSection}>
        <h2>{row.name ?? 'A person'}</h2>
        {row.inPod && <div className={s.hint}>This person leads or sits in a pod that is running or starting, so their role and on/off setting cannot change. Take them out of the pod first, from this month or later.</div>}
        <div className={s.field}>
          <label id="edit-role">Role</label>
          <div className={s.segRow} role="radiogroup" aria-labelledby="edit-role">
            {(['junior', 'senior'] as const).map(r => (
              <label key={r} className={`${s.option} ${role === r ? s.optionOn : ''}`}>
                <input type="radio" name="edit-role" checked={role === r} disabled={row.inPod} onChange={() => setRole(r)} className={s.radio} />
                <span className={s.optionName}>{r === 'junior' ? 'Junior' : 'Senior'}</span>
              </label>
            ))}
          </div>
        </div>
        <label className={s.option} style={{ alignItems: 'center' }}>
          <input type="checkbox" checked={active} disabled={row.inPod} onChange={e => setActive(e.target.checked)} className={s.radio} />
          <span><span className={s.optionName}>On the scheme</span><span className={s.optionDesc} style={{ display: 'block' }}>Switch off for someone who has left or no longer earns incentive.</span></span>
        </label>
        <details>
          <summary className={s.small} style={{ cursor: 'pointer' }}>Set the structure by hand (rarely needed)</summary>
          <div className={s.field} style={{ marginTop: 8 }}>
            <label htmlFor="edit-override">Structure name</label>
            <input id="edit-override" className={s.input} value={override} onChange={e => setOverride(e.target.value)} placeholder="Leave empty to follow the joining date" />
            {override.trim() && overrideChanged && (
              <>
                <label htmlFor="edit-override-reason">Why</label>
                <input id="edit-override-reason" className={s.input} value={reason} onChange={e => setReason(e.target.value)} placeholder="A few words, kept in the change log" />
              </>
            )}
          </div>
        </details>
        {role !== row.role || active !== row.schemeActive ? (
          <div className={s.hint}>Until months are locked, a change of role or on/off setting also moves past months. Do it only for someone with no orders yet.</div>
        ) : null}
        <div className={s.actions}>
          <button className={`${s.btn} ${s.btnPrimary}`} type="button" disabled={busy}
            onClick={() => run(() => saveProfileRequest({
              userId: row.userId, role, active,
              structureOverride: override.trim() || null,
              overrideReason: override.trim() ? (overrideChanged ? reason : 'Unchanged') : null,
            }), 'Saved.', false)}>Save</button>
          <button className={s.btn} type="button" onClick={close} disabled={busy}>Close</button>
        </div>
      </div>

      <div className={s.formSection} style={{ borderTop: '1px solid #E4DED7' }}>
        <h2>Custom monthly target</h2>
        <div className={s.hint}>The first part of each month’s sales earns nothing. A custom target replaces the default one for the months you choose. It starts this month or later.</div>
        {row.targets.length === 0 ? <div className={s.small}>No custom target: the default for their year applies.</div> : (
          <ul className={s.cards} style={{ padding: 0 }}>
            {row.targets.map(t => (
              <li key={t.id} className={s.orderCard} style={{ cursor: 'default', flexDirection: 'column' }}>
                <div className={`${s.orderMeta} ${s.num}`}>{formatPaise(t.amountPaise)} from {monthLabel(t.fromMonth)}{t.toMonth ? ` to ${monthLabel(t.toMonth)}` : ', no end'}</div>
                {(!t.toMonth || t.toMonth >= endFrom) && t.fromMonth < endFrom && (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <label className={s.small} htmlFor={`end-${t.id}`}>Stop it from</label>
                    <MonthSelect id={`end-${t.id}`} value={endFrom} onChange={setEndFrom} view={view} />
                    <button className={s.btn} type="button" disabled={busy}
                      onClick={() => run(() => endTargetRequest({ userId: row.userId, targetId: t.id, from: endFrom }), 'The target now stops from that month.', false)}>Stop target</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className={s.field}>
          <label htmlFor="t-amount">New target (rupees a month)</label>
          <input id="t-amount" className={s.input} inputMode="numeric" value={tAmount} onChange={e => setTAmount(e.target.value)} placeholder="for example 450000" />
        </div>
        <div className={s.field}>
          <label htmlFor="t-from">From</label>
          <MonthSelect id="t-from" value={tFrom} onChange={setTFrom} view={view} />
        </div>
        <div className={s.field}>
          <label htmlFor="t-reason">Why</label>
          <input id="t-reason" className={s.input} value={tReason} onChange={e => setTReason(e.target.value)} placeholder="A few words, kept in the change log" />
        </div>
        <div className={s.actions}>
          <button className={s.btn} type="button" disabled={busy || amount == null || tReason.trim().length < 3}
            onClick={() => run(() => addTargetRequest({ userId: row.userId, amountPaise: amount!, from: tFrom, reason: tReason }), 'The target is saved.', false)}>Add the target</button>
        </div>
      </div>
    </section>
  )
}

function PodEditor({ pod, view, busy, run, close }: FormProps & { pod: TeamPod | undefined }) {
  const seniors = view.people.filter(p => p.onScheme && p.schemeActive && p.role === 'senior')
  const juniors = view.people.filter(p => p.onScheme && p.schemeActive && p.role === 'junior')
  const [name, setName] = useState(pod?.name ?? '')
  const [seniorId, setSeniorId] = useState(pod?.seniorId ?? '')
  const [picked, setPicked] = useState<string[]>(pod?.juniors.map(j => j.userId) ?? [])
  const [from, setFrom] = useState(view.nextMonth)
  const toggle = (id: string) => setPicked(list => (list.includes(id) ? list.filter(x => x !== id) : [...list, id]))
  const hasRun = !!pod && pod.effectiveFrom < from
  return (
    <section className={s.panel} aria-label={pod ? `Change ${pod.name}` : 'New pod'}>
      <div className={s.formSection}>
        <h2>{pod ? `Change ${pod.name}` : 'New pod'}</h2>
        <div className={s.field}>
          <label htmlFor="pod-name">Name</label>
          <input id="pod-name" className={s.input} value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="for example Pod A" />
        </div>
        <div className={s.field}>
          <label htmlFor="pod-senior">Senior</label>
          <select id="pod-senior" className={s.input} value={seniorId} onChange={e => setSeniorId(e.target.value)}>
            <option value="">Choose the senior</option>
            {seniors.map(p => <option key={p.userId} value={p.userId}>{p.name ?? 'Unnamed'}</option>)}
          </select>
          {seniors.length === 0 && <div className={s.hint}>No senior is on the scheme yet. Add one first.</div>}
        </div>
        <fieldset className={s.field} style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={{ fontSize: 13, fontWeight: 600 }}>Juniors</legend>
          {juniors.length === 0 && <div className={s.hint}>No junior is on the scheme yet. Add some first.</div>}
          {juniors.map(p => (
            <label key={p.userId} className={`${s.option} ${picked.includes(p.userId) ? s.optionOn : ''}`} style={{ alignItems: 'center' }}>
              <input type="checkbox" checked={picked.includes(p.userId)} onChange={() => toggle(p.userId)} className={s.radio} />
              <span className={s.optionName}>{p.name ?? 'Unnamed'}</span>
              {p.inPod && !pod?.juniors.some(j => j.userId === p.userId) && <span className={s.optionDesc}>already in a pod</span>}
            </label>
          ))}
        </fieldset>
        <div className={s.field}>
          <label htmlFor="pod-from">{pod ? 'The change takes effect from' : 'The pod starts'}</label>
          <MonthSelect id="pod-from" value={from} onChange={setFrom} view={view} />
          {hasRun && <div className={s.hint}>{pod?.name} has already run, so it stops the month before and a new pod starts then. Past months keep the pod they had.</div>}
          {pod && !hasRun && <div className={s.hint}>This pod has not begun before that month, so it is changed where it stands.</div>}
        </div>
        <div className={s.actions}>
          <button className={`${s.btn} ${s.btnPrimary}`} type="button" disabled={busy || !name.trim() || !seniorId || picked.length === 0}
            onClick={() => run(() => savePodRequest({ podId: pod?.id ?? null, name, seniorId, juniorIds: picked, from }), pod ? 'The pod is changed.' : 'The pod is made.')}>{pod ? 'Save the change' : 'Make the pod'}</button>
          <button className={s.btn} type="button" onClick={close} disabled={busy}>Cancel</button>
        </div>
      </div>
    </section>
  )
}

function EndPod({ pod, view, busy, run, close }: FormProps & { pod: TeamPod }) {
  const [from, setFrom] = useState(view.nextMonth)
  const never = pod.effectiveFrom >= from
  return (
    <section className={`${s.panel} ${s.confirm}`} aria-label={`End ${pod.name}`}>
      <h2 style={{ margin: 0 }}>End {pod.name}</h2>
      <div className={s.field}>
        <label htmlFor="end-from">The pod stops from</label>
        <MonthSelect id="end-from" value={from} onChange={setFrom} view={view} />
      </div>
      <div className={s.hint}>
        {never
          ? `${pod.name} has not begun before ${monthLabel(from)}, so it is removed.`
          : `${pod.name} keeps its months up to ${monthLabel(shiftMonth(from, -1))}. From ${monthLabel(from)} its juniors are in no pod.`}
      </div>
      <div className={s.actions}>
        <button className={`${s.btn} ${s.btnPrimary}`} type="button" disabled={busy}
          onClick={() => run(() => endPodRequest({ podId: pod.id, from }), never ? 'The pod is removed.' : 'The pod now stops from that month.')}>Yes, end it</button>
        <button className={s.btn} type="button" onClick={close} disabled={busy}>Keep it</button>
      </div>
    </section>
  )
}
