'use client'

// Hotel Catalog, one collection: the king bed first, then the room pieces made from it.
//
//   1. add one to three photographs of the REAL bed
//   2. "Make the bed picture": the server sends the photographs and a size guide with fixed words (nobody prompts)
//   3. "Change this": one sentence in plain words makes a new version; every version is kept
//   4. an approver locks the version the factory can build
//   5. with the bed locked, every room piece (pieces.ts) is made from it the same way: make, change, lock
//
// Every button here is only shown or hidden by the grants; the routes check them again on the server.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import { Lock, Unlock, Upload, X } from 'lucide-react'
import { LoadingScreen } from '@/components/ui/atoms'
import { AppLink as Link } from '@/components/ui/AppLink'
import { ImageEditorLayout } from '@/components/layout/ImageEditorLayout'
import { CreditNote } from '@/components/imageCredits/CreditNote'
import { colors } from '@/lib/tokens'
import { COST } from '@/lib/imageCredits/costs'
import { shrinkPhoto } from '@/lib/vendors/photos'
import {
  BED_PIECE, CHANGE_CHIPS, instructionProblem, MAX_INSTRUCTION, MAX_REFERENCES, PIECE_CHANGE_CHIPS,
  type CatalogCollection, type CatalogPicture,
} from '@/lib/hotelCatalog/catalog'
import { PIECES } from '@/lib/hotelCatalog/pieces'
import type { Headboard } from '@/lib/hotelCatalog/sizeGuide'
import { errorOf, useCatalogSession } from '../useCatalogSession'

type Busy = 'photo' | 'make' | 'change' | 'lock' | null

const HEADBOARD_CHOICES: Record<string, Array<{ value: Headboard; label: string }>> = {
  [BED_PIECE]: [
    { value: 'wide', label: 'Wider than the bed, behind the bedside tables' },
    { value: 'bed', label: 'Same width as the bed' },
  ],
  bed_twin: [
    { value: 'wide', label: 'One long headboard behind both beds' },
    { value: 'bed', label: 'A headboard on each bed' },
  ],
}

