'use client'

// Hotel Catalog, one collection: the king bed first, then the room pieces made from it.
//
//   1. add one to three photographs of the REAL bed
//   1b. the design brief: AI writes one look and one line per piece from the photographs, never repeating another
//       collection (editable); the bedside tables and the pieces follow it
//   2. "Make the bed picture": the server sends the photographs and a size guide with fixed words (nobody prompts)
//   3. "Change this": one sentence in plain words makes a new version; every version is kept
//   4. an approver locks the version the factory can build
//   5. with the bed locked, every room piece (pieces.ts) is made from it the same way: make, change, lock;
//      "Make the room pieces" makes every piece that has no picture yet, one after another
//   6. a room picture (rooms.ts) places the locked pieces in a hotel room: make, change, lock
//   7. locking makes the 4K picture (finals.ts); the catalog PDF is made from the locked pictures (catalogPdf.ts)
//
// Every button here is only shown or hidden by the grants; the routes check them again on the server.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { Download, FileText, Lock, Unlock, Upload, X } from 'lucide-react'
import { LoadingScreen } from '@/components/ui/atoms'
import { AppLink as Link } from '@/components/ui/AppLink'
import { ImageEditorLayout } from '@/components/layout/ImageEditorLayout'
import { CreditNote } from '@/components/imageCredits/CreditNote'
import { colors } from '@/lib/tokens'
import { COST } from '@/lib/imageCredits/costs'
import { shrinkPhoto } from '@/lib/vendors/photos'
import {
  BED_PIECE, CHANGE_CHIPS, EDITION_HINTS, EDITION_LABELS, instructionProblem, MAX_FINISH, MAX_INSTRUCTION, MAX_NAME, MAX_REFERENCES, MAX_THEME, PIECE_CHANGE_CHIPS, SEAT_CHANGE_CHIPS,
  type CatalogCollection, type CatalogPicture, type Edition,
} from '@/lib/hotelCatalog/catalog'
import { briefLine, briefSummary, isBrief, SEATING, withFabric } from '@/lib/hotelCatalog/library'
import { pieceOf, piecesFor, sizeText } from '@/lib/hotelCatalog/pieces'
import type { Sizes } from '@/lib/hotelCatalog/sizes'
import {
  placesFor, ROOM_CHANGE_CHIPS, roomPieces, roomProblem, roomsFor, TWIN_PIECE, type RoomBed,
} from '@/lib/hotelCatalog/rooms'
import type { Headboard } from '@/lib/hotelCatalog/sizeGuide'
import { PictureViewer } from '../PictureViewer'
import { errorOf, useCatalogSession } from '../useCatalogSession'

type Busy = 'photo' | 'theme' | 'make' | 'all' | 'change' | 'lock' | 'unlock' | 'pdf' | 'edition' | null

