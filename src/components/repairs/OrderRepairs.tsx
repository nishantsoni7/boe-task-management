'use client'

import { useQuery } from '@tanstack/react-query'
import { AppLink } from '@/components/ui/AppLink'
import { STATUS, issueTitle, type Status } from '@/lib/repairs/repairs'
import { REPAIRS_KEY, type Supabase } from './data'
import styles from './repairs.module.css'

type Row = { id: string; order_number: string; product_code: string | null; status: Status }

/** The Order page's one row: this order's repair issues, and a way to report one. Nothing for a person without Repairs. */
export function OrderRepairs({ supabase, orderId, orderNumber }: { supabase: Supabase; orderId: string; orderNumber: string }) {
  const { data, isError } = useQuery({
    queryKey: [REPAIRS_KEY, 'order', orderId],
    queryFn: async () => {
      const [view, report] = await Promise.all(['view', 'create'].map(p_action => supabase.rpc('repairs_can', { p_action })))
      if (view.data !== true) return null
      const { data: rows, error } = await supabase.from('repair_issues').select('id,order_number,product_code,status').eq('order_id', orderId).order('number')
      if (error) throw new Error(error.message)
      return { rows: rows as Row[], canReport: report.data === true }
    },
  })
  if (isError) return <section className={`${styles.panel} ${styles.order}`}><h2>Repairs</h2><span className={styles.muted}>Could not be read. Reload the page.</span></section>
  if (!data || (!data.rows.length && !data.canReport)) return null
  return (
    <section className={`${styles.panel} ${styles.order}`}>
      <h2>Repairs</h2>
      {data.rows.length
        ? <ul>{data.rows.map(r => <li key={r.id}><AppLink href={`/repairs/${r.id}`}>{issueTitle(r)} <span className={`boe-badge ${STATUS[r.status].badge}`}>{STATUS[r.status].label}</span></AppLink></li>)}</ul>
        : <span className={styles.muted}>None reported</span>}
      {data.canReport && <AppLink className="boe-btn boe-btn-text" href={`/repairs/new?order=${encodeURIComponent(orderNumber)}`}>Report an issue</AppLink>}
    </section>
  )
}
