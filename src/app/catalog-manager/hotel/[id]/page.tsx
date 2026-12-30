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
import { BookOpen, Download, FileText, FlipHorizontal2, Lock, Unlock, Upload, X } from 'lucide-react'
import { LoadingScreen } from '@/components/ui/atoms'
import { AppLink as Link } from '@/components/ui/AppLink'
import { HotelCatalogLayout } from '@/components/catalogManager/CatalogLayout'
import { CreditNote } from '@/components/imageCredits/CreditNote'
import { FinanceModal } from '@/app/finance/components/FinanceModalShell'
import { colors } from '@/lib/tokens'
import { COST } from '@/lib/imageCredits/costs'
import { shrinkPhoto } from '@/lib/vendors/photos'
import {
  BED_PIECE, CHANGE_CHIPS, EDITION_HINTS, EDITION_LABELS, instructionProblem, MAX_FINISH, MAX_INSTRUCTION, MAX_NAME, MAX_REFERENCES, MAX_THEME, PIECE_CHANGE_CHIPS, SEAT_CHANGE_CHIPS,
  type CatalogCollection, type CatalogPicture, type Edition,
} from '@/lib/hotelCatalog/catalog'
import { briefLine, briefParts, briefSummary, isBrief, SEATING, withFabric } from '@/lib/hotelCatalog/library'
import { pieceOf, piecesFor, sizeText } from '@/lib/hotelCatalog/pieces'
import type { Sizes } from '@/lib/hotelCatalog/sizes'
import {
  placesFor, ROOM_CHANGE_CHIPS, roomPieces, roomProblem, roomsFor, TWIN_PIECE, type RoomBed,
} from '@/lib/hotelCatalog/rooms'
import type { Headboard } from '@/lib/hotelCatalog/sizeGuide'
import { PictureViewer } from '../PictureViewer'
import { ClientDetailsModal } from './ClientDetailsModal'
import { errorOf, useCatalogSession } from '../useCatalogSession'
import styles from './collection.module.css'

type Busy = 'photo' | 'theme' | 'make' | 'all' | 'change' | 'mirror' | 'lock' | 'unlock' | 'pdf' | 'edition' | null

