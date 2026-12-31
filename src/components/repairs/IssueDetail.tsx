'use client'

import { useRef, useState } from 'react'
import { formatINR } from '@/lib/currency'
import { istToday } from '@/lib/istDate'
import { ENTRY_TAG, STATUS, WHO_LABEL, isLate, issueTitle, mayStart, readVendor, vendorOf, type Issue, type Vendor } from '@/lib/repairs/repairs'
import { formatDateTime, formatShortDate, initials } from '@/lib/ui'
import { RepairsLayout } from './RepairsLayout'
import { FormDialog, MediaPicker, Picture, Tel, Thumbs, Viewer } from './parts'
import { VendorFields } from './VendorFields'
import { act, uploadPicks, useIssue, useLayer, usePeople, usePicks, useRefresh, useRepairs, useVendors, type Supabase } from './data'
import styles from './repairs.module.css'

export default function IssueDetail({ id }: { id: string }) {
  const { supabase, profile, canReport, canHandle, canApprove, signOut } = useRepairs()
  const { data, error, isPending } = useIssue(supabase, id)
  const people = usePeople(supabase).data ?? []
  const refresh = useRefresh()
  const form = useLayer('form')
  const viewer = useLayer('photo')
  const [say, setSay] = useState('')
  const [ask, setAsk] = useState('')
  const [busy, setBusy] = useState('')
  const [problem, setProblem] = useState('')
  const media = usePicks()
  const box = useRef<HTMLTextAreaElement>(null)

  const issue = data?.issue
  if (!issue) {
    return (
      <RepairsLayout supabase={supabase} canReport={canReport} profile={profile} onSignOut={signOut} title="Repair issue">
        {error && <div className={styles.error} role="alert">The issue could not be loaded. Reload the page. ({error.message})</div>}
        {isPending && <div className={styles.muted}>Loading…</div>}
        {data && <div className={`${styles.panel} ${styles.empty}`}>This issue does not exist, or it is not shared with you.</div>}
      </RepairsLayout>
    )
  }

  const open = issue.status !== 'resolved'
  const late = isLate(issue, istToday())
  const name = (p: { full_name: string | null } | null) => p?.full_name ?? 'A past member'
  const refused = issue.status === 'to_plan' && issue.approval_due ? data.entries.findLast(e => e.kind === 'rejected') : undefined
  const question = open ? data.entries.findLast(e => e.asked === profile?.id && !e.answered_at) : undefined
  const approvers = people.filter(p => p.approves).map(p => p.name)
  const money = issue.cost ? formatINR(issue.cost) : 'No cost'
  const args = { p_issue: issue.id, p_version: issue.version }

  // The comment box is kept until its words are saved, whichever button sends them.
  async function run(work: () => Promise<unknown>) {
    if (busy) return
    setProblem('')
    setBusy('Saving…')
    try {
      await work()
      await refresh()
      setSay(''); setAsk(''); media.clear()
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'It could not be saved. Try again.')
      await refresh()
    } finally { setBusy('') }
  }
  const comment = async () => {
    const paths = await uploadPicks(supabase, media.picks, setBusy)
    await act(supabase, 'repair_comment', { p_issue: issue.id, p_body: say, p_asked: ask || null, p_media: paths })
  }
  const approve = () => run(async () => {
    // A photo or a question travels as its own comment; plain words go with the approval.
    const own = media.picks.length > 0 || !!ask
    if (own) await comment()
    await act(supabase, 'repair_decide', { ...args, p_ok: true, p_note: own ? null : say })
  })
  const reply = () => { box.current?.scrollIntoView({ block: 'center' }); box.current?.focus() }

  const headerAction = !canHandle ? null
    : issue.status === 'to_plan' ? <button type="button" className="boe-btn boe-btn-primary" onClick={() => form.open('plan')}>{issue.plan ? 'Change the plan' : 'Plan the repair'}</button>
    : issue.status === 'repair' ? <button type="button" className="boe-btn boe-btn-primary" onClick={() => form.open('resolve')}>Mark as resolved</button>
    : issue.status === 'resolved' ? <button type="button" className="boe-btn boe-btn-secondary" onClick={() => form.open('reopen')}>Open again</button> : null

  return (
    <RepairsLayout supabase={supabase} canReport={canReport} profile={profile} onSignOut={signOut} actions={headerAction}
      title={<>{issueTitle(issue)} <span className={`boe-badge ${STATUS[issue.status].badge} ${styles.titleBadge}`}>{STATUS[issue.status].label}</span></>}
      subtitle={`${issue.project}, ${issue.city}. Issue ${issue.number}`}
    >
      {issue.status === 'approval' && (
        <section className={`${styles.panel} ${styles.ask}`}>
          <div>
            <h2>{canApprove ? `${name(issue.planner)} asks for your approval` : `Waiting for ${approvers.join(' or ') || 'approval'}`}</h2>
            <p><b>{money}</b>, {vendorOf(issue)}, finish by {formatShortDate(issue.finish_by!)}. {issue.plan}</p>
            {issue.vendor && <Tel phone={issue.vendor.phone} />}
          </div>
          <div className={styles.askEnd}>
            {canHandle && <button type="button" className="boe-btn boe-btn-text" onClick={() => form.open('plan')} disabled={!!busy}>Change</button>}
            {canApprove && <button type="button" className="boe-btn boe-btn-danger" onClick={() => form.open('reject')} disabled={!!busy}>Reject</button>}
            {canApprove && <button type="button" className="boe-btn boe-btn-primary" onClick={approve} disabled={!!busy}>Approve</button>}
          </div>
        </section>
      )}
      {refused && (
        <section className={`${styles.panel} ${styles.ask} ${styles.refused}`}>
          <div><h2>{name(refused.writer)} rejected this plan</h2><p>{refused.body}</p></div>
        </section>
      )}
      {question && (
        <section className={`${styles.panel} ${styles.ask}`}>
          <div><h2>{name(question.writer)} asks you</h2><p>{question.body}</p></div>
          <div className={styles.askEnd}><button type="button" className="boe-btn boe-btn-secondary" onClick={reply}>Reply</button></div>
        </section>
      )}

      <div className={styles.two}>
        <div className={styles.column}>
          <section className={`${styles.panel} ${styles.pad}`}>
            <div className={styles.product}>
              <Picture url={data.picture} className={styles.bigPic} />
              <div>
                <h2>{issue.product_name}</h2>
                <div className={styles.muted}>{issue.pieces}{issue.ordered_qty && issue.ordered_qty > 0 ? ` of ${Math.trunc(issue.ordered_qty)}` : ''} {issue.pieces === 1 && !issue.ordered_qty ? 'piece' : 'pieces'}</div>
                <p className={styles.words}>{issue.problem}</p>
              </div>
            </div>
            <Thumbs items={data.media.filter(m => !m.entry_id)} onOpen={viewer.open} />
            {!data.media.some(m => !m.entry_id) && <p className={styles.muted}>No photo or video with the report.</p>}
            <p className={styles.muted}>Reported by {name(issue.reporter)}, {formatDateTime(issue.created_at)}</p>
          </section>

          <section className={`${styles.panel} ${styles.pad}`}>
            <h2>Comments</h2>
            {!data.entries.length && <p className={styles.muted}>Nothing yet.</p>}
            {data.entries.map(e => {
              const tag = e.kind === 'comment' ? null : ENTRY_TAG[e.kind]
              return (
                <div key={e.id} className={styles.entry}>
                  <span className={styles.avatar} aria-hidden="true">{initials(name(e.writer))}</span>
                  <div>
                    <b>{name(e.writer)}</b> <span className={styles.muted}>{formatDateTime(e.created_at)}</span>{' '}
                    {tag && <span className={`boe-badge ${tag.badge}`}>{tag.label}</span>}
                    {e.asked && <span className={`boe-badge ${e.answered_at ? 'boe-badge-pending' : 'boe-badge-waiting'}`}>To {name(e.target)}</span>}
                    {e.body && <p className={styles.words}>{e.body}</p>}
                    <Thumbs items={data.media.filter(m => m.entry_id === e.id)} onOpen={viewer.open} />
                  </div>
                </div>
              )
            })}
            <div className={styles.say}>
              <textarea ref={box} className="boe-input" rows={2} aria-label="Your comment" placeholder="Write a comment" maxLength={3000}
                value={say} onChange={e => setSay(e.target.value)} disabled={!!busy} />
              {problem && <div className={styles.error} role="alert">{problem}</div>}
              {busy && <div className={styles.muted} role="status">{busy}</div>}
              <div className={styles.sayEnd}>
                <MediaPicker media={media} small disabled={!!busy} />
                {open && (
                  <select className="boe-input" aria-label="Ask someone to reply" value={ask} onChange={e => setAsk(e.target.value)} disabled={!!busy}>
                    <option value="">Ask someone</option>
                    {people.filter(p => p.id !== profile?.id).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                )}
                <button type="button" className="boe-btn boe-btn-primary" disabled={!!busy}
                  onClick={() => say.trim() || (media.picks.length && !ask) ? run(comment) : (setProblem('Write a comment first.'), box.current?.focus())}>
                  Post
                </button>
              </div>
            </div>
          </section>
        </div>

        <div className={styles.column}>
          {issue.status !== 'approval' && (
            <section className={`${styles.panel} ${styles.pad}`}>
              <div className={styles.head}>
                <h2>Repair plan</h2>
                {canHandle && issue.status === 'repair' && <button type="button" className="boe-btn boe-btn-text" onClick={() => form.open('plan')}>Change</button>}
              </div>
              {issue.plan ? (
                <>
                  <dl className={styles.facts}>
                    <dt>Who</dt><dd><b>{vendorOf(issue)}</b>{issue.vendor && <><br /><Tel phone={issue.vendor.phone} /></>}</dd>
                    <dt>Finish by</dt><dd className={late ? styles.late : undefined}>{formatShortDate(issue.finish_by!)}{late && ', late'}</dd>
                    {!!issue.cost && <><dt>Cost</dt><dd>{money}{issue.approved_cost !== null && issue.cost <= issue.approved_cost && ', approved'}</dd></>}
                  </dl>
                  <p className={styles.words}>{issue.plan}</p>
                </>
              ) : <p className={styles.muted}>{canHandle ? 'Not planned yet.' : 'Customer service will plan this.'}</p>}
              {canHandle && issue.status === 'to_plan' && <button type="button" className="boe-btn boe-btn-text" onClick={() => form.open('resolve')}>Close without a repair</button>}
            </section>
          )}
          <section className={`${styles.panel} ${styles.pad}`}>
            <h2>Order and client</h2>
            <dl className={styles.facts}>
              <dt>Order</dt><dd>{issue.order_number} {issue.project}</dd>
              {data.contact?.salesperson && <><dt>Salesperson</dt><dd>{data.contact.salesperson}</dd></>}
              {data.contact?.phone && <><dt>Client</dt><dd>{data.contact.name && <>{data.contact.name}<br /></>}<Tel phone={data.contact.phone} /></dd></>}
            </dl>
          </section>
        </div>
      </div>

      {viewer.value && <Viewer items={data.media} at={viewer.value} onMove={viewer.swap} onClose={viewer.close} />}
      {form.value === 'plan' && canHandle && open && (
        <PlanDialog supabase={supabase} issue={issue} onClose={form.close} onSaved={async () => { await refresh(); form.close() }} />
      )}
      {form.value === 'reject' && canApprove && issue.status === 'approval' && (
        <FormDialog title="Reject the plan" onClose={form.close} buttons={[{ label: 'Reject', value: 'no' }]}
          onSend={async f => {
            await act(supabase, 'repair_decide', { ...args, p_ok: false, p_note: f.get('why') })
            await refresh(); form.close()
          }}>
          <label className={styles.field}>What should they do instead?<textarea className="boe-input" name="why" rows={3} maxLength={3000} /></label>
        </FormDialog>
      )}
      {form.value === 'reopen' && canHandle && !open && (
        <FormDialog title="Open again" onClose={form.close} buttons={[{ label: 'Open again', value: 'yes' }]}
          onSend={async f => {
            await act(supabase, 'repair_reopen', { ...args, p_reason: f.get('why') })
            await refresh(); form.close()
          }}>
          <label className={styles.field}>What happened?<textarea className="boe-input" name="why" rows={3} maxLength={3000} /></label>
        </FormDialog>
      )}
      {form.value === 'resolve' && canHandle && (issue.status === 'repair' || issue.status === 'to_plan') && (
        <ResolveDialog supabase={supabase} issue={issue} onClose={form.close} onSaved={async () => { await refresh(); form.close() }} />
      )}
    </RepairsLayout>
  )
}

