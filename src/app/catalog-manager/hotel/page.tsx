'use client'

// Hotel Catalog: every collection, shared with the team. A collection is one hotel room design: it starts with
// one bed (step 1), and the room set is built from that bed once it is locked (later steps).
//
// Owner, 25 Dec 2026: each card says which pieces are still pending, and collections are ticked here for a catalogue. What is
// ticked is in the address (?ids=), so the Create catalogue screen gets it, and it is still there on the way back.
//
// Owner, 26 Dec 2026: the beds are sorted under categories (Cane, Upholstery, Wood; a bed can be in several). The open one is in
// the address too (?category=). Any collection can be ticked, to sort many at once; only locked beds go in a catalogue.

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { BookOpen, Plus, Settings2, Tag, Trash2 } from 'lucide-react'
import { LoadingScreen } from '@/components/ui/atoms'
import { AppLink as Link } from '@/components/ui/AppLink'
import { HotelCatalogLayout } from '@/components/catalogManager/CatalogLayout'
import {
  EDITION_HINTS, EDITION_LABELS, type CatalogCategory, type CatalogCollectionCard, type Edition,
} from '@/lib/hotelCatalog/catalog'
import { piecesFor } from '@/lib/hotelCatalog/pieces'
import { ROOMS } from '@/lib/hotelCatalog/rooms'
import { ManageCategoriesModal, SortModal } from './CategoryModals'
import { DeleteCollectionModal } from './DeleteCollectionModal'
import { NewCollectionModal } from './NewCollectionModal'
import { errorOf, useCatalogSession } from './useCatalogSession'
import styles from './catalog.module.css'

type State = 'complete' | 'pending' | 'bed'
type Sort = 'ready' | 'new' | 'name'
/** The tab of the beds that are in no category. */
const UNSORTED = 'none'
const STATES: Record<State, string> = { complete: 'Complete', pending: 'Pieces pending', bed: 'Bed not locked' }
const stateOf = (c: CatalogCollectionCard): State => !c.lockedPictureId ? 'bed' : c.pending.length ? 'pending' : 'complete'
const total = (c: CatalogCollectionCard) => piecesFor(c.edition).length
const locked = (c: CatalogCollectionCard) => total(c) - c.pending.length
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
/** The first names, then how many more: a card says enough without growing long. */
const some = (names: string[]) => names.length > 5 ? `${names.slice(0, 4).join(', ')} and ${names.length - 4} more` : names.join(', ')

