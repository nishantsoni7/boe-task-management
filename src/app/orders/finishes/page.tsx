'use client'

// FINISHES FOR OPERATIONS (20271067000000): every finish that waits for Operations, across Orders, and the Orders whose list is complete.
// The database returns only the Orders this person answers for (order_finish_my_work).

import { useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { AppLink as Link } from '@/components/ui/AppLink'
import { OrdersLayout } from '@/components/layout/OrdersLayout'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { formatOrderOperationalNumber } from '@/lib/orders/orderProductCodes'
import { MATERIAL_LABEL, many, onlyToReceive, optionCodes, optionNames, picturePaths, pieces, shownOption, where } from '@/lib/orders/finishApprovals'
import { acceptFinishes, finishWorkKey, readFinishWork, signFinishPictures, type OpsWorkItem } from '@/lib/orders/finishApprovalsApi'
import { OpsActions, opsLine } from '@/components/orders/finishes/OpsActions'
import { cx, Shade } from '@/components/orders/finishes/parts'
import s from '@/components/orders/finishes/finishes.module.css'

export default function OperationsFinishesPage() {
  const { profile } = usePermissionContext()
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const work = useQuery({ queryKey: finishWorkKey, queryFn: () => readFinishWork(supabase), staleTime: 30_000 })
  const paths = useMemo(() => picturePaths(work.data?.ops ?? []), [work.data])
  const pics = useQuery({ queryKey: ['order-finish-pictures', 'ops', paths], enabled: paths.length > 0, staleTime: 45 * 60_000, queryFn: () => signFinishPictures(supabase, paths), placeholderData: old => old })
  const ops = work.data?.ops ?? [], ready = work.data?.ready ?? []
  const arriving = ops.filter(i => onlyToReceive(i, i.qty)), check = ops.filter(i => i.state !== 'ops_problem' && !arriving.includes(i)), raised = ops.filter(i => i.state === 'ops_problem')
  const orderHref = (id: string) => `/orders/${id}?view=approvals`
  const row = (i: OpsWorkItem) => (
    <div key={i.id} className={s.todo}>
      <Shade option={shownOption(i)} urls={pics.data ?? {}} />
      <div className={s.todoText}><b>{optionNames(i)}{optionCodes(i) ? `, ${optionCodes(i)}` : ''}</b>
        <div><Link href={orderHref(i.order_id)}>Order {formatOrderOperationalNumber(i.display_number)}</Link>{i.client_name ? `, ${i.client_name}` : ''} · {where(i.product, i.part)} · {MATERIAL_LABEL[i.material]} · {pieces(i.qty)}</div>
        <div style={{ color: 'inherit', fontWeight: 600 }}>{opsLine(i, i.qty)}</div></div>
      {i.state !== 'ops_problem' && <OpsActions item={i} product={i.product} qty={i.qty} submissionId={i.submission_id} onDone={() => work.refetch()} />}
    </div>
  )
  return (
    <OrdersLayout profile={profile} title="Approvals for Operations" subtitle="What Sales and clients wait for from you" onSignOut={async () => { await supabase.auth.signOut(); router.replace('/login') }} onRefresh={async () => { await work.refetch() }}>
      <div className={s.wrap} style={{ padding: 0 }}>
        {work.isError ? <div role="alert" className={s.err}>{work.error.message} <button type="button" className={s.link} onClick={() => void work.refetch()}>Try again</button></div>
          : !work.data ? <p role="status" className={s.mut}>Loading…</p> : <>
            <div className={s.counts} style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
              <div className={cx(s.count, s.ops)}><b>{check.length}</b><span>To answer</span><small>Your turn</small></div>
              <div className={cx(s.count, s.sales)}><b>{raised.length}</b><span>Problems raised</span><small>Sales is fixing them</small></div>
              <div className={cx(s.count, s.done)}><b>{ready.length}</b><span>Ready to make</span><small>Nothing is pending</small></div>
            </div>
            <div className={s.box}><h3 style={{ paddingBottom: 8 }}>To answer</h3>{check.length ? check.map(row) : <p className={s.mut}>Nothing waits for you.</p>}</div>
            {ready.length > 0 && <div className={s.box}><h3 style={{ paddingBottom: 8 }}>{many(ready.length, 'order')} fully approved by the client</h3>
              {ready.map(o => <ReadyRow key={o.submission_id} href={orderHref(o.order_id)} label={`Order ${formatOrderOperationalNumber(o.number)}`} client={o.client} accept={async () => { await acceptFinishes(supabase, o.submission_id); await work.refetch() }} />)}</div>}
            {arriving.length > 0 && <div className={s.box}><h3 style={{ paddingBottom: 8 }}>Waiting for the client’s material</h3>{arriving.map(row)}</div>}
            {raised.length > 0 && <div className={s.box}><h3 style={{ paddingBottom: 8 }}>Problems you raised</h3>{raised.map(row)}</div>}
          </>}
      </div>
    </OrdersLayout>
  )
}

function ReadyRow({ href, label, client, accept }: { href: string; label: string; client: string | null; accept: () => Promise<void> }) {
  return (
    <div className={s.todo}>
      <div className={s.todoText}><b>{label}</b><div>{client}</div></div>
      <div className={s.acts}><Link className={s.btn} href={href}>See the list</Link>
        <button type="button" className={cx(s.btn, s.pri)} onClick={e => { const b = e.currentTarget; b.disabled = true; accept().catch((x: Error) => { b.disabled = false; window.alert(x.message) }) }}>Accept</button></div>
    </div>
  )
}