type DialogProps = { supabase: Supabase; issue: Issue; onClose: () => void; onSaved: () => Promise<void> }

function ResolveDialog({ supabase, issue, onClose, onSaved }: DialogProps) {
  const media = usePicks()
  const repaired = issue.status === 'repair'
  return (
    <FormDialog title={repaired ? 'Mark as resolved' : 'Close without a repair'} onClose={onClose} buttons={[{ label: repaired ? 'Mark as resolved' : 'Close the issue', value: 'yes' }]}
      onSend={async (f, _, progress) => {
        if (!String(f.get('result')).trim()) throw new Error('Write how it ended.')
        const paths = await uploadPicks(supabase, media.picks, progress)
        await act(supabase, 'repair_resolve', { p_issue: issue.id, p_version: issue.version, p_result: f.get('result'), p_media: paths })
        await onSaved()
      }}>
      <label className={styles.field}>How did it end?<textarea className="boe-input" name="result" rows={3} maxLength={3000} /></label>
      {repaired && <MediaPicker media={media} hint="The finished repair." />}
    </FormDialog>
  )
}

function PlanDialog({ supabase, issue, onClose, onSaved }: DialogProps) {
  const { data: vendors, isPending } = useVendors(supabase)
  const [who, setWho] = useState(issue.vendor?.id ?? issue.who ?? '')
  const here = (vendors ?? []).filter(v => v.city === issue.city)
  const elsewhere = (vendors ?? []).filter(v => v.city !== issue.city).sort((a, b) => a.city.localeCompare(b.city))
  const option = (v: Vendor, city: boolean) => <option key={v.id} value={v.id}>{v.name}{city && `, ${v.city}`} ({v.skills.join(', ')})</option>
  const running = issue.status === 'repair'
  const askFor = { label: issue.status === 'approval' ? 'Send again' : 'Ask for approval', value: 'ask' }

  return (
    <FormDialog title="Repair plan" onClose={onClose}
      // Enter presses the first button, so it can never start a repair that has not started.
      buttons={!mayStart(issue) ? [askFor] : running ? [{ label: 'Save', value: 'go' }, askFor] : [askFor, { label: 'Start without approval', value: 'go' }]}
      onSend={async (f, value) => {
        const vendor = who === 'new' ? readVendor(f, issue.city) : null
        if (typeof vendor === 'string') throw new Error(vendor)
        const cost = String(f.get('cost') ?? '').replace(/[,\s₹]/g, '')
        if (cost && !/^\d{1,8}$/.test(cost)) throw new Error('Write the cost in whole rupees.')
        await act(supabase, 'repair_plan', {
          p_issue: issue.id, p_version: issue.version,
          p_who: who === 'team' || who === 'part' ? who : who ? 'vendor' : null,
          p_vendor: ['team', 'part', 'new', ''].includes(who) ? null : who, p_new_vendor: vendor,
          p_plan: f.get('plan'), p_finish_by: f.get('date') || null, p_cost: cost ? Number(cost) : null, p_ask: value === 'ask',
        })
        await onSaved()
      }}>
      <label className={styles.field}>
        Who will repair it?
        <select className="boe-input" value={who} onChange={e => setWho(e.target.value)} disabled={isPending}>
          <option value="">Choose</option>
          <optgroup label={`Vendors in ${issue.city}`}>
            {here.map(v => option(v, false))}
            <option value="new">+ New vendor in {issue.city}</option>
          </optgroup>
          <optgroup label="Us"><option value="team">{WHO_LABEL.team}</option><option value="part">{WHO_LABEL.part}</option></optgroup>
          {!!elsewhere.length && <optgroup label="Vendors in other cities">{elsewhere.map(v => option(v, true))}</optgroup>}
        </select>
      </label>
      {who === 'new' && <VendorFields />}
      <label className={styles.field}>What will be done?<textarea className="boe-input" name="plan" rows={3} maxLength={3000} defaultValue={issue.plan ?? ''} /></label>
      <div className={styles.pair}>
        <label className={styles.field}>Finish by<input className="boe-input" name="date" type="date" min={istToday()} defaultValue={issue.finish_by ?? ''} /></label>
        <label className={styles.field}>Cost in ₹ (if any)<input className="boe-input" name="cost" inputMode="numeric" defaultValue={issue.cost ?? ''} /></label>
      </div>
      {running && issue.approved_cost !== null && <p className={styles.muted}>Approved up to {formatINR(issue.approved_cost)}. A higher cost needs approval again.</p>}
    </FormDialog>
  )
}
