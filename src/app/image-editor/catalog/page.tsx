'use client'

// Hotel Catalog: every collection, shared with the team. A collection is one hotel room design: it starts with
// one bed (step 1), and the room set is built from that bed once it is locked (later steps).
//
// Owner, 25 Dec 2026: each card says which pieces are still pending, and collections are ticked here for a catalogue. What is
// ticked is in the address (?ids=), so the Create catalogue screen gets it, and it is still there on the way back.

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { BookOpen, Plus, Trash2 } from 'lucide-react'
import { LoadingScreen } from '@/components/ui/atoms'
import { AppLink as Link } from '@/components/ui/AppLink'
import { ImageEditorLayout } from '@/components/layout/ImageEditorLayout'
import {
  EDITION_HINTS, EDITION_LABELS, MAX_NAME, nameProblem, type CatalogCollectionCard, type Edition,
} from '@/lib/hotelCatalog/catalog'
import { piecesFor } from '@/lib/hotelCatalog/pieces'
import { ROOMS } from '@/lib/hotelCatalog/rooms'
import { DeleteCollectionModal } from './DeleteCollectionModal'
import { errorOf, useCatalogSession } from './useCatalogSession'
import styles from './catalog.module.css'

type State = 'complete' | 'pending' | 'bed'
type Sort = 'ready' | 'new' | 'name'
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
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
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
    setCollections(((await res.json()) as { collections: CatalogCollectionCard[] }).collections)
  }, [call])

  // A fetch is started here; every setState in load() runs after its first await. The named local is the house
  // shape for a fetch-on-mount (react-hooks/set-state-in-effect cannot see through the await).
  // It does NOT wait for the profile: the two reads run side by side, so the page opens one round trip sooner.
  useEffect(() => {
    const startFetch = () => {
      setIds((new URLSearchParams(window.location.search).get('ids') ?? '').split(',').filter(Boolean))
      void load()
    }
    startFetch()
  }, [load])

  const create = async () => {
    const problem = nameProblem(name)
    if (problem) { setError(problem); return }
    setSaving(true); setError(null)
    const res = await call('/api/image-editor/catalog/collections', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
    })
    if (!res) return
    if (!res.ok) { setSaving(false); setError(await errorOf(res, 'The collection could not be created.')); return }
    const { collection } = (await res.json()) as { collection: { id: string } }
    router.push(`/image-editor/catalog/${collection.id}`)
  }

  const pick = (next: string[]) => {
    setIds(next)
    const query = new URLSearchParams(window.location.search)
    if (next.length) query.set('ids', next.join(',')); else { query.delete('ids'); query.delete('set') }
    window.history.replaceState(null, '', `${window.location.pathname}${query.size ? `?${query.toString().replaceAll('%2C', ',')}` : ''}`)
  }
  const inEdition = collections?.filter(c => show === 'all' || c.edition === show) ?? []
  const shown = inEdition.filter(c => state === 'all' || stateOf(c) === state)
  if (sort === 'ready') shown.sort((a, b) => Number(!!b.lockedPictureId) - Number(!!a.lockedPictureId) || locked(b) / total(b) - locked(a) / total(a))
  if (sort === 'name') shown.sort((a, b) => a.name.localeCompare(b.name))
  const count = (s: State) => inEdition.filter(c => stateOf(c) === s).length
  const ticked = collections?.filter(c => c.lockedPictureId && ids.includes(c.id)) ?? []
  const free = shown.filter(c => c.lockedPictureId && !ids.includes(c.id))
  const left = ticked.reduce((n, c) => n + c.pending.length, 0)
  const master = (chosen: string[]) => {
    const kept = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('set') ? '&set=1' : ''
    return `/image-editor/catalog/master?ids=${chosen.join(',')}${kept}`
  }

  if (!profile) return <LoadingScreen message="Loading the Hotel Catalog..." />

  return (
    <ImageEditorLayout
      profile={profile}
      title="Hotel Catalog"
      subtitle="One bed design, then the whole room set in the same look"
      onSignOut={signOut}
      actions={canGenerate ? <>
        {!adding && <button className="boe-btn boe-btn-ghost" onClick={() => { setAdding(true); setError(null) }}><Plus />New collection</button>}
        {!!collections?.some(c => c.lockedPictureId) && (
          <Link className="boe-btn boe-btn-primary" href="/image-editor/catalog/master" title="One PDF of every collection whose bed is locked"><BookOpen />Master catalogue</Link>
        )}
      </> : undefined}
    >
      <div className={styles.page}>
        {error && <div className="boe-alert-red" role="alert" style={{ marginBottom: 12, fontSize: 13 }}>{error}</div>}

        {adding && (
          <form
            className="boe-card"
            style={{ padding: 16, marginBottom: 16, display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}
            onSubmit={e => { e.preventDefault(); void create() }}
          >
            <label style={{ flex: '1 1 280px' }}>
              <span className="boe-input-label">Collection name</span>
              <input
                className="boe-input" autoFocus value={name} maxLength={MAX_NAME}
                placeholder="For example: Walnut Room"
                onChange={e => setName(e.target.value)}
              />
            </label>
            <button type="submit" className="boe-btn boe-btn-primary" disabled={saving || !name.trim()}>
              {saving ? 'Creating...' : 'Create'}
            </button>
            <button type="button" className="boe-btn boe-btn-ghost" disabled={saving} onClick={() => { setAdding(false); setName('') }}>
              Cancel
            </button>
          </form>
        )}

        {!!collections?.length && <>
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
            <Link href="/image-editor/catalog/sizes">Standard sizes</Link>
          </p>
        </>}

        {collections === null && <div className="boe-empty">Loading...</div>}

        {collections?.length === 0 && !adding && (
          <div className="boe-card boe-empty">
            <p className="boe-empty-title">No collections yet</p>
            {canGenerate
              ? 'Start one with "New collection". You will need one or two photographs of the real bed.'
              : 'Collections made by the team will show here.'}
          </div>
        )}

        {!!collections?.length && shown.length === 0 && <div className="boe-card boe-empty">No collection matches these filters.</div>}
        <div className={styles.grid}>
          {shown.map(c => {
            const s = stateOf(c), on = !!c.lockedPictureId && ids.includes(c.id)
            return (
              <article key={c.id} className={`boe-card ${styles.card}`} data-ticked={on}>
                <Link href={`/image-editor/catalog/${c.id}`} className={styles.open}>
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
                  <label className={styles.tick} title={c.lockedPictureId ? 'Choose for a catalogue' : 'Lock the king bed first'}>
                    <input
                      type="checkbox" aria-label={`Choose ${c.name}, ${EDITION_LABELS[c.edition]} edition, for a catalogue`} checked={on} disabled={!c.lockedPictureId}
                      onChange={() => pick(on ? ids.filter(id => id !== c.id) : [...ids, c.id])}
                    />
                  </label>
                )}
                <span className={styles.badge} data-state={s}>{s === 'pending' ? `${c.pending.length} pending` : STATES[s]}</span>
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

        {ticked.length > 0 && canGenerate && (
          <div className={styles.bar} role="region" aria-label="Chosen for a catalogue">
            <div aria-live="polite">
              <b>{plural(ticked.length, 'collection')} selected</b>
              <p>{plural(ticked.reduce((n, c) => n + locked(c), 0), 'piece')} go in.{left > 0 && ` ${plural(left, 'pending piece')} ${left === 1 ? 'is' : 'are'} left out.`}</p>
            </div>
            {free.length > 0 && <button className="boe-btn boe-btn-ghost" onClick={() => pick([...ids, ...free.map(c => c.id)])}>Select {free.length} more</button>}
            <button className="boe-btn boe-btn-ghost" onClick={() => pick([])}>Clear</button>
            <Link className="boe-btn boe-btn-primary" href={master(ids)}><BookOpen />Create catalogue</Link>
          </div>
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
    </ImageEditorLayout>
  )
}