// The line under the logo of the full-screen wait. Every action covers the page (owner, 4 Dec 2026:
// with the page open behind a half-minute wait, people thought it had hung and kept pressing).
const WAIT: Record<Exclude<Busy, null>, string> = {
  photo: 'Updating the photographs...',
  theme: 'Studying the bed, checking the internet and the other collections, and writing the design brief. This takes two to four minutes.',
  make: 'Making the picture. This takes about half a minute.',
  all: 'Making the room pieces one after another. About half a minute each.',
  change: 'Making the change. This takes about half a minute.',
  mirror: 'Mirroring the picture...',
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
  const [tab, setTab] = useState<'picture' | 'brief'>('picture')
  const [editingBrief, setEditingBrief] = useState(false)
  const [pdfOpen, setPdfOpen] = useState(false)
  // The Create catalogue screen sends people here to type what the client reads, and gets them back when it is saved.
  const [fromCatalogue] = useState(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('details'))
  const [detailsOpen, setDetailsOpen] = useState(fromCatalogue)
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
  /** Its bed is a copy of a Resort collection's; a Business hotel collection made from photographs has its own. */
  const copied = !!collection?.pairOf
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
  // What the catalog PDF will hold (the server reads the same locks).
  const lockedRooms = ROOMS.filter(r => lockedKeys.has(r.key)).length
  const lockedPieces = PIECES.filter(p => lockedKeys.has(p.key))
  const notLocked = PIECES.filter(p => !lockedKeys.has(p.key)).map(p => p.label)
  const without4k = generated.filter(p => (p.locked || p.id === bedLockedId) && !p.finalUrl).length
  /** This piece's own design line from the brief, shown on its tab. */
  const ownLine = room || isBed ? null : briefLine(collection?.designTheme ?? null, piece.key)
  const summary = briefSummary(collection?.designTheme ?? null)
  /** The room pieces with no picture yet: what "Make the room pieces" makes. */
  const toMake = PIECES.filter(p => p.key !== BED_PIECE && !generated.some(g => g.piece === p.key))

  const choosePiece = (key: string) => { setPieceKey(key); setTab('picture'); setSelectedId(null); setInstruction(''); setError(null) }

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

  const generate = async (kind: 'make' | 'change' | 'mirror', body: Record<string, unknown>) => {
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
    if (answer?.collection) router.push(`/catalog-manager/hotel/${answer.collection.id}`)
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
      setPdfOpen(false)
    } catch {
      setError('The catalog could not be made. Please try again.')
    } finally {
      runningRef.current = false
      setBusy(null)
    }
  }

  if (!profile || (!collection && !missing && !error)) return <LoadingScreen message="Loading the collection..." />

  const pictureOf = (key: string) => generated.find(p => p.id === lockedIdOf(key)) ?? generated.findLast(p => p.piece === key)
  const isBedset = (key: string) => key === BED_PIECE || key === TWIN_PIECE || key.startsWith('bedside')
  const isSeat = (key: string) => (SEATING as readonly string[]).includes(key)
  const railGroups: Array<{ label: string; items: ReadonlyArray<{ key: string; label: string }> }> = [
    { label: 'Beds', items: PIECES.filter(p => isBedset(p.key)) },
    { label: 'Seating', items: PIECES.filter(p => isSeat(p.key)) },
    { label: 'Tables and storage', items: PIECES.filter(p => !isBedset(p.key) && !isSeat(p.key)) },
    { label: 'Room pictures', items: ROOMS },
  ]

  const canLock = !!selected && canApprove && (!locked || (business && isBed && selected.id !== lockedId))
  const subjectLabel = room ? room.label : piece.label
  const parts = briefParts(collection?.designTheme ?? null)
  const partOf = (label: string) => parts.find(p => p.label.toUpperCase() === label)?.text
  const pieceParts = parts.filter(p => !['LOOK', 'FABRIC', 'IN SHORT'].includes(p.label.toUpperCase()))
  const unsaved = themeDraft !== null && themeDraft.trim() !== (collection?.designTheme ?? '')
  const typing = canGenerate && (editingBrief || unsaved || !collection?.designTheme)

  const photosCard = collection && isBed && (
    <section className={`boe-card ${styles.card}`}>
      <h3>Photographs of the real bed</h3>
      {canWork && (
        <p>
          Up to {MAX_REFERENCES}. One of the whole bed from the front and one close-up of the wood work best.
          The picture copies this bed.
        </p>
      )}
      <div className={styles.photos}>
        {references.map(p => (
          <div key={p.id}>
            {p.url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.url} alt="Photograph of the real bed" />
            )}
            {canWork && (
              <button onClick={() => void removePhoto(p.id)} disabled={busy !== null} aria-label="Remove this photograph" title="Remove this photograph">
                <X size={14} />
              </button>
            )}
          </div>
        ))}
        {canWork && references.length < MAX_REFERENCES && (
          <button className={`boe-btn boe-btn-ghost ${styles.addPhoto}`} disabled={busy !== null} onClick={() => fileRef.current?.click()}>
            <Upload />{busy === 'photo' ? 'Adding...' : 'Add photo'}
          </button>
        )}
      </div>
      <input
        ref={fileRef} type="file" accept="image/*" multiple hidden
        onChange={e => { const files = Array.from(e.target.files ?? []); e.target.value = ''; void addPhotos(files) }}
      />
      {references.length === 0 && !canWork && <p>No photographs were added.</p>}
    </section>
  )

  const makeCard = collection && canWork && (
    <section className={`boe-card ${styles.card}`}>
      <h3>{versions.length ? 'Make a fresh one' : isBed ? 'Make the bed picture' : room ? 'Make the room picture' : `Make the ${name}`}</h3>
      {!room && sizes && (
        <p>
          Size in inches: {sizeText(piece, sizes)}{piece.note ? `. ${piece.note}` : ''} (<Link href="/catalog-manager/hotel/sizes" style={{ color: colors.brandInk }}>standard sizes</Link>).
          {!isBed && (piece.key === 'bedside' && collection.designTheme
            ? ' It is copied from the bedside table in the locked king bed picture, so the two always match.'
            : ` It is made from the locked king bed, in the same wood, finish and upholstery${collection.designTheme ? ', and the design brief' : ''}.`)}
        </p>
      )}
      {room && inRoom && (
        <>
          <p>The room is built from the locked pieces of this collection. A piece that is not locked is left out.</p>
          {lockedKeys.has(TWIN_PIECE) && (
            <div className={styles.options}>
              {(['king', 'twin'] as const).map(b => (
                <label key={b}>
                  <input type="radio" name="roomBed" checked={bedInRoom === b} onChange={() => setRoomBed(b)} />
                  {b === 'king' ? 'King bed' : 'Twin beds'}
                </label>
              ))}
            </div>
          )}
          <ul className={styles.inRoom}>
            {[bedInRoom === 'twin' ? TWIN_PIECE : BED_PIECE, ...placesFor(edition)[room.view].map(p => p.piece)].map(key => (
              <li key={key} style={{ color: inRoom.has(key) ? colors.primary : colors.muted }}>
                {inRoom.has(key) ? <Lock size={12} color={colors.green} /> : <span style={{ width: 12 }} />}
                {pieceOf(key)?.label}
                {!inRoom.has(key) && <small>{lockedKeys.has(key) ? '(left out: its partner is not locked)' : '(not locked, left out)'}</small>}
              </li>
            ))}
          </ul>
        </>
      )}
      {headboardChoices && (
        <>
          {isBed && <p>How wide is the headboard on the real bed? If it has side wings, choose the first one.</p>}
          <div className={styles.options}>
            {headboardChoices.map(c => (
              <label key={c.value}>
                <input type="radio" name="headboard" checked={headboards[piece.key] === c.value} onChange={() => setHeadboards(old => ({ ...old, [piece.key]: c.value }))} />
                {c.label}
              </label>
            ))}
          </div>
        </>
      )}
      <CreditNote cost={COST.hotel_catalog.credits} refreshKey={busy} />
      <button
        className={`boe-btn ${versions.length ? 'boe-btn-ghost' : 'boe-btn-primary'} ${styles.wide}`}
        disabled={busy !== null || !canMake} aria-busy={busy === 'make'} onClick={() => void make()}
      >
        {busy === 'make' ? 'Making the picture...'
          : `${isBed ? (versions.length ? 'Make a fresh bed picture' : 'Make the bed picture')
            : room ? (versions.length ? 'Make a fresh room picture' : 'Make the room picture')
              : versions.length ? `Make a fresh ${name}` : `Make the ${name}`} · ${COST.hotel_catalog.credits} credits`}
      </button>
      {!canMake ? (
        <p className={styles.under}>{isBed ? 'Add a photograph of the real bed first.' : roomBlock ?? 'Lock the king bed first. The room pieces are made from the locked bed.'}</p>
      ) : !room && !isBrief(collection.designTheme) && (
        <p className={styles.under}>There is no design brief yet, so it is written first, by itself (two to four minutes).</p>
      )}
    </section>
  )

  return (
    <HotelCatalogLayout
      profile={profile}
      title={collection?.name ?? 'Hotel Catalog'}
      subtitle="The king bed first, then the room pieces in the same look"
      onSignOut={signOut}
      actions={collection && (
        <>
          {/* Owner, 5 Dec 2026: two editions of every bed, each with its own catalog. */}
          <div role="group" aria-label="Edition" className={styles.editions}>
            {(['resort', 'business'] as const).map(e => e === edition ? (
              <span key={e} aria-current="page" title={EDITION_HINTS[e]}>{EDITION_LABELS[e]}</span>
            ) : partnerId ? (
              <Link key={e} href={`/catalog-manager/hotel/${partnerId}`} title={EDITION_HINTS[e]}>{EDITION_LABELS[e]}</Link>
            ) : e === 'business' && canGenerate ? (
              <button key={e} type="button" disabled={busy !== null || !bedLockedId} title={bedLockedId ? 'Make the Business hotel edition with a copy of this bed' : 'Lock the king bed first'} onClick={() => void makeBusiness()}>+ {EDITION_LABELS[e]}</button>
            ) : (
              <span key={e} title={business ? 'This bed was made for the Business hotel edition only' : 'Not made yet'} className={styles.notYet}>{EDITION_LABELS[e]}</span>
            ))}
          </div>
          <div className={styles.progress}>
            <span><b>{lockedPieces.length} of {PIECES.length}</b> pieces locked</span>
            <progress max={PIECES.length} value={lockedPieces.length} aria-label="Pieces locked" />
          </div>
          {canGenerate && (
            <button className="boe-btn boe-btn-ghost" disabled={busy !== null} onClick={() => { setError(null); setPdfOpen(true) }}><FileText />Detailed PDF</button>
          )}
          {canApprove && (
            <button
              className="boe-btn boe-btn-ghost" disabled={busy !== null || !bedLockedId} title={bedLockedId ? 'The name, finishes and product codes a client reads' : 'Lock the king bed first'}
              onClick={() => { setError(null); setDetailsOpen(true) }}
            ><BookOpen />Client details</button>
          )}
        </>
      )}
    >
      {/* Fixed, above everything, and it takes the clicks from its first frame; it fades in after 0.8 s, so a quick action never flashes it. */}
      {busy && <LoadingScreen message={busy === 'all' && progress ? progress : WAIT[busy]} />}
      {viewing && selected?.url && collection && (
        <PictureViewer
          key={selected.id} title={`${collection.name}: ${subjectLabel}`} picture={selected}
          base={base} call={call} onClose={() => setViewing(false)}
        />
      )}

      {detailsOpen && collection && bedLockedId && canApprove && (
        <ClientDetailsModal
          collection={collection} base={base} call={call} missingRooms={ROOMS.length - lockedRooms}
          pictures={lockedPieces.flatMap(p => { const url = pictureOf(p.key)?.url; return url ? [{ key: p.key, label: p.label, url }] : [] })}
          onClose={() => setDetailsOpen(false)}
          onSaved={saved => {
            setCollection(c => c && { ...c, catalogue: saved.catalogue }); setDetailsOpen(false)
            if (fromCatalogue) router.back()
          }}
        />
      )}

      {/* The detailed PDF, a page per piece: the locked pictures only, with sizes and materials, no prices. */}
      {pdfOpen && collection && canGenerate && (
        <FinanceModal title="Detailed PDF" onClose={() => setPdfOpen(false)} width="560px">
          <div className={styles.pdf}>
            {error && <div className="boe-alert-red" role="alert">{error}</div>}
            <p>
              Made from the locked pictures: {lockedRooms} room picture{lockedRooms === 1 ? '' : 's'} and {lockedPieces.length} of {PIECES.length} pieces,
              one page each, with its size and materials. No prices. Small enough to send on WhatsApp or by email.
            </p>
            {notLocked.length > 0 && <p>Not locked, so left out: {notLocked.join(', ')}.</p>}
            {without4k > 0 && <p>{`${without4k} locked picture${without4k === 1 ? ' has' : 's have'} no 4K picture yet; the catalog uses ${without4k === 1 ? 'it' : 'them'} as locked.`}</p>}
            <label>
              Title on the cover
              <input className="boe-input" maxLength={MAX_NAME} value={pdfTitle ?? collection.name} onChange={e => setPdfTitle(e.target.value)} />
            </label>
            <label>
              Finish (shown on every piece; leave empty to leave it out)
              <input className="boe-input" maxLength={MAX_FINISH} placeholder="For example: Walnut veneer, matte finish; grey fabric" value={finish} onChange={e => setFinish(e.target.value)} />
            </label>
            <button className="boe-btn boe-btn-primary" disabled={busy !== null || !bedLockedId || !title} aria-busy={busy === 'pdf'} onClick={() => void makePdf()}>
              <FileText />{busy === 'pdf' ? 'Making the catalog...' : 'Make the catalog PDF'}
            </button>
            {!bedLockedId && <p>Lock the king bed first.</p>}
          </div>
        </FinanceModal>
      )}

      {missing && <div className="boe-alert-amber" style={{ fontSize: 13 }}>That collection no longer exists.</div>}
      {error && !pdfOpen && <div className="boe-alert-red" role="alert" style={{ marginBottom: 12, fontSize: 13 }}>{error}</div>}

      {collection && (
        <div className={styles.page}>

          {/* Every piece and room picture, with what it looks like now and whether it is done. */}
          <nav className={`boe-card ${styles.rail}`} aria-label="Pieces of the collection">
            {railGroups.map(group => (
              <div key={group.label} role="group" aria-label={group.label}>
                <h2>{group.label}</h2>
                {group.items.map(item => {
                  const on = item.key === subjectKey
                  const shown = pictureOf(item.key)
                  const done = !!lockedIdOf(item.key)
                  // The locked version was made at sizes that are no longer the standard ones.
                  const old = done && !!shown?.oldSize
                  return (
                    <button
                      key={item.key} type="button" className={styles.row} aria-current={on || undefined} disabled={busy !== null}
                      onClick={() => choosePiece(item.key)} title={old ? 'Locked, made at an old standard size' : undefined}
                    >
                      {shown?.url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={shown.url} alt="" />
                      ) : <i />}
                      <span className={shown ? undefined : styles.quiet}>{item.label}</span>
                      {shown && <em className={done && !old ? styles.done : styles.review}>{old ? 'Old size' : done ? 'Locked' : 'Review'}</em>}
                    </button>
                  )
                })}
              </div>
            ))}
            <Link href="/catalog-manager/hotel/sizes" className={styles.sizesLink}>Standard sizes</Link>
          </nav>

          <section className={`boe-card ${styles.middle}`} aria-label={tab === 'picture' ? subjectLabel : 'Design brief'}>
            <div className={styles.tabs}>
              <button type="button" aria-pressed={tab === 'picture'} onClick={() => setTab('picture')}>Picture</button>
              <button type="button" aria-pressed={tab === 'brief'} onClick={() => setTab('brief')}>Design brief{unsaved ? ' (not saved)' : ''}</button>
            </div>

            {tab === 'picture' ? (
              <>
                <div className={styles.stage}>
                  {selected?.url ? (
                    <button type="button" onClick={() => setViewing(true)} title="Open large, with its prompt">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={selected.url} alt={`${collection.name}: ${room ? room.label : name}`} />
                    </button>
                  ) : (
                    <p>{selected ? 'This picture could not be shown. Reload the page.' : `The ${name} picture will show here.`}</p>
                  )}
                </div>
                {selected && (
                  <div className={styles.foot}>
                    {versions.length > 1 && <div className={styles.versions} role="group" aria-label="All versions">
                      {versions.map((p, i) => (
                        <button
                          key={p.id} type="button" aria-pressed={p.id === selected.id} title={p.instruction ?? 'First picture'}
                          onClick={() => setSelectedId(p.id)}
                        >
                          {p.url && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={p.url} alt={`Version ${versions.length - i}`} loading="lazy" decoding="async" />
                          )}
                          {p.id === lockedId && <span><Lock size={10} /></span>}
                        </button>
                      ))}
                    </div>}
                    <div className={styles.meta}>
                      <div>
                        <b>{selected.id === lockedId ? 'Locked version' : `Version ${versions.length - versions.indexOf(selected)} of ${versions.length}`}</b>
                        {' · '}{when(selected.createdAt)}
                        {selected.instruction && <div className={styles.asked} title={selected.instruction}>Change asked for: {selected.instruction}</div>}
                        {selected.oldSize && (
                          <div style={{ color: colors.amber, fontWeight: 600 }}>
                            {/* One string: a text run that holds an entity lost the space after the name (Next 16.2.6, seen live). */}
                            {`Made at an old standard size. Make a fresh ${isBed ? 'bed picture' : name} to follow today's sizes.`}
                          </div>
                        )}
                      </div>
                      {selected.url && <button type="button" className="boe-btn boe-btn-ghost" onClick={() => setViewing(true)}>View large and prompt</button>}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className={styles.brief}>
                {typing ? (
                  <>
                    <p>
                      One look for the range and one line per piece, so this collection does not repeat another. Each piece names its design family in [ ], or NEW.
                      A change applies to pictures made after it. When the bed is locked, the FABRIC line is written again from the locked picture, and every seat is made in it.
                    </p>
                    <textarea
                      className="boe-input" rows={16} maxLength={MAX_THEME} value={themeDraft ?? collection.designTheme ?? ''} aria-label="Design brief"
                      placeholder={business ? 'LOOK: ...\nWall-hung bedside [BW1]: ...\nDesk and TV wall [DW2]: ...' : 'LOOK: ...\nBedside table: ...\nStudy chair [C]: ...'}
                      onChange={e => setThemeDraft(e.target.value)}
                    />
                    <div className={styles.briefButtons}>
                      {unsaved && (
                        <button className="boe-btn boe-btn-primary" disabled={busy !== null} onClick={() => void saveTheme(themeDraft).then(ok => { if (ok) setEditingBrief(false) })}>
                          Save the brief
                        </button>
                      )}
                      {collection.designTheme ? (
                        <button className="boe-btn boe-btn-ghost" disabled={busy !== null} onClick={() => { setThemeDraft(null); setEditingBrief(false) }}>
                          {unsaved ? 'Discard changes' : 'Close'}
                        </button>
                      ) : (
                        <button className="boe-btn boe-btn-primary" disabled={busy !== null || references.length === 0} onClick={() => void saveTheme()}>Write it from the photos</button>
                      )}
                    </div>
                    {references.length === 0 && <p>Add a photograph of the real bed first.</p>}
                  </>
                ) : !collection.designTheme ? <p>This collection has no design brief yet.</p> : (
                  <>
                    <div className={styles.briefTop}>
                      <div>
                        {summary && <><h3>This collection in short</h3><p>{summary}</p></>}
                      </div>
                      {canGenerate && (
                        <div className={styles.briefButtons}>
                          <button className="boe-btn boe-btn-ghost" disabled={busy !== null || references.length === 0} onClick={() => void saveTheme()}>Write it again from the photos</button>
                          <button className="boe-btn boe-btn-ghost" disabled={busy !== null} onClick={() => setEditingBrief(true)}>Edit</button>
                        </div>
                      )}
                    </div>
                    <div className={styles.look}>
                      {partOf('LOOK') && <div><h3>Look</h3><p>{partOf('LOOK')}</p></div>}
                      {partOf('FABRIC') && <div><h3>Fabric</h3><p>{partOf('FABRIC')}</p>{bedLockedId && <small>Every seat is made in it.</small>}</div>}
                    </div>
                    <div className={styles.lines}>
                      {pieceParts.map((p, i) => (
                        <div key={i}>
                          {p.label && <h4>{p.label === 'SHARED' ? 'Shared with other collections' : p.label === 'RESEARCH' ? 'Research' : p.label}{p.code && <span>{p.code === 'NEW' ? 'New design' : `Family ${p.code}`}</span>}</h4>}
                          <p>{p.text}</p>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </section>

          <div className={styles.side}>
            <section className={`boe-card ${styles.card}`}>
              <div className={styles.subject}>
                <h2>{subjectLabel}</h2>
                <span className={locked ? styles.pillDone : versions.length ? styles.pillReview : styles.pillNone}>{locked ? 'Locked' : versions.length ? 'To review' : 'Not made'}</span>
              </div>
              <p>
                {locked ? (isBed ? (
                  <>
                    Locked{collection.lockedByName ? ` by ${collection.lockedByName}` : ''}{collection.lockedAt ? ` on ${when(collection.lockedAt)}` : ''}.{' '}
                    {business ? 'It is used on the bed page; the room pieces are made from the bed without its wall-hung bedside.' : 'The room pieces are made from it.'}
                  </>
                ) : 'It is the one the catalog will use.')
                  : versions.length ? (canApprove ? 'Lock it when the factory can build it.' : 'Someone who can lock designs has to lock it.')
                    : 'It has no picture yet.'}
              </p>
              {canLock && (
                <button className={`boe-btn boe-btn-primary ${styles.wide}`} disabled={busy !== null} onClick={() => void setLock(selected.id)}>
                  <Lock />{busy === 'lock' ? 'Locking and making the 4K picture...' : `Lock ${versions.length > 1 ? 'this version' : `the ${isBed ? 'bed' : name}`}`}
                </button>
              )}
              {locked && (
                <div className={styles.pair}>
                  {lockedPicture?.finalUrl ? (
                    <a className="boe-btn boe-btn-ghost" href={lockedPicture.finalUrl} download><Download />Download 4K</a>
                  ) : canApprove && lockedId && (
                    <button className="boe-btn boe-btn-ghost" disabled={busy !== null} onClick={() => void setLock(lockedId)}><Download />Make the 4K picture</button>
                  )}
                  {canApprove && !(copied && isBed) && (
                    <button className="boe-btn boe-btn-ghost" disabled={busy !== null} onClick={() => void setLock(null)}><Unlock />Unlock</button>
                  )}
                </div>
              )}
            </section>

            {isBed && bedLockedId && canGenerate && toMake.length > 0 && (
              <section className={`boe-card ${styles.card} ${styles.next}`}>
                <h3>Next: the room pieces</h3>
                <p>
                  {toMake.length === 1 ? 'The last piece has no picture yet' : `${toMake.length} pieces have no picture yet`}: {toMake.map(p => lower(p.label)).join(', ')}.
                  About half a minute each, {COST.hotel_catalog.credits * toMake.length} picture credits in all.
                </p>
                <CreditNote cost={COST.hotel_catalog.credits * toMake.length} refreshKey={busy} />
                <button className={`boe-btn boe-btn-primary ${styles.wide}`} disabled={busy !== null} aria-busy={busy === 'all'} onClick={() => void makeAll()}>
                  {toMake.length === 1 ? `Make the ${lower(toMake[0].label)}` : `Make the ${toMake.length} room pieces`}
                </button>
              </section>
            )}

            {/* Owner, 5 Dec 2026: a Business hotel gets the wall-hung bedside, so its catalog's bed page shows it. */}
            {business && isBed && canGenerate && (
              <section className={`boe-card ${styles.card}`}>
                <h3>The bed page of this catalog</h3>
                <p>
                  Shows this bed with the locked wall-hung bedside instead of the bedside tables on the floor. Lock the new
                  picture to use it on the bed page. The room pictures are still made from the bed as it was before.
                </p>
                <button className={`boe-btn boe-btn-ghost ${styles.wide}`} disabled={busy !== null || !lockedKeys.has('bedside_wall')} onClick={() => void generate('make', { mode: 'hung_bed' })}>
                  {busy === 'make' ? 'Making the picture...' : 'Show the bed with the wall-hung bedside'}
                </button>
                {!lockedKeys.has('bedside_wall') && <p className={styles.under}>Lock the wall-hung bedside first.</p>}
              </section>
            )}

            {versions.length === 0 && photosCard}
            {versions.length === 0 && makeCard}

            {canWork && selected && (
              <section className={`boe-card ${styles.card}`}>
                <h3>Change this</h3>
                <textarea
                  className="boe-input" rows={3} value={instruction} maxLength={MAX_INSTRUCTION} aria-label="Change this"
                  placeholder={`One change in plain words, for example: ${isBed ? 'remove the brass lines' : room ? 'remove the floor lamp' : 'remove the metal lines'}`}
                  onChange={e => setInstruction(e.target.value)}
                />
                <div className={styles.chips}>
                  {(room ? ROOM_CHANGE_CHIPS : isBed ? CHANGE_CHIPS : isSeat(piece.key) ? SEAT_CHANGE_CHIPS : PIECE_CHANGE_CHIPS).map(chip => (
                    <button key={chip} type="button" className="boe-chip" onClick={() => setInstruction(chip)}>{chip.replace(/\.$/, '')}</button>
                  ))}
                </div>
                <button
                  className={`boe-btn ${canLock ? 'boe-btn-ghost' : 'boe-btn-primary'} ${styles.wide}`}
                  disabled={busy !== null || !instruction.trim()} aria-busy={busy === 'change'} onClick={change}
                >
                  {busy === 'change' ? 'Making the change...' : `Make the change · ${COST.hotel_catalog.credits} credits`}
                </button>
                <p className={styles.under}>
                  Everything else stays the same, and this picture is kept as an older version.
                  {!isBed && !room && ' Say a small change with a size, or it can come back looking the same.'}
                </p>
                {!room && (
                  <div className={styles.extra}>
                    <button
                      type="button" className={`boe-btn boe-btn-ghost ${styles.wide}`} disabled={busy !== null} aria-busy={busy === 'mirror'}
                      onClick={() => void generate('mirror', { mode: 'mirror', pictureId: selected.id })}
                    >
                      <FlipHorizontal2 />{busy === 'mirror' ? 'Mirroring...' : 'Mirror this picture · free'}
                    </button>
                    <p className={styles.under}>
                      Turns it to face the other way.{(isBed || piece.key === TWIN_PIECE) && ' Every bed in the catalog has its foot towards the left.'}{' '}
                      Anything on one side only, such as a switch, moves to the other side.
                    </p>
                  </div>
                )}
                {isBed && !business && briefLine(collection.designTheme ?? null, 'bedside') && (
                  <div className={styles.extra}>
                    <button
                      type="button" className={`boe-btn boe-btn-ghost ${styles.wide}`} disabled={busy !== null} aria-busy={busy === 'change'}
                      onClick={() => void generate('change', { mode: 'bedsides', pictureId: selected.id })}
                    >
                      New bedside tables from the brief
                    </button>
                    <p className={styles.under}>
                      Replaces only the two bedside tables with the one in the design brief. Use it when the bed was made before the brief,
                      or after the bedside line changed. Uses 2 credits.
                    </p>
                  </div>
                )}
              </section>
            )}

            {versions.length > 0 && makeCard}

            {ownLine && (
              <section className={`boe-card ${styles.card}`}>
                <h3>{`Design of the ${name}`}</h3>
                <p>{ownLine}</p>
              </section>
            )}

            {versions.length > 0 && photosCard}

            {isBed && (
              <section className={`boe-card ${styles.card}`}>
                <h3>{EDITION_LABELS[edition]} edition</h3>
                <p>
                  Send this catalog to: {EDITION_HINTS[edition]}
                  {copied && ' This bed comes from the Resort edition; change it there.'}
                </p>
                {!business && !partnerId && canGenerate && (bedLockedId ? (
                  <button className={`boe-btn boe-btn-ghost ${styles.wide}`} disabled={busy !== null} onClick={() => void makeBusiness()}>Make the Business hotel edition</button>
                ) : (
                  <p className={styles.under}>Lock the king bed first to make the Business hotel edition.</p>
                ))}
              </section>
            )}

            {!canGenerate && (
              <p className={styles.under}>Your access can look at this collection. Making and changing pictures needs &quot;Make and change pictures&quot; on the Hotel Catalog.</p>
            )}
          </div>
        </div>
      )}
    </HotelCatalogLayout>
  )
}