const heading: React.CSSProperties = { fontSize: 13, fontWeight: 700, color: colors.primary, margin: '0 0 8px' }
const help: React.CSSProperties = { fontSize: 12, color: colors.secondary, margin: '0 0 10px', lineHeight: 1.45 }
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export default function HotelCatalogCollectionPage() {
  const { id } = useParams<{ id: string }>()
  const { profile, canGenerate, canApprove, call, signOut } = useCatalogSession()
  const base = `/api/image-editor/catalog/collections/${id}`

  const [collection, setCollection] = useState<CatalogCollection | null>(null)
  const [pictures, setPictures] = useState<CatalogPicture[]>([])
  const [missing, setMissing] = useState(false)
  const [pieceKey, setPieceKey] = useState<string>(BED_PIECE)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [headboard, setHeadboard] = useState<Headboard>('wide')
  const [instruction, setInstruction] = useState('')
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  // A ref as well as state: two presses in one frame would both read busy === null.
  const runningRef = useRef(false)

  const load = useCallback(async () => {
    const res = await call(base)
    if (!res) return
    if (res.status === 404) { setMissing(true); return }
    if (!res.ok) { setError(await errorOf(res, 'The collection could not be loaded.')); return }
    const json = (await res.json()) as { collection: CatalogCollection; pictures: CatalogPicture[] }
    setCollection(json.collection)
    setPictures(json.pictures)
  }, [call, base])

  // A fetch is started here; every setState in load() runs after its first await. The named local is the house
  // shape for a fetch-on-mount (react-hooks/set-state-in-effect cannot see through the await).
  // It does NOT wait for the profile: the two reads run side by side, so the page opens one round trip sooner.
  useEffect(() => {
    const startFetch = () => { void load() }
    startFetch()
  }, [load])

  const piece = PIECES.find(p => p.key === pieceKey) ?? PIECES[0]
  const isBed = piece.key === BED_PIECE
  const name = piece.label.toLowerCase()
  const bedLockedId = collection?.lockedPictureId ?? null
  const references = pictures.filter(p => p.kind === 'reference')
  const generated = pictures.filter(p => p.kind === 'generated')
  const versions = generated.filter(p => p.piece === piece.key).reverse() // newest first
  /** The locked version of a piece: the king bed's is on the collection, a room piece's is on its picture. */
  const lockedIdOf = (key: string) => key === BED_PIECE ? bedLockedId : generated.find(p => p.piece === key && p.locked)?.id ?? null
  const lockedId = lockedIdOf(piece.key)
  const selected = versions.find(p => p.id === selectedId) ?? versions.find(p => p.id === lockedId) ?? versions[0] ?? null
  const locked = !!lockedId
  const canWork = canGenerate && !locked
  // A room piece is made from the locked bed, so it waits for it.
  const canMake = isBed ? references.length > 0 : !!bedLockedId
  const headboardChoices = HEADBOARD_CHOICES[piece.key]

  const choosePiece = (key: string) => { setPieceKey(key); setSelectedId(null); setInstruction(''); setError(null) }

  /** One action at a time. Returns the answer, or null when it failed (the error is already on screen). */
  const run = async (kind: Exclude<Busy, null>, path: string, init: RequestInit, fallback: string) => {
    if (runningRef.current) return null
    runningRef.current = true
    setBusy(kind); setError(null)
    try {
      const res = await call(path, init)
      if (!res) return null
      if (!res.ok) { setError(await errorOf(res, fallback)); return null }
      return (await res.json()) as { picture?: CatalogPicture }
    } catch {
      setError(fallback)
      return null
    } finally {
      runningRef.current = false
      setBusy(null)
    }
  }

  const addPhoto = async (file: File | undefined) => {
    if (!file) return
    let photo: Blob
    try { photo = await shrinkPhoto(file) } catch (e) { setError(e instanceof Error ? e.message : 'This photo could not be opened.'); return }
    const answer = await run('photo', `${base}/references`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: photo }, 'The photograph could not be added.')
    if (answer?.picture) setPictures(list => [...list, answer.picture!])
  }

  const removePhoto = async (pictureId: string) => {
    const answer = await run('photo', `${base}/references?picture=${pictureId}`, { method: 'DELETE' }, 'The photograph could not be removed.')
    if (answer) setPictures(list => list.filter(p => p.id !== pictureId))
  }

  const generate = async (kind: 'make' | 'change', body: Record<string, unknown>) => {
    const answer = await run(kind, `${base}/generate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }, 'The picture could not be made. Please try again.')
    if (!answer?.picture) return
    setPictures(list => [...list, answer.picture!])
    setSelectedId(answer.picture.id)
    if (kind === 'change') setInstruction('')
  }

  const make = () => void generate('make', isBed ? { mode: 'bed', headboard } : { mode: 'piece', piece: piece.key, headboard })

  const change = () => {
    const problem = instructionProblem(instruction)
    if (problem) { setError(problem); return }
    if (selected) void generate('change', { mode: 'change', pictureId: selected.id, instruction })
  }

  const setLock = async (pictureId: string | null) => {
    const answer = await run('lock', base, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lockedPictureId: pictureId, piece: piece.key }),
    }, 'That could not be saved. Please try again.')
    if (answer) await load()
  }

  if (!profile || (!collection && !missing && !error)) return <LoadingScreen message="Loading the collection..." />

  return (
    <ImageEditorLayout
      profile={profile}
      title={collection?.name ?? 'Hotel Catalog'}
      subtitle="The king bed first, then the room pieces in the same look"
      onSignOut={signOut}
    >
      <div style={{ maxWidth: 1180 }}>
        <p style={{ margin: '0 0 12px', fontSize: 13 }}>
          <Link href="/image-editor/catalog" style={{ color: colors.brandInk }}>All collections</Link>
        </p>

        {missing && <div className="boe-alert-amber" style={{ fontSize: 13 }}>That collection no longer exists.</div>}
        {error && <div className="boe-alert-red" role="alert" style={{ marginBottom: 12, fontSize: 13 }}>{error}</div>}

        {collection && (
          <>
            {/* The pieces of the room set. A lock marks a piece that is done. */}
            <div role="tablist" aria-label="Pieces of the room set" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
              {PIECES.map(p => {
                const on = p.key === piece.key
                const done = !!lockedIdOf(p.key)
                const started = generated.some(g => g.piece === p.key)
                return (
                  <button
                    key={p.key} role="tab" aria-selected={on} className="boe-chip" disabled={busy !== null}
                    onClick={() => choosePiece(p.key)}
                    title={done ? 'Locked' : started ? 'In progress' : 'Not started'}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 4,
                      borderColor: on ? colors.brand : undefined, color: on ? colors.brandInk : undefined,
                      fontWeight: on || started ? 600 : 400,
                    }}
                  >
                    {done && <Lock size={11} color={colors.green} />}{p.label}
                  </button>
                )
              })}
            </div>

            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>

              {/* The picture */}
              <div style={{ flex: '1 1 520px', minWidth: 0 }}>
                {locked && (
                  <div className="boe-alert-green" style={{ marginBottom: 12, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Lock size={14} />
                    <span style={{ flex: 1 }}>
                      {isBed ? (
                        <>
                          This bed is locked{collection.lockedByName ? ` by ${collection.lockedByName}` : ''}
                          {collection.lockedAt ? ` on ${when(collection.lockedAt)}` : ''}. The room pieces are made from it.
                        </>
                      ) : `This ${name} is locked. It is the one the catalog will use.`}
                    </span>
                    {canApprove && (
                      <button className="boe-btn boe-btn-ghost" disabled={busy !== null} onClick={() => void setLock(null)}>
                        <Unlock />{busy === 'lock' ? 'Unlocking...' : 'Unlock'}
                      </button>
                    )}
                  </div>
                )}

                <div className="boe-card" style={{ padding: 12 }}>
                  {selected?.url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={selected.url}
                      alt={`${collection.name}: ${name}`}
                      style={{ display: 'block', width: '100%', aspectRatio: '4 / 3', objectFit: 'contain', borderRadius: 8, background: colors.float, opacity: busy === 'change' ? 0.5 : 1 }}
                    />
                  ) : (
                    <div style={{ aspectRatio: '4 / 3', borderRadius: 8, background: colors.float, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, textAlign: 'center', fontSize: 13, color: colors.secondary }}>
                      {busy === 'make' ? 'Making the picture. This takes about half a minute.'
                        : selected ? 'This picture could not be shown. Reload the page.'
                          : `The ${name} picture will show here.`}
                    </div>
                  )}

                  {selected && (
                    <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 10 }}>
                      <div style={{ flex: '1 1 240px', fontSize: 12, color: colors.secondary, minWidth: 0 }}>
                        <span style={{ color: colors.primary, fontWeight: 600 }}>
                          {selected.id === lockedId ? 'Locked version' : `Version ${versions.length - versions.indexOf(selected)} of ${versions.length}`}
                        </span>
                        {' · '}{when(selected.createdAt)}
                        {selected.instruction && <div style={{ marginTop: 2 }}>Change asked for: {selected.instruction}</div>}
                      </div>
                      {selected.url && (
                        <a className="boe-btn boe-btn-ghost" href={selected.url} target="_blank" rel="noreferrer">Open full size</a>
                      )}
                      {canApprove && !locked && (
                        <button className="boe-btn boe-btn-primary" disabled={busy !== null} onClick={() => void setLock(selected.id)}>
                          <Lock />{busy === 'lock' ? 'Locking...' : `Lock this ${isBed ? 'bed' : name}`}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {versions.length > 1 && (
                  <div style={{ marginTop: 12 }}>
                    <p style={heading}>All versions</p>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {versions.map((p, i) => {
                        const on = p.id === selected?.id
                        return (
                          <button
                            key={p.id}
                            onClick={() => setSelectedId(p.id)}
                            aria-pressed={on}
                            title={p.instruction ?? 'First picture'}
                            style={{
                              position: 'relative', width: 112, padding: 0, borderRadius: 8, overflow: 'hidden', cursor: 'pointer',
                              background: colors.float, border: `2px solid ${on ? colors.brand : 'transparent'}`,
                            }}
                          >
                            {p.url && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={p.url} alt={`Version ${versions.length - i}`} style={{ display: 'block', width: '100%', aspectRatio: '4 / 3', objectFit: 'cover' }} />
                            )}
                            {p.id === lockedId && (
                              <span style={{ position: 'absolute', top: 4, right: 4, background: colors.green, color: '#fff', borderRadius: 6, padding: 3, display: 'flex' }}>
                                <Lock size={11} />
                              </span>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* The controls */}
              <div style={{ flex: '1 1 320px', maxWidth: 400, display: 'flex', flexDirection: 'column', gap: 12 }}>

                {isBed && (
                  <div className="boe-card" style={{ padding: 14 }}>
                    <p style={heading}>1. Photographs of the real bed</p>
                    <p style={help}>
                      Up to {MAX_REFERENCES}. One of the whole bed from the front and one close-up of the wood work best.
                      The picture copies this bed, so use the bed you want in the catalog.
                    </p>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {references.map(p => (
                        <div key={p.id} style={{ position: 'relative', width: 96 }}>
                          {p.url && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={p.url} alt="Photograph of the real bed" style={{ display: 'block', width: 96, height: 96, objectFit: 'cover', borderRadius: 8, background: colors.float }} />
                          )}
                          {canWork && (
                            <button
                              onClick={() => void removePhoto(p.id)}
                              disabled={busy !== null}
                              aria-label="Remove this photograph"
                              title="Remove this photograph"
                              style={{ position: 'absolute', top: 4, right: 4, width: 24, height: 24, borderRadius: 12, border: 'none', background: 'rgba(48,53,54,0.78)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                            >
                              <X size={14} />
                            </button>
                          )}
                        </div>
                      ))}
                      {canWork && references.length < MAX_REFERENCES && (
                        <button
                          className="boe-btn boe-btn-ghost"
                          style={{ width: 96, height: 96, flexDirection: 'column', gap: 4, fontSize: 12 }}
                          disabled={busy !== null}
                          onClick={() => fileRef.current?.click()}
                        >
                          <Upload />{busy === 'photo' ? 'Adding...' : 'Add photo'}
                        </button>
                      )}
                    </div>
                    <input
                      ref={fileRef} type="file" accept="image/*" hidden
                      onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; void addPhoto(file) }}
                    />
                    {references.length === 0 && !canWork && <p style={{ ...help, margin: '8px 0 0' }}>No photographs were added.</p>}
                  </div>
                )}

                {canWork && (
                  <div className="boe-card" style={{ padding: 14 }}>
                    <p style={heading}>{isBed ? '2. Make the bed picture' : `Make the ${name}`}</p>
                    {!isBed && (
                      <p style={help}>
                        Size in inches: {piece.size}. It is made from the locked king bed, in the same wood, finish and upholstery.
                      </p>
                    )}
                    {headboardChoices && (
                      <>
                        {isBed && <p style={help}>How wide is the headboard on the real bed? If it has side wings, choose the first one.</p>}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
                          {headboardChoices.map(c => (
                            <label key={c.value} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: colors.primary, cursor: 'pointer' }}>
                              <input type="radio" name="headboard" checked={headboard === c.value} onChange={() => setHeadboard(c.value)} />
                              {c.label}
                            </label>
                          ))}
                        </div>
                      </>
                    )}
                    <CreditNote cost={COST.hotel_catalog.credits} refreshKey={busy} />
                    <button
                      className="boe-btn boe-btn-primary" style={{ width: '100%' }}
                      disabled={busy !== null || !canMake}
                      aria-busy={busy === 'make'}
                      onClick={make}
                    >
                      {busy === 'make' ? 'Making the picture...'
                        : isBed ? (versions.length ? 'Make a fresh bed picture' : 'Make the bed picture')
                          : versions.length ? `Make a fresh ${name}` : `Make the ${name}`}
                    </button>
                    {!canMake && (
                      <p style={{ ...help, margin: '8px 0 0' }}>
                        {isBed ? 'Add a photograph of the real bed first.' : 'Lock the king bed first. The room pieces are made from the locked bed.'}
                      </p>
                    )}
                  </div>
                )}

                {canWork && selected && (
                  <div className="boe-card" style={{ padding: 14 }}>
                    <p style={heading}>{isBed ? '3. Change this' : 'Change this'}</p>
                    <p style={help}>
                      Say one change in plain words, for example something the factory cannot make. Everything else stays the same,
                      and the picture you see now is kept as an older version.
                      {!isBed && ' A very small change can come back looking the same: say it with a size, or make a fresh picture.'}
                    </p>
                    <textarea
                      className="boe-input" rows={3} value={instruction} maxLength={MAX_INSTRUCTION}
                      placeholder={isBed ? 'For example: remove the brass lines' : 'For example: remove the metal lines'}
                      style={{ width: '100%', resize: 'vertical' }}
                      onChange={e => setInstruction(e.target.value)}
                    />
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '8px 0 12px' }}>
                      {(isBed ? CHANGE_CHIPS : PIECE_CHANGE_CHIPS).map(chip => (
                        <button key={chip} type="button" className="boe-chip" onClick={() => setInstruction(chip)}>{chip.replace(/\.$/, '')}</button>
                      ))}
                    </div>
                    <button
                      className="boe-btn boe-btn-primary" style={{ width: '100%' }}
                      disabled={busy !== null || !instruction.trim()}
                      aria-busy={busy === 'change'}
                      onClick={change}
                    >
                      {busy === 'change' ? 'Making the change...' : 'Make the change'}
                    </button>
                  </div>
                )}

                {!canGenerate && (
                  <p style={{ ...help, margin: 0 }}>Your access can look at this collection. Making and changing pictures needs &quot;Use&quot; on the Image Editor.</p>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </ImageEditorLayout>
  )
}