export default function HotelCatalogPage() {
  const router = useRouter()
  const { profile, canGenerate, canApprove, call, signOut } = useCatalogSession()
  const [collections, setCollections] = useState<CatalogCollectionCard[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [categories, setCategories] = useState<CatalogCategory[]>([])
  /** The category that is open: 'all', one of them, or UNSORTED. */
  const [asked, setAsked] = useState('all')
  const [sorting, setSorting] = useState<CatalogCollectionCard[] | null>(null)
  const [managing, setManaging] = useState(false)
  const [deleting, setDeleting] = useState<CatalogCollectionCard | null>(null)
  const [show, setShow] = useState<Edition | 'all'>('all')
  const [state, setState] = useState<State | 'all'>('all')
  const [sort, setSort] = useState<Sort>('ready')
  /** What the address holds: the ticked collections in the order they were ticked, and the pages of a catalogue being made. */
  const [ids, setIds] = useState<string[]>([])

  const load = useCallback(async () => {
    const res = await call('/api/image-editor/catalog/collections')
    if (!res) return
    if (!res.ok) { setError(await errorOf(res, 'The collections could not be loaded.')); setCollections([]); return }
    const json = (await res.json()) as { collections: CatalogCollectionCard[]; categories: CatalogCategory[] }
    setCollections(json.collections); setCategories(json.categories); setError(null)
  }, [call])

  // A fetch is started here; every setState in load() runs after its first await. The named local is the house
  // shape for a fetch-on-mount (react-hooks/set-state-in-effect cannot see through the await).
  // It does NOT wait for the profile: the two reads run side by side, so the page opens one round trip sooner.
  useEffect(() => {
    const startFetch = () => {
      const query = new URLSearchParams(window.location.search)
      setIds((query.get('ids') ?? '').split(',').filter(Boolean))
      setAsked(query.get('category') ?? 'all')
      void load()
    }
    startFetch()
  }, [load])

  const address = (change: (query: URLSearchParams) => void) => {
    const query = new URLSearchParams(window.location.search)
    change(query)
    window.history.replaceState(null, '', `${window.location.pathname}${query.size ? `?${query.toString().replaceAll('%2C', ',')}` : ''}`)
  }
  const pick = (next: string[]) => {
    setIds(next)
    address(query => { if (next.length) query.set('ids', next.join(',')); else { query.delete('ids'); query.delete('set') } })
  }
  const openCategory = (next: string) => {
    setAsked(next)
    address(query => { if (next === 'all') query.delete('category'); else query.set('category', next) })
  }
  // An old address can name a category that was deleted: everything is shown then.
  const category = asked === UNSORTED || categories.some(c => c.id === asked) ? asked : 'all'
  const isIn = (c: CatalogCollectionCard, key: string) => key === 'all' || (key === UNSORTED ? !c.categoryIds.length : c.categoryIds.includes(key))
  const byEdition = collections?.filter(c => show === 'all' || c.edition === show) ?? []
  const inEdition = byEdition.filter(c => isIn(c, category))
  const unsorted = byEdition.filter(c => isIn(c, UNSORTED)).length
  const tabs = [
    { key: 'all', label: 'All collections', n: byEdition.length },
    ...categories.map(c => ({ key: c.id, label: c.name, n: byEdition.filter(b => isIn(b, c.id)).length })),
    ...(categories.length && (unsorted || category === UNSORTED) ? [{ key: UNSORTED, label: 'Not sorted', n: unsorted }] : []),
  ]
  const namesOf = (c: CatalogCollectionCard) => categories.filter(k => c.categoryIds.includes(k.id)).map(k => k.name).join(', ')
  const shown = inEdition.filter(c => state === 'all' || stateOf(c) === state)
  if (sort === 'ready') shown.sort((a, b) => Number(!!b.lockedPictureId) - Number(!!a.lockedPictureId) || locked(b) / total(b) - locked(a) / total(a))
  if (sort === 'name') shown.sort((a, b) => a.name.localeCompare(b.name))
  const count = (s: State) => inEdition.filter(c => stateOf(c) === s).length
  const chosen = collections?.filter(c => ids.includes(c.id)) ?? []
  const ticked = chosen.filter(c => c.lockedPictureId)
  const free = shown.filter(c => !ids.includes(c.id))
  const left = ticked.reduce((n, c) => n + c.pending.length, 0)
  const master = (list: string[]) => {
    const kept = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('set') ? '&set=1' : ''
    return `/catalog-manager/hotel/master?ids=${list.join(',')}${kept}`
  }

  if (!profile) return <LoadingScreen message="Loading the Hotel Catalog..." />

  return (
    <HotelCatalogLayout
      profile={profile}
      title="Hotel Catalog"
      subtitle="One bed design, then the whole room set in the same look"
      onSignOut={signOut}
      actions={canGenerate ? <>
        <button className="boe-btn boe-btn-ghost" disabled={collections === null} onClick={() => setAdding(true)}><Plus />New collection</button>
        {!!collections?.some(c => c.lockedPictureId) && (
          <Link className="boe-btn boe-btn-primary" href="/catalog-manager/hotel/master" title="One PDF of every collection whose bed is locked"><BookOpen />Master catalogue</Link>
        )}
      </> : undefined}
    >
      <div className={styles.page}>
        {error && <div className="boe-alert-red" role="alert" style={{ marginBottom: 12, fontSize: 13 }}>{error}</div>}

        {!!collections?.length && <>
          <div className={styles.categories}>
            <div role="group" aria-label="Category">
              {tabs.map(t => (
                <button key={t.key} type="button" aria-pressed={category === t.key} onClick={() => openCategory(t.key)}>{t.label} <span>{t.n}</span></button>
              ))}
            </div>
            {canGenerate && <button type="button" className="boe-btn boe-btn-ghost" onClick={() => setManaging(true)}><Settings2 />Manage categories</button>}
          </div>
          <div className={styles.tools}>
            <button className={styles.tab} aria-pressed={state === 'all'} onClick={() => setState('all')}>All <span>{inEdition.length}</span></button>
            {(Object.keys(STATES) as State[]).map(s => (
              <button key={s} className={styles.tab} aria-pressed={state === s} onClick={() => setState(s)}>{STATES[s]} <span>{count(s)}</span></button>
            ))}
            <div className={styles.selects}>
              <select className="boe-input" aria-label="Edition" value={show} onChange={e => setShow(e.target.value as Edition | 'all')}>
                <option value="all">Both editions</option>
                {(['business', 'resort'] as const).map(e => <option key={e} value={e}>{EDITION_LABELS[e]}</option>)}
              </select>
              <select className="boe-input" aria-label="Order" value={sort} onChange={e => setSort(e.target.value as Sort)}>
                <option value="ready">Most complete first</option>
                <option value="new">Newest first</option>
                <option value="name">Name, A to Z</option>
              </select>
            </div>
          </div>
          {/* Owner, 5 Dec 2026: every bed has a Business hotel and a Resort edition, each with its own catalog. */}
          <p className={styles.hint}>
            {show === 'all' ? 'Not sure which edition a hotel needs? Send both. ' : `${EDITION_LABELS[show]}: ${EDITION_HINTS[show]} `}
            <Link href="/catalog-manager/hotel/sizes">Standard sizes</Link>
          </p>
        </>}

        {collections === null && <div className="boe-empty">Loading...</div>}

        {collections?.length === 0 && !error && (
          <div className="boe-card boe-empty">
            <p className="boe-empty-title">No collections yet</p>
            {canGenerate
              ? 'Start one with "New collection". You will need one or two photographs of the real bed.'
              : 'Collections made by the team will show here.'}
          </div>
        )}

        {!!collections?.length && shown.length === 0 && (
          <div className="boe-card boe-empty">
            {inEdition.length || category === 'all' ? 'No collection matches these filters.'
              : category === UNSORTED ? 'Every collection here is in a category.'
                : `No collection is in ${tabs.find(t => t.key === category)?.label} yet.${canGenerate ? ' Open "All collections" and press "Add to a category" on a bed.' : ''}`}
          </div>
        )}
        <div className={styles.grid}>
          {shown.map(c => {
            const s = stateOf(c), on = ids.includes(c.id), names = namesOf(c)
            return (
              <article key={c.id} className={`boe-card ${styles.card}`} data-ticked={on}>
                <Link href={`/catalog-manager/hotel/${c.id}`} className={styles.open}>
                  {c.coverUrl
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={c.coverUrl} alt="" loading="lazy" decoding="async" /> : <div className={styles.none}>No picture yet</div>}
                  <div className={styles.body}>
                    <div className={styles.title}><b title={c.name}>{c.name}</b><span>{EDITION_LABELS[c.edition]}</span></div>
                    <div className={styles.meter} aria-hidden>{piecesFor(c.edition).map((p, i) => <i key={p.key} data-done={i < locked(c)} />)}</div>
                    <div className={styles.count}>{locked(c)} of {total(c)} pieces locked</div>
                    <p className={styles.pending}>{c.pending.length ? <><b>Pending:</b> {some(c.pending)}</> : 'Every piece is locked.'}</p>
                  </div>
                </Link>
                {/* Beside the link, not inside it: a control in a link is not valid and would open the collection. */}
                {canGenerate && (
                  <label className={styles.tick} title="Select">
                    <input
                      type="checkbox" aria-label={`Select ${c.name}, ${EDITION_LABELS[c.edition]} edition`} checked={on}
                      onChange={() => pick(on ? ids.filter(id => id !== c.id) : [...ids, c.id])}
                    />
                  </label>
                )}
                <span className={styles.badge} data-state={s}>{s === 'pending' ? `${c.pending.length} pending` : STATES[s]}</span>
                {canGenerate ? (
                  <button type="button" className={styles.sort} data-empty={!names} title="Change its categories" onClick={() => setSorting([c])}>
                    <Tag size={15} aria-hidden /><span>{names || 'Add to a category'}</span>
                  </button>
                ) : names && <div className={styles.sort}><Tag size={15} aria-hidden /><span>{names}</span></div>}
                <div className={styles.foot}>
                  Room pictures: {c.rooms} of {ROOMS.length}
                  {canApprove && (
                    <button type="button" title="Delete collection" aria-label={`Delete ${c.name}, ${EDITION_LABELS[c.edition]} edition`} onClick={() => setDeleting(c)}><Trash2 size={17} /></button>
                  )}
                </div>
              </article>
            )
          })}
        </div>

        {chosen.length > 0 && canGenerate && (
          <div className={styles.bar} role="region" aria-label="Selected collections">
            <div aria-live="polite">
              <b>{plural(chosen.length, 'collection')} selected</b>
              <p>
                In a catalogue: {plural(ticked.reduce((n, c) => n + locked(c), 0), 'piece')}.
                {left > 0 && ` ${plural(left, 'pending piece')} ${left === 1 ? 'is' : 'are'} left out.`}
                {chosen.length > ticked.length && ` ${plural(chosen.length - ticked.length, 'collection')} with no locked bed ${chosen.length - ticked.length === 1 ? 'is' : 'are'} left out.`}
              </p>
            </div>
            {free.length > 0 && <button className="boe-btn boe-btn-ghost" onClick={() => pick([...ids, ...free.map(c => c.id)])}>Select {free.length} more</button>}
            <button className="boe-btn boe-btn-ghost" onClick={() => pick([])}>Clear</button>
            <button className="boe-btn boe-btn-ghost" onClick={() => setSorting(chosen)}><Tag />Set categories</button>
            {ticked.length > 0 && <Link className="boe-btn boe-btn-primary" href={master(ids)}><BookOpen />Create catalogue</Link>}
          </div>
        )}

        {adding && collections && (
          <NewCollectionModal
            beds={collections.filter(c => c.edition === 'resort' && c.lockedPictureId && !collections.some(b => b.pairOf === c.id))}
            call={call} onClose={() => setAdding(false)} onCreated={id => router.push(`/catalog-manager/hotel/${id}`)}
          />
        )}
        {sorting && (
          <SortModal
            collections={sorting} categories={categories} call={call} onClose={() => setSorting(null)}
            onChanged={() => void load()} onSaved={() => { setSorting(null); void load() }}
          />
        )}
        {managing && (
          <ManageCategoriesModal
            categories={categories} countOf={id => collections?.filter(c => c.categoryIds.includes(id)).length ?? 0}
            call={call} onClose={() => setManaging(false)} onChanged={load}
          />
        )}

        {deleting && (
          <DeleteCollectionModal
            collection={deleting}
            hasBusiness={!!collections?.some(c => c.pairOf === deleting.id)}
            call={call}
            onClose={() => setDeleting(null)}
            onDeleted={() => { setCollections(list => list?.filter(c => c.id !== deleting.id) ?? null); pick(ids.filter(id => id !== deleting.id)); setDeleting(null) }}
          />
        )}
      </div>
    </HotelCatalogLayout>
  )
}
