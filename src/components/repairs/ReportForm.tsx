'use client'

import { useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { cityName } from '@/lib/repairs/repairs'
import { RepairsLayout } from './RepairsLayout'
import { MediaPicker, Picture } from './parts'
import { REPAIRS_KEY, act, pictures, uploadPicks, usePicks, useRefresh, useRepairs } from './data'
import styles from './repairs.module.css'

type Order = { kind: 'boe' | 'old'; id: string; number: string; project: string; city: string | null }
type Product = { id: string; code: string | null; name: string; quantity: number | null }

/** Order, product, photos, what went wrong. Everything typed stays when the order is changed or an upload fails. */
export default function ReportForm() {
  const { supabase, profile, canReport, signOut } = useRepairs()
  const router = useRouter()
  const refresh = useRefresh()
  // The Order page opens this form with its own number.
  const given = useSearchParams().get('order') ?? ''
  const [search, setSearch] = useState(given)
  const [asked, setAsked] = useState(given)
  const [chosen, setChosen] = useState<Order | null>(null)
  const [cleared, setCleared] = useState(false)
  const [product, setProduct] = useState<Product | 'typed' | null>(null)
  const [filter, setFilter] = useState('')
  const [typed, setTyped] = useState('')
  const [city, setCity] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  const [pieces, setPieces] = useState('1')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const media = usePicks()

  useEffect(() => {
    const t = setTimeout(() => setAsked(search.trim()), 250)
    return () => clearTimeout(t)
  }, [search])

  const orders = useQuery({
    queryKey: [REPAIRS_KEY, 'orders', asked],
    enabled: canReport, placeholderData: keepPreviousData, staleTime: 60_000,
    queryFn: async () => (await act(supabase, 'repair_orders', { p_q: asked })) as Order[],
  })
  const order = chosen ?? (given && !cleared ? orders.data?.find(o => o.kind === 'boe' && o.number === given) : null) ?? null

  const products = useQuery({
    queryKey: [REPAIRS_KEY, 'products', order?.kind, order?.id],
    enabled: !!order, staleTime: 5 * 60_000,
    queryFn: async () => (await act(supabase, 'repair_products', { p_kind: order!.kind, p_order: order!.id })) as Product[],
  })
  const images = useQuery({
    queryKey: [REPAIRS_KEY, 'product-pictures', order?.kind, order?.id],
    enabled: !!order, staleTime: 30 * 60_000,
    queryFn: () => pictures({ kind: order!.kind, order: order!.id }),
  })
  const list = products.data ?? []
  const typing = product === 'typed' || (!!products.data && !list.length)
  const picked = typeof product === 'object' ? product : null
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean)
  const offered = list.filter(p => words.every(w => `${p.code ?? ''} ${p.name}`.toLowerCase().includes(w)))
  const most = picked?.quantity && picked.quantity > 0 ? Math.trunc(picked.quantity) : null
  const cityNow = city ?? cityName(order?.city)

  const change = () => { setChosen(null); setCleared(true); setProduct(null); setFilter(''); setCity(null) }

  async function send() {
    if (busy || !order) return
    const count = Number(pieces)
    const bad = typing && !typed.trim() ? 'Write which product it is.'
      : !problem.trim() ? 'Describe the problem.'
      : !Number.isInteger(count) || count < 1 ? 'Write how many pieces.'
      : most && count > most ? `The order has only ${most} pieces.`
      : !cityNow.trim() ? 'Write the city.' : ''
    setError(bad)
    if (bad) return
    setBusy('Saving…')
    try {
      const paths = await uploadPicks(supabase, media.picks, setBusy)
      const id = await act(supabase, 'repair_report', {
        p_kind: order.kind, p_order: order.id, p_product: typing ? null : picked!.id, p_product_name: typing ? typed : null,
        p_city: cityName(cityNow), p_pieces: count, p_problem: problem, p_media: paths,
      })
      await refresh()
      router.replace(`/repairs/${id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'It could not be saved. Try again.')
      setBusy('')
    }
  }

  return (
    <RepairsLayout supabase={supabase} canReport={canReport} profile={profile} onSignOut={signOut} title="Report an issue">
      <div className={styles.report}>
        <section className={`${styles.panel} ${styles.pad}`}>
          <div className={styles.head}>
            <h2>Which order?</h2>
            {order && <button type="button" className="boe-btn boe-btn-text" onClick={change} disabled={!!busy}>Change</button>}
          </div>
          {order ? <div><b>{order.number} {order.project}</b>{order.kind === 'old' && <div className={styles.muted}>Old ClickUp order</div>}</div> : (
            <>
              <input className="boe-input" type="search" aria-label="Order number or project name" placeholder="Order number or project name"
                value={search} onChange={e => setSearch(e.target.value)} />
              {orders.error && <div className={styles.error} role="alert">The orders could not be read. Reload the page.</div>}
              <ul className={styles.orders} aria-busy={orders.isFetching}>
                {(orders.data ?? []).map(o => (
                  <li key={o.id}>
                    <button type="button" onClick={() => setChosen(o)}>
                      <b>{o.number}</b> {o.project}{o.city && <span className={styles.muted}>, {cityName(o.city)}</span>}
                    </button>
                  </li>
                ))}
              </ul>
              {orders.data && !orders.data.length && <div className={styles.muted}>No order matches. Try only the number, or one word of the project.</div>}
            </>
          )}
        </section>

        {order && (
          <section className={`${styles.panel} ${styles.pad}`}>
            <div className={styles.head}>
              <h2>Which product?</h2>
              {picked && list.length > 1 && <button type="button" className="boe-btn boe-btn-text" onClick={() => setProduct(null)} disabled={!!busy}>Change</button>}
            </div>
            {products.isPending && <div className={styles.muted}>Loading products…</div>}
            {products.error && <div className={styles.error} role="alert">The products could not be read. Reload the page.</div>}
            {!typing && !picked && list.length > 12 && (
              <input className="boe-input" type="search" aria-label="Find a product" placeholder="Find by code or name" value={filter} onChange={e => setFilter(e.target.value)} />
            )}
            {!typing && (
              <div className={styles.products}>
                {(picked ? [picked] : offered).map(p => (
                  <button key={p.id} type="button" aria-pressed={picked?.id === p.id} onClick={() => setProduct(p)} disabled={!!busy}>
                    <Picture url={images.data?.[p.id]} />
                    <span><b>{p.code ?? p.name}</b>{p.code && <><br />{p.name}</>}</span>
                  </button>
                ))}
              </div>
            )}
            {!typing && !picked && !!list.length && (
              <button type="button" className="boe-btn boe-btn-text" onClick={() => setProduct('typed')}>It is not in this list</button>
            )}
            {typing && (
              <label className={styles.field}>
                {list.length ? 'Product' : 'This order has no product list. Write the product'}
                <input className="boe-input" value={typed} maxLength={200} onChange={e => setTyped(e.target.value)} placeholder="For example: dining chair, cane back" />
              </label>
            )}
            {product === 'typed' && !!list.length && <button type="button" className="boe-btn boe-btn-text" onClick={() => setProduct(null)}>Choose from the list</button>}
          </section>
        )}

        {order && (picked || typing) && (
          <section className={`${styles.panel} ${styles.pad} ${styles.form}`}>
            <h2>What went wrong?</h2>
            <MediaPicker media={media} hint="What the client sent you." disabled={!!busy} />
            <label className={styles.field}>
              Describe the problem
              <textarea className="boe-input" rows={3} value={problem} maxLength={3000} onChange={e => setProblem(e.target.value)} placeholder="For example: back leg cracked near the joint" />
            </label>
            <div className={styles.pair}>
              <label className={styles.field}>
                {most ? `How many pieces, out of ${most}?` : 'How many pieces?'}
                <input className="boe-input" type="number" min={1} max={most ?? undefined} inputMode="numeric" value={pieces} onChange={e => setPieces(e.target.value)} />
              </label>
              <label className={styles.field}>
                City
                <input className="boe-input" value={cityNow} maxLength={80} onChange={e => setCity(e.target.value)} />
              </label>
            </div>
            {error && <div className={styles.error} role="alert">{error}</div>}
            {busy && <div className={styles.muted} role="status">{busy}</div>}
            <div className={styles.end}>
              <button type="button" className="boe-btn boe-btn-primary" onClick={send} disabled={!!busy}>Report issue</button>
            </div>
          </section>
        )}
      </div>
    </RepairsLayout>
  )
}
