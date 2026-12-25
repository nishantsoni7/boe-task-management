'use client'

// Hotel Catalog: every collection, shared with the team. A collection is one hotel room design: it starts with
// one bed (step 1), and the room set is built from that bed once it is locked (later steps).

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Lock, Plus, Trash2 } from 'lucide-react'
import { LoadingScreen } from '@/components/ui/atoms'
import { AppLink as Link } from '@/components/ui/AppLink'
import { ImageEditorLayout } from '@/components/layout/ImageEditorLayout'
import { colors } from '@/lib/tokens'
import {
  EDITION_HINTS, EDITION_LABELS, MAX_NAME, nameProblem, type CatalogCollectionCard, type Edition,
} from '@/lib/hotelCatalog/catalog'
import { piecesFor } from '@/lib/hotelCatalog/pieces'
import { DeleteCollectionModal } from './DeleteCollectionModal'
import { errorOf, useCatalogSession } from './useCatalogSession'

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
  const shown = collections?.filter(c => show === 'all' || c.edition === show)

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
    const startFetch = () => { void load() }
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

  if (!profile) return <LoadingScreen message="Loading the Hotel Catalog..." />

  return (
    <ImageEditorLayout
      profile={profile}
      title="Hotel Catalog"
      subtitle="One bed design, then the whole room set in the same look"
      onSignOut={signOut}
      actions={canGenerate && !adding
        ? <button className="boe-btn boe-btn-primary" onClick={() => { setAdding(true); setError(null) }}><Plus />New collection</button>
        : undefined}
    >
      <div style={{ maxWidth: 1120 }}>
        <p style={{ margin: '0 0 12px', fontSize: 13 }}>
          <Link href="/image-editor/catalog/sizes" style={{ color: colors.brandInk }}>Standard sizes</Link>
          <span style={{ color: colors.secondary }}> for the beds and room pieces</span>
          <span style={{ color: colors.secondary }}> · </span>
          <Link href="/image-editor/catalog/master" style={{ color: colors.brandInk }}>Master catalogue</Link>
          <span style={{ color: colors.secondary }}> to send to hotels: one collection, several or all</span>
        </p>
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

        {/* Owner, 5 Dec 2026: every bed has a Business hotel and a Resort edition, each with its own catalog. */}
        {!!collections?.length && (
          <div style={{ marginBottom: 14 }}>
            <div role="group" aria-label="Show" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
              {(['all', 'business', 'resort'] as const).map(e => (
                <button
                  key={e} className="boe-chip" aria-pressed={show === e} onClick={() => setShow(e)}
                  style={show === e ? { borderColor: colors.brand, color: colors.brandInk, fontWeight: 600 } : undefined}
                >
                  {e === 'all' ? 'All' : EDITION_LABELS[e]}
                </button>
              ))}
            </div>
            <div style={{ fontSize: 12, color: colors.secondary, lineHeight: 1.5 }}>
              {(show === 'all' ? (['business', 'resort'] as const) : [show]).map(e => (
                <div key={e}><b>{EDITION_LABELS[e]}:</b> {EDITION_HINTS[e]}</div>
              ))}
              {show === 'all' && <div>Not sure which? Send both.</div>}
            </div>
          </div>
        )}

        {collections === null && <div className="boe-empty">Loading...</div>}

        {collections?.length === 0 && !adding && (
          <div className="boe-card boe-empty">
            <p className="boe-empty-title">No collections yet</p>
            {canGenerate
              ? 'Start one with "New collection". You will need one or two photographs of the real bed.'
              : 'Collections made by the team will show here.'}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 16 }}>
          {shown?.map(c => (
            <div key={c.id} style={{ position: 'relative' }}>
            <Link
              href={`/image-editor/catalog/${c.id}`}
              className="boe-card boe-card-interactive"
              style={{ display: 'block', overflow: 'hidden', textDecoration: 'none', color: 'inherit' }}
            >
              {c.coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.coverUrl} alt="" loading="lazy" decoding="async" style={{ display: 'block', width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', background: colors.float }} />
              ) : (
                <div style={{ aspectRatio: '4 / 3', background: colors.float, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, color: colors.muted }}>
                  No picture yet
                </div>
              )}
              <div style={{ padding: '10px 12px' }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: colors.primary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {c.name}
                </div>
                <div style={{ fontSize: 11, fontWeight: 600, color: c.edition === 'business' ? colors.brandInk : colors.secondary, marginTop: 2 }}>
                  {EDITION_LABELS[c.edition]} edition{c.publishedAt && ', in the catalogue'}
                </div>
                <div style={{ fontSize: 12, color: c.lockedPictureId ? colors.green : colors.secondary, marginTop: 2, display: 'flex', alignItems: 'center', gap: 4 }}>
                  {c.lockedPictureId
                    ? <><Lock size={12} />Bed locked, {c.lockedPieces} of {piecesFor(c.edition).length - 1} room pieces locked</>
                    : c.pictureCount === 0 ? 'Bed not started' : `Bed in progress, ${c.pictureCount} ${c.pictureCount === 1 ? 'picture' : 'pictures'}`}
                </div>
              </div>
            </Link>
            {/* Beside the link, not inside it: a button in a link is not valid and would open the collection. */}
            {canApprove && (
              <button
                type="button" className="boe-btn boe-btn-ghost" title="Delete collection"
                aria-label={`Delete ${c.name}, ${EDITION_LABELS[c.edition]} edition`} onClick={() => setDeleting(c)}
                style={{ position: 'absolute', top: 8, right: 8, width: 44, height: 44, padding: 0, justifyContent: 'center', background: colors.base }}
              >
                <Trash2 size={16} />
              </button>
            )}
            </div>
          ))}
        </div>

        {deleting && (
          <DeleteCollectionModal
            collection={deleting}
            hasBusiness={!!collections?.some(c => c.pairOf === deleting.id)}
            call={call}
            onClose={() => setDeleting(null)}
            onDeleted={() => { setCollections(list => list?.filter(c => c.id !== deleting.id) ?? null); setDeleting(null) }}
          />
        )}
      </div>
    </ImageEditorLayout>
  )
}