// The line under the logo of the full-screen wait. Every action covers the page (owner, 4 Dec 2026:
// with the page open behind a half-minute wait, people thought it had hung and kept pressing).
const WAIT: Record<Exclude<Busy, null>, string> = {
  photo: 'Updating the photographs...',
  theme: 'Studying the bed, checking the internet and the other collections, and writing the design brief. This takes two to four minutes.',
  make: 'Making the picture. This takes about half a minute.',
  all: 'Making the room pieces one after another. About half a minute each.',
  change: 'Making the change. This takes about half a minute.',
  lock: 'Locking and making the 4K picture. This takes about half a minute.',
  unlock: 'Unlocking...',
  pdf: 'Making the catalog...',
  edition: 'Making the Business hotel edition with a copy of the bed...',
}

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
/** A label inside a sentence: "the wardrobe", but "the TV unit". */
const lower = (label: string) => /^[A-Z]{2}/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1)
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export default function HotelCatalogCollectionPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const { profile, canGenerate, canApprove, call, signOut } = useCatalogSession()
  const base = `/api/image-editor/catalog/collections/${id}`

  const [collection, setCollection] = useState<CatalogCollection | null>(null)
  const [pictures, setPictures] = useState<CatalogPicture[]>([])
  /** Today's standard sizes: what a new picture is made at. */
  const [sizes, setSizes] = useState<Sizes | null>(null)
  const [missing, setMissing] = useState(false)
  /** The other edition of this bed, once there is one. */
  const [partnerId, setPartnerId] = useState<string | null>(null)
  const [pieceKey, setPieceKey] = useState<string>(BED_PIECE)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  // Twin beds start on a headboard each: the long one put panels between the beds of a bed-wide design (owner, 24 Dec 2026).
  const [headboards, setHeadboards] = useState<Record<string, Headboard>>({ [BED_PIECE]: 'wide', bed_twin: 'bed' })
  const [roomBed, setRoomBed] = useState<RoomBed>('king')
  const [instruction, setInstruction] = useState('')
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState<string | null>(null)
  const [pdfTitle, setPdfTitle] = useState<string | null>(null) // null: the collection's name
  const [finish, setFinish] = useState('')
  const [themeDraft, setThemeDraft] = useState<string | null>(null) // null: the saved theme
  const [viewing, setViewing] = useState(false) // the picture on screen is open large, with its prompt
  const [progress, setProgress] = useState('') // the wait line while the room pieces are made
  const fileRef = useRef<HTMLInputElement>(null)
  // A ref as well as state: two presses in one frame would both read busy === null.
  const runningRef = useRef(false)

  const load = useCallback(async () => {
    const res = await call(base)
    if (!res) return
    if (res.status === 404) { setMissing(true); return }
    if (!res.ok) { setError(await errorOf(res, 'The collection could not be loaded.')); return }
    const json = (await res.json()) as { collection: CatalogCollection; pictures: CatalogPicture[]; sizes: Sizes; partnerId: string | null }
    setCollection(json.collection)
    setPartnerId(json.partnerId)
    setPictures(json.pictures)
    setSizes(json.sizes)
  }, [call, base])

  // A fetch is started here; every setState in load() runs after its first await. The named local is the house
  // shape for a fetch-on-mount (react-hooks/set-state-in-effect cannot see through the await).
  // It does NOT wait for the profile: the two reads run side by side, so the page opens one round trip sooner.
  useEffect(() => {
    const startFetch = () => { void load() }
    startFetch()
  }, [load])

  // What is on screen: a room picture, or a piece of furniture (the king bed when the key is neither).
  const edition: Edition = collection?.edition ?? 'resort'
  const business = edition === 'business'
  const PIECES = piecesFor(edition)
  const ROOMS = roomsFor(edition)
  const room = ROOMS.find(r => r.key === pieceKey)
  const piece = PIECES.find(p => p.key === pieceKey) ?? PIECES[0]
  const subjectKey = room?.key ?? piece.key
  const isBed = !room && piece.key === BED_PIECE
  const name = room ? 'room' : lower(piece.label)
  const bedLockedId = collection?.lockedPictureId ?? null
  const references = pictures.filter(p => p.kind === 'reference')
  const generated = pictures.filter(p => p.kind === 'generated')
  const versions = generated.filter(p => p.piece === subjectKey).reverse() // newest first
  /** The locked version of a piece: the king bed's is on the collection, every other is on its picture. */
  const lockedIdOf = (key: string) => key === BED_PIECE ? bedLockedId : generated.find(p => p.piece === key && p.locked)?.id ?? null
  const lockedId = lockedIdOf(subjectKey)
  const lockedPicture = generated.find(p => p.id === lockedId)
  const selected = versions.find(p => p.id === selectedId) ?? versions.find(p => p.id === lockedId) ?? versions[0] ?? null
  const locked = !!lockedId
  const canWork = canGenerate && !locked
  // A room is built from locked pictures only; the server works from the same list (rooms.ts).
  const lockedKeys = new Set(generated.filter(p => p.locked).map(p => p.piece))
  if (bedLockedId) lockedKeys.add(BED_PIECE)
  const bedInRoom: RoomBed = roomBed === 'twin' && lockedKeys.has(TWIN_PIECE) ? 'twin' : 'king'
  const roomBlock = room ? roomProblem(room, bedInRoom, lockedKeys, edition) : null
  const inRoom = room ? new Set(roomPieces(room, bedInRoom, lockedKeys, edition)) : null
  // A room piece is made from the locked bed, so it waits for it.
  const canMake = room ? !roomBlock : isBed ? references.length > 0 : !!bedLockedId
  const headboardChoices = room ? undefined : HEADBOARD_CHOICES[piece.key]
  const frame = room ? '3 / 2' : '4 / 3'
  // What the catalog PDF will hold (the server reads the same locks).
  const lockedRooms = ROOMS.filter(r => lockedKeys.has(r.key)).length
  const lockedPieces = PIECES.filter(p => lockedKeys.has(p.key))
  const notLocked = PIECES.filter(p => !lockedKeys.has(p.key)).map(p => p.label)
  const without4k = generated.filter(p => (p.locked || p.id === bedLockedId) && !p.finalUrl).length
  /** The room pieces with no picture yet: what "Make the room pieces" makes. */
  /** This piece's own design line from the brief, shown on its tab. */
  const ownLine = room || isBed ? null : briefLine(collection?.designTheme ?? null, piece.key)
  const summary = briefSummary(collection?.designTheme ?? null)
  const toMake = PIECES.filter(p => p.key !== BED_PIECE && !generated.some(g => g.piece === p.key))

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
      return (await res.json()) as { picture?: CatalogPicture; finalError?: string | null; fabric?: string | null; fabricError?: string | null; theme?: string | null; collection?: CatalogCollection }
    } catch {
      setError(fallback)
      return null
    } finally {
      runningRef.current = false
      setBusy(null)
    }
  }

  /** Owner, 9 Dec 2026: several photos can be chosen at once; they go up one after another, up to the limit. */
  const addPhotos = async (files: File[]) => {
    const room = MAX_REFERENCES - references.length
    for (const file of files.slice(0, room)) {
      let photo: Blob
      try { photo = await shrinkPhoto(file) } catch (e) { setError(e instanceof Error ? e.message : 'This photo could not be opened.'); return }
      const answer = await run('photo', `${base}/references`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: photo }, 'The photograph could not be added.')
      if (!answer?.picture) return
      setPictures(list => [...list, answer.picture!])
    }
    if (files.length > room) setError(`A collection takes up to ${MAX_REFERENCES} photographs, so only the first ${room} ${room === 1 ? 'was' : 'were'} added.`)
  }

  const removePhoto = async (pictureId: string) => {
    const answer = await run('photo', `${base}/references?picture=${pictureId}`, { method: 'DELETE' }, 'The photograph could not be removed.')
    if (answer) setPictures(list => list.filter(p => p.id !== pictureId))
  }

  /** The brief the server holds now, or null when it cannot be read. */
  const savedBrief = async () => {
    const res = await call(base).catch(() => null)
    if (!res?.ok) return null
    const json = (await res.json().catch(() => null)) as { collection?: CatalogCollection } | null
    return json?.collection?.designTheme ?? null
  }

  /** Write the theme with AI (no body), or save the typed one. */
  const saveTheme = async (theme?: string) => {
    const before = collection?.designTheme ?? null
    const answer = await run('theme', `${base}/theme`, theme === undefined ? { method: 'POST' } : {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ theme }),
    }, 'The theme could not be saved. Please try again.')
    // Atelier, 19 Dec 2026: writing takes up to five minutes and the answer was lost on its way back AFTER the brief was
    // saved, so the page said it failed. A new brief on the server is the success the answer would have carried.
    const written = answer ? answer.theme ?? null : theme === undefined ? await savedBrief() : null
    if (!answer && (!written || written === before)) return false
    setError(null)
    setCollection(c => c && { ...c, designTheme: written })
    setThemeDraft(null)
    return true
  }
  // Owner, 18 Dec 2026: no bed or piece is pictured without a brief (the server refuses it), so a collection that has
  // none gets it written first, by itself. A failure stops there with its message.
  const briefReady = async () => isBrief(collection?.designTheme ?? null) || await saveTheme()

  const generate = async (kind: 'make' | 'change', body: Record<string, unknown>) => {
    const answer = await run(kind, `${base}/generate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }, 'The picture could not be made. Please try again.')
    if (!answer?.picture) return
    setPictures(list => [...list, answer.picture!])
    setSelectedId(answer.picture.id)
    if (kind === 'change') setInstruction('')
  }

  /**
   * Owner, 5 Dec 2026: one bed photo should build the whole range. Every piece with no picture yet is made, one request
   * after another (the same request as its own "Make" button), and the first failure stops the rest. Nothing is locked.
   */
  const makeAll = async () => {
    if (runningRef.current) return
    if (!(await briefReady())) return
    runningRef.current = true
    setBusy('all'); setError(null)
    const list = toMake
    let done = 0
    try {
      for (const p of list) {
        setProgress(`Making the ${lower(p.label)}: ${done + 1} of ${list.length}. About half a minute each.`)
        const res = await call(`${base}/generate`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'piece', piece: p.key, headboard: headboards[p.key] }),
        })
        if (!res) return
        if (!res.ok) { setError(`${done} of ${list.length} pieces were made. ${await errorOf(res, `The ${lower(p.label)} could not be made.`)}`); return }
        const answer = (await res.json()) as { picture?: CatalogPicture }
        if (answer.picture) setPictures(old => [...old, answer.picture!])
        done++
      }
    } catch {
      setError(`${done} of ${list.length} pieces were made. The rest could not be made. Please try again.`)
    } finally {
      runningRef.current = false
      setBusy(null)
      setProgress('')
    }
  }

  const make = async () => {
    // Owner, 23 Dec 2026: most credits went on making the same thing again, so a repeat is asked about first.
    const again = `This ${name} already has ${versions.length} picture${versions.length === 1 ? '' : 's'}. A fresh one uses ${COST.hotel_catalog.credits} more credits.\n\nTo fix one thing, press Cancel and use "Change this" instead.\n\nMake a fresh picture anyway?`
    if (versions.length > 0 && !window.confirm(again)) return
    if (!room && !(await briefReady())) return
    await generate('make',
      room ? { mode: 'room', room: room.key, bed: bedInRoom }
        : isBed ? { mode: 'bed', headboard: headboards[BED_PIECE] } : { mode: 'piece', piece: piece.key, headboard: headboards[piece.key] })
  }

  const change = () => {
    const problem = instructionProblem(instruction)
    if (problem) { setError(problem); return }
    if (selected) void generate('change', { mode: 'change', pictureId: selected.id, instruction })
  }

  /** Lock (which also makes the 4K picture), lock the same picture again to make a 4K picture that failed, or unlock. */
  const setLock = async (pictureId: string | null) => {
    const answer = await run(pictureId ? 'lock' : 'unlock', base, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lockedPictureId: pictureId, piece: subjectKey }),
    }, 'That could not be saved. Please try again.')
    if (!answer) return
    await load()
    // Words typed in the brief but not saved yet get the bed's fabric too, or saving them would bring the old one back.
    if (answer.fabric) setThemeDraft(d => d && withFabric(d, answer.fabric!))
    const problems = [answer.finalError, answer.fabricError].filter(Boolean).join(' ')
    if (problems) setError(problems)
  }

  /** Owner, 5 Dec 2026: the Business hotel edition of this bed, a collection of its own with a copy of the locked bed. */
  const makeBusiness = async () => {
    const answer = await run('edition', '/api/image-editor/catalog/collections', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ businessOf: id }),
    }, 'The Business hotel edition could not be made. Please try again.')
    if (answer?.collection) router.push(`/image-editor/catalog/${answer.collection.id}`)
  }

  const title = (pdfTitle ?? collection?.name ?? '').trim()
  /** The catalog PDF: made on the server from the locked pictures, saved by the browser. */
  const makePdf = async () => {
    if (runningRef.current) return
    runningRef.current = true
    setBusy('pdf'); setError(null)
    try {
      const res = await call(`${base}/pdf`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, finish }),
      })
      if (!res) return
      if (!res.ok) { setError(await errorOf(res, 'The catalog could not be made. Please try again.')); return }
      const link = document.createElement('a')
      link.href = URL.createObjectURL(await res.blob())
      link.download = `${title.replace(/[^\w .()-]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Hotel catalog'}.pdf`
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30_000)
    } catch {
      setError('The catalog could not be made. Please try again.')
    } finally {
      runningRef.current = false
      setBusy(null)
    }
  }

  if (!profile || (!collection && !missing && !error)) return <LoadingScreen message="Loading the collection..." />

  return (
    <ImageEditorLayout
      profile={profile}
      title={collection?.name ?? 'Hotel Catalog'}
      subtitle="The king bed first, then the room pieces in the same look"
      onSignOut={signOut}
    >
      {/* Fixed, above everything, and it takes the clicks from its first frame; it fades in after 0.8 s, so a quick action never flashes it. */}
      {busy && <LoadingScreen message={busy === 'all' && progress ? progress : WAIT[busy]} />}
      {viewing && selected?.url && collection && (
        <PictureViewer
          key={selected.id} title={`${collection.name}: ${room ? room.label : piece.label}`} picture={selected}
          base={base} call={call} onClose={() => setViewing(false)}
        />
      )}
      <div style={{ maxWidth: 1180 }}>
        <p style={{ margin: '0 0 12px', fontSize: 13 }}>
          <Link href="/image-editor/catalog" style={{ color: colors.brandInk }}>All collections</Link>
          {' · '}
          <Link href="/image-editor/catalog/sizes" style={{ color: colors.brandInk }}>Standard sizes</Link>
        </p>

        {missing && <div className="boe-alert-amber" style={{ fontSize: 13 }}>That collection no longer exists.</div>}
        {error && <div className="boe-alert-red" role="alert" style={{ marginBottom: 12, fontSize: 13 }}>{error}</div>}

        {collection && (
          <>
            {/* Owner, 5 Dec 2026: two editions of every bed, each with its own catalog. */}
            <div className="boe-card" style={{ padding: 12, marginBottom: 12, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <div role="group" aria-label="Edition" style={{ display: 'flex', gap: 6 }}>
                {(['business', 'resort'] as const).map(e => e === edition ? (
                  <span key={e} className="boe-chip" aria-current="page" style={{ borderColor: colors.brand, color: colors.brandInk, fontWeight: 600 }}>
                    {EDITION_LABELS[e]}
                  </span>
                ) : partnerId ? (
                  <Link key={e} href={`/image-editor/catalog/${partnerId}`} className="boe-chip" style={{ textDecoration: 'none' }}>{EDITION_LABELS[e]}</Link>
                ) : (
                  <span key={e} className="boe-chip" title="Not made yet" style={{ opacity: 0.55 }}>{EDITION_LABELS[e]}</span>
                ))}
              </div>
              <span style={{ flex: '1 1 260px', fontSize: 12, color: colors.secondary, lineHeight: 1.45 }}>
                Send this catalog to: {EDITION_HINTS[edition]}
                {business && ' This bed comes from the Resort edition; change it there.'}
              </span>
              {!business && !partnerId && canGenerate && (bedLockedId ? (
                <button className="boe-btn boe-btn-ghost" disabled={busy !== null} onClick={() => void makeBusiness()}>
                  Make the Business hotel edition
                </button>
              ) : (
                <span style={{ fontSize: 12, color: colors.secondary }}>Lock the king bed first to make the Business hotel edition.</span>
              ))}
            </div>

            {/* The pieces of the room set. A lock marks a piece that is done. */}
            <div role="tablist" aria-label="Pieces of the room set" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
              {PIECES.map(p => {
                const on = p.key === subjectKey
                const done = !!lockedIdOf(p.key)
                const started = generated.some(g => g.piece === p.key)
                // The locked version was made at sizes that are no longer the standard ones.
                const old = done && !!generated.find(g => g.id === lockedIdOf(p.key))?.oldSize
                return (
                  <button
                    key={p.key} role="tab" aria-selected={on} className="boe-chip" disabled={busy !== null}
                    onClick={() => choosePiece(p.key)}
                    title={old ? 'Locked, made at an old standard size' : done ? 'Locked' : started ? 'In progress' : 'Not started'}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 4,
                      borderColor: on ? colors.brand : undefined, color: on ? colors.brandInk : undefined,
                      fontWeight: on || started ? 600 : 400,
                    }}
                  >
                    {done && <Lock size={11} color={old ? colors.amber : colors.green} />}{p.label}{old && ' (old size)'}
                  </button>
                )
              })}
            </div>

            {/* The room pictures: the locked pieces placed in one universal hotel room, from two angles. */}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: colors.secondary, marginRight: 2 }}>Room pictures</span>
              <div role="tablist" aria-label="Room pictures" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {ROOMS.map(r => {
                  const on = r.key === subjectKey
                  const done = !!lockedIdOf(r.key)
                  const started = generated.some(g => g.piece === r.key)
                  return (
                    <button
                      key={r.key} role="tab" aria-selected={on} className="boe-chip" disabled={busy !== null}
                      onClick={() => choosePiece(r.key)}
                      title={done ? 'Locked' : started ? 'In progress' : 'Not started'}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: 4,
                        borderColor: on ? colors.brand : undefined, color: on ? colors.brandInk : undefined,
                        fontWeight: on || started ? 600 : 400,
                      }}
                    >
                      {done && <Lock size={11} color={colors.green} />}{r.label}
                    </button>
                  )
                })}
              </div>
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
                          {collection.lockedAt ? ` on ${when(collection.lockedAt)}` : ''}.{' '}
                          {business ? 'It is used on the bed page; the room pieces are made from the bed as it came from the Resort edition.' : 'The room pieces are made from it.'}
                        </>
                      ) : `This ${name} is locked. It is the one the catalog will use.`}
                    </span>
                    {lockedPicture?.finalUrl ? (
                      <a className="boe-btn boe-btn-ghost" href={lockedPicture.finalUrl} download><Download />Download 4K</a>
                    ) : canApprove && lockedId && (
                      <button className="boe-btn boe-btn-ghost" disabled={busy !== null} onClick={() => void setLock(lockedId)}>
                        <Download />{busy === 'lock' ? 'Making the 4K picture...' : 'Make the 4K picture'}
                      </button>
                    )}
                    {canApprove && !(business && isBed) && (
                      <button className="boe-btn boe-btn-ghost" disabled={busy !== null} onClick={() => void setLock(null)}>
                        <Unlock />{busy === 'unlock' ? 'Unlocking...' : 'Unlock'}
                      </button>
                    )}
                  </div>
                )}

                <div className="boe-card" style={{ padding: 12 }}>
                  {selected?.url ? (
                    <button
                      type="button" onClick={() => setViewing(true)} title="Open large, with its prompt"
                      style={{ display: 'block', width: '100%', padding: 0, border: 'none', background: 'none', cursor: 'zoom-in' }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={selected.url}
                        alt={`${collection.name}: ${room ? room.label : name}`}
                        style={{ display: 'block', width: '100%', aspectRatio: frame, objectFit: 'contain', borderRadius: 8, background: colors.float, opacity: busy === 'change' ? 0.5 : 1 }}
                      />
                    </button>
                  ) : (
                    <div style={{ aspectRatio: frame, borderRadius: 8, background: colors.float, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, textAlign: 'center', fontSize: 13, color: colors.secondary }}>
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
                        {selected.oldSize && (
                          <div style={{ marginTop: 2, color: colors.amber, fontWeight: 600 }}>
                            {/* One string: a text run that holds an entity lost the space after the name (Next 16.2.6, seen live). */}
                            {`Made at an old standard size. Make a fresh ${isBed ? 'bed picture' : name} to follow today's sizes.`}
                          </div>
                        )}
                      </div>
                      {selected.url && (
                        <button type="button" className="boe-btn boe-btn-ghost" onClick={() => setViewing(true)}>View large and prompt</button>
                      )}
                      {canApprove && (!locked || (business && isBed && selected.id !== lockedId)) && (
                        <button className="boe-btn boe-btn-primary" disabled={busy !== null} onClick={() => void setLock(selected.id)}>
                          <Lock />{busy === 'lock' ? 'Locking and making the 4K picture...' : `Lock this ${isBed ? 'bed' : name}`}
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
                      ref={fileRef} type="file" accept="image/*" multiple hidden
                      onChange={e => { const files = Array.from(e.target.files ?? []); e.target.value = ''; void addPhotos(files) }}
                    />
                    {references.length === 0 && !canWork && <p style={{ ...help, margin: '8px 0 0' }}>No photographs were added.</p>}
                  </div>
                )}

                {/* Owner, 5 Dec 2026: a Business hotel gets the wall-hung bedside, so its catalog's bed page shows it. */}
                {business && isBed && canGenerate && (
                  <div className="boe-card" style={{ padding: 14 }}>
                    <p style={heading}>The bed page of this catalog</p>
                    <p style={help}>
                      Shows this bed with the locked wall-hung bedside instead of the bedside tables on the floor. Lock the new
                      picture to use it on the bed page. The room pictures are still made from the bed as it came from the Resort edition.
                    </p>
                    <button className="boe-btn boe-btn-primary" disabled={busy !== null || !lockedKeys.has('bedside_wall')} onClick={() => void generate('make', { mode: 'hung_bed' })}>
                      {busy === 'make' ? 'Making the picture...' : 'Show the bed with the wall-hung bedside'}
                    </button>
                    {!lockedKeys.has('bedside_wall') && <p style={{ ...help, margin: '8px 0 0' }}>Lock the wall-hung bedside first.</p>}
                  </div>
                )}

                {isBed && bedLockedId && canGenerate && toMake.length > 0 && (
                  <div className="boe-card" style={{ padding: 14 }}>
                    <p style={heading}>Next: the room pieces</p>
                    <p style={help}>
                      {toMake.length === 1 ? 'The last piece has no picture yet' : `${toMake.length} pieces have no picture yet`}: {toMake.map(p => lower(p.label)).join(', ')}.
                      This makes {toMake.length === 1 ? 'it' : 'them one after another'} from this bed and the design brief, about half a minute each, {COST.hotel_catalog.credits * toMake.length} picture credits in all.
                      Then open each piece to change it or lock it.
                    </p>
                    <CreditNote cost={COST.hotel_catalog.credits * toMake.length} refreshKey={busy} />
                    <button className="boe-btn boe-btn-primary" style={{ width: '100%' }} disabled={busy !== null} aria-busy={busy === 'all'} onClick={() => void makeAll()}>
                      {toMake.length === 1 ? `Make the ${lower(toMake[0].label)}` : `Make the ${toMake.length} room pieces`}
                    </button>
                  </div>
                )}

                {summary && (
                  <div className="boe-card" style={{ padding: 14 }}>
                    <p style={heading}>This collection in short</p>
                    <p style={{ ...help, margin: 0, color: colors.primary }}>{summary}</p>
                  </div>
                )}

                {ownLine && (
                  <div className="boe-card" style={{ padding: 14 }}>
                    <p style={heading}>{`Design of the ${name}`}</p>
                    <p style={{ ...help, margin: 0, color: colors.primary }}>{ownLine}</p>
                  </div>
                )}

                {!room && (canGenerate || collection.designTheme) && (
                  <details className="boe-card" style={{ padding: 14 }} open={isBed || !ownLine}>
                    <summary style={{ ...heading, cursor: 'pointer' }}>{isBed ? '2. Design brief of this collection' : 'Design brief of the whole collection'}</summary>
                    <p style={help}>
                      One look for the range and one line per piece, so this collection gets its own range and does not repeat another. Each piece names its design family in [ ], or NEW.
                      {isBed ? ' It is written from the photographs, the other collections and a check of the internet. Read it, change any word, then make the bed picture. When the bed is locked, the FABRIC line is written again from the locked picture, and every seat is made in it.' : ' A change applies to pictures made after it.'}
                    </p>
                    {canGenerate ? (
                      <>
                        <textarea
                          className="boe-input" rows={14} maxLength={MAX_THEME} value={themeDraft ?? collection.designTheme ?? ''}
                          placeholder={business ? 'LOOK: ...\nWall-hung bedside [BW1]: ...\nDesk and TV wall [DW2]: ...' : 'LOOK: ...\nBedside table: ...\nStudy chair [C]: ...'}
                          style={{ width: '100%', resize: 'vertical' }}
                          onChange={e => setThemeDraft(e.target.value)}
                        />
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                          <button
                            className="boe-btn boe-btn-ghost" disabled={busy !== null || references.length === 0}
                            onClick={() => void saveTheme()}
                          >
                            {collection.designTheme ? 'Write it again from the photos' : 'Write it from the photos'}
                          </button>
                          {themeDraft !== null && themeDraft.trim() !== (collection.designTheme ?? '') && (
                            <button className="boe-btn boe-btn-primary" disabled={busy !== null} onClick={() => void saveTheme(themeDraft)}>
                              Save the brief
                            </button>
                          )}
                        </div>
                        {references.length === 0 && <p style={{ ...help, margin: '8px 0 0' }}>Add a photograph of the real bed first.</p>}
                        {!isBrief(collection.designTheme) && <p style={{ ...help, margin: '8px 0 0' }}>No brief yet. Nothing is pictured without one: it is written first, by itself, when you make a picture (two to four minutes).</p>}
                      </>
                    ) : (
                      <p style={{ ...help, margin: 0, color: colors.primary, whiteSpace: 'pre-line' }}>{collection.designTheme}</p>
                    )}
                  </details>
                )}

                {canWork && (
                  <div className="boe-card" style={{ padding: 14 }}>
                    <p style={heading}>{isBed ? '3. Make the bed picture' : room ? 'Make the room picture' : `Make the ${name}`}</p>
                    {!room && sizes && (
                      <p style={help}>
                        Size in inches: {sizeText(piece, sizes)}{piece.note ? `. ${piece.note}` : ''} (<Link href="/image-editor/catalog/sizes" style={{ color: colors.brandInk }}>standard sizes</Link>).
                        {!isBed && (piece.key === 'bedside' && collection.designTheme
                          ? ' It is copied from the bedside table in the locked king bed picture, so the two always match.'
                          : ` It is made from the locked king bed, in the same wood, finish and upholstery${collection.designTheme ? ', in the design brief above' : ''}.`)}
                      </p>
                    )}
                    {room && inRoom && (
                      <>
                        <p style={help}>
                          The room is built from the locked pieces of this collection. A piece that is not locked is left out.
                        </p>
                        {lockedKeys.has(TWIN_PIECE) && (
                          <div style={{ display: 'flex', gap: 16, marginBottom: 10 }}>
                            {(['king', 'twin'] as const).map(b => (
                              <label key={b} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: colors.primary, cursor: 'pointer' }}>
                                <input type="radio" name="roomBed" checked={bedInRoom === b} onChange={() => setRoomBed(b)} />
                                {b === 'king' ? 'King bed' : 'Twin beds'}
                              </label>
                            ))}
                          </div>
                        )}
                        <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 12px', fontSize: 13, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {[bedInRoom === 'twin' ? TWIN_PIECE : BED_PIECE, ...placesFor(edition)[room.view].map(p => p.piece)].map(key => (
                            <li key={key} style={{ display: 'flex', gap: 6, alignItems: 'center', color: inRoom.has(key) ? colors.primary : colors.muted }}>
                              {inRoom.has(key) ? <Lock size={12} color={colors.green} /> : <span style={{ width: 12 }} />}
                              {pieceOf(key)?.label}
                              {!inRoom.has(key) && <span style={{ fontSize: 12 }}>{lockedKeys.has(key) ? '(left out: its partner is not locked)' : '(not locked, left out)'}</span>}
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                    {headboardChoices && (
                      <>
                        {isBed && <p style={help}>How wide is the headboard on the real bed? If it has side wings, choose the first one.</p>}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
                          {headboardChoices.map(c => (
                            <label key={c.value} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: colors.primary, cursor: 'pointer' }}>
                              <input type="radio" name="headboard" checked={headboards[piece.key] === c.value} onChange={() => setHeadboards(old => ({ ...old, [piece.key]: c.value }))} />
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
                      onClick={() => void make()}
                    >
                      {busy === 'make' ? 'Making the picture...'
                        : isBed ? (versions.length ? 'Make a fresh bed picture' : 'Make the bed picture')
                          : room ? (versions.length ? 'Make a fresh room picture' : 'Make the room picture')
                            : versions.length ? `Make a fresh ${name}` : `Make the ${name}`}
                    </button>
                    {!canMake && (
                      <p style={{ ...help, margin: '8px 0 0' }}>
                        {isBed ? 'Add a photograph of the real bed first.' : roomBlock ?? 'Lock the king bed first. The room pieces are made from the locked bed.'}
                      </p>
                    )}
                  </div>
                )}

                {canWork && selected && (
                  <div className="boe-card" style={{ padding: 14 }}>
                    <p style={heading}>{isBed ? '4. Change this' : 'Change this'}</p>
                    <p style={help}>
                      Say one change in plain words, for example {room ? 'something in the room you do not want' : 'something the factory cannot make'}. Everything else stays the same,
                      and the picture you see now is kept as an older version.
                      {!isBed && !room && ' A very small change can come back looking the same: say it with a size, or make a fresh picture.'}
                    </p>
                    {isBed && !business && briefLine(collection.designTheme ?? null, 'bedside') && (
                      <div style={{ marginBottom: 12 }}>
                        <button
                          type="button" className="boe-btn boe-btn-ghost" style={{ width: '100%' }}
                          disabled={busy !== null} aria-busy={busy === 'change'}
                          onClick={() => void generate('change', { mode: 'bedsides', pictureId: selected.id })}
                        >
                          New bedside tables from the brief
                        </button>
                        <p style={{ ...help, margin: '6px 0 0' }}>
                          Replaces only the two bedside tables in this picture with the bedside table of the design brief. Use it when
                          the bed was made before the brief, or after the bedside line changed. Uses 2 credits. Then look and lock the bed.
                        </p>
                      </div>
                    )}
                    <textarea
                      className="boe-input" rows={3} value={instruction} maxLength={MAX_INSTRUCTION}
                      placeholder={isBed ? 'For example: remove the brass lines' : room ? 'For example: remove the floor lamp' : 'For example: remove the metal lines'}
                      style={{ width: '100%', resize: 'vertical' }}
                      onChange={e => setInstruction(e.target.value)}
                    />
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '8px 0 12px' }}>
                      {(room ? ROOM_CHANGE_CHIPS : isBed ? CHANGE_CHIPS : (SEATING as readonly string[]).includes(piece.key) ? SEAT_CHANGE_CHIPS : PIECE_CHANGE_CHIPS).map(chip => (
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
                  <p style={{ ...help, margin: 0 }}>Your access can look at this collection. Making and changing pictures needs &quot;Make and change pictures&quot; on the Hotel Catalog.</p>
                )}
              </div>
            </div>

            {/* The catalog PDF: the locked pictures only, with sizes and materials, no prices. */}
            {canGenerate && (
              <div className="boe-card" style={{ padding: 14, marginTop: 16, maxWidth: 760 }}>
                <p style={heading}>Catalog PDF</p>
                <p style={help}>
                  Made from the locked pictures: {lockedRooms} room picture{lockedRooms === 1 ? '' : 's'} and {lockedPieces.length} of {PIECES.length} pieces,
                  each with its size and materials. No prices. Small enough to send on WhatsApp or by email.
                  {notLocked.length > 0 && ` Not locked, so left out: ${notLocked.join(', ')}.`}
                  {without4k > 0 && ` ${without4k} locked picture${without4k === 1 ? ' has' : 's have'} no 4K picture yet; the catalog uses ${without4k === 1 ? 'it' : 'them'} as locked.`}
                </p>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
                  <label style={{ flex: '1 1 260px', fontSize: 12, color: colors.secondary }}>
                    Title on the cover
                    <input className="boe-input" style={{ width: '100%', marginTop: 4 }} maxLength={MAX_NAME}
                      value={pdfTitle ?? collection.name} onChange={e => setPdfTitle(e.target.value)} />
                  </label>
                  <label style={{ flex: '1 1 360px', fontSize: 12, color: colors.secondary }}>
                    Finish (shown on every piece; leave empty to leave it out)
                    <input className="boe-input" style={{ width: '100%', marginTop: 4 }} maxLength={MAX_FINISH}
                      placeholder="For example: Walnut veneer, matte finish; grey fabric"
                      value={finish} onChange={e => setFinish(e.target.value)} />
                  </label>
                </div>
                <button
                  className="boe-btn boe-btn-primary"
                  disabled={busy !== null || !bedLockedId || !title}
                  aria-busy={busy === 'pdf'}
                  onClick={() => void makePdf()}
                >
                  <FileText />{busy === 'pdf' ? 'Making the catalog...' : 'Make the catalog PDF'}
                </button>
                {!bedLockedId && <p style={{ ...help, margin: '8px 0 0' }}>Lock the king bed first.</p>}
              </div>
            )}
          </>
        )}
      </div>
    </ImageEditorLayout>
  )
}
