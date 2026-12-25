'use client'

// The hub's list: one row per person's page, grouped by what it waits for, each with the one thing to do next. What a
// row says is worked out in lib/incentive/senior/offerBoard.ts; the names come from the database.

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight, Ban, Check, Clock, FileText, Link2, MoreHorizontal } from 'lucide-react'
import { AppLink } from '@/components/ui/AppLink'
import { Toast, useToast } from '@/components/ui/toast'
import type { OwnerDocListItem } from '@/lib/incentive/senior/ownerApi'
import type { SharePerson } from '@/lib/incentive/senior/offerApi'
import { offerGroups, type OfferRow, type OfferStep } from '@/lib/incentive/senior/offerBoard'
import { copyOfferLink, ShareDialog, StopSharingDialog } from './ShareControl'
import s from './incentive.module.css'
import h from './ownerHub.module.css'

const pageOf = (d: OwnerDocListItem) => `/my-incentive/owner/${d.doc_key}`

const whatStops = (r: OfferRow) =>
  r.stage === 'unknown' ? undefined
  : r.acceptedVersion ? `${r.name} accepted version ${r.version}, so they keep that version.`
  : r.version > 0 ? `${r.name} has not accepted version ${r.version} yet, so it will be withdrawn.`
  : `${r.name} will no longer be able to open this page.`

export function OwnerOfferBoard({ rows, pages, people }: { rows: OfferRow[]; pages: OwnerDocListItem[]; people: SharePerson[] | undefined }) {
  const router = useRouter()
  const { toast, show, dismiss } = useToast()
  const [box, setBox] = useState<{ kind: 'share' | 'stop'; row: OfferRow } | null>(null)
  const close = () => setBox(null)
  const copy = async () => { if (await copyOfferLink()) show('Link copied'); else show('The link could not be copied', 'error') }
  return (
    <section className={`${s.panel} ${h.board}`} aria-label="Private pages">
      {rows.length > 0 && <div className={`${h.grid} ${h.cols}`} aria-hidden="true"><span>Person</span><span>Shared</span><span>Locked as final</span><span>Accepted</span></div>}
      {offerGroups(rows).map(g => (
        <div key={g.stage} className={h.group}>
          <h2 className={h.groupHead}>{g.title}<span className={g.stage === 'waiting' ? h.countWait : g.stage === 'accepted' ? h.countDone : undefined}>{g.rows.length}</span></h2>
          <ul>
            {g.rows.map(r => (
              <li key={r.doc.doc_key} className={`${h.grid} ${h.row} ${r.stage === 'unshared' ? h.fresh : ''}`}>
                <div className={h.who}>
                  <span className={h.avatar} aria-hidden="true">{r.initials}</span>
                  <div><AppLink href={pageOf(r.doc)} className={h.name}>{r.name}</AppLink>{r.about && <div className={h.about}>{r.about}</div>}</div>
                </div>
                <Step label="Shared" step={r.shared} />
                <Step label="Locked" step={r.locked} quiet={r.stage === 'unshared'} />
                <Step label="Accepted" step={r.accepted} quiet={r.stage === 'unshared'} />
                <div className={h.act}>
                  {r.stage === 'unshared' && <button type="button" className={`${s.btn} ${h.soft}`} disabled={!people} aria-label={`Share with ${r.name}`} onClick={() => setBox({ kind: 'share', row: r })}>Share</button>}
                  {r.stage === 'lock' && <AppLink href={pageOf(r.doc)} className={`${s.btn} ${h.soft}`}>Review and lock</AppLink>}
                  {r.stage === 'waiting' && <button type="button" className={s.btn} onClick={copy}><Link2 size={16} aria-hidden />Copy link</button>}
                  {(r.stage === 'accepted' || r.stage === 'unknown') && <AppLink href={pageOf(r.doc)} className={s.btn}>Open</AppLink>}
                  {r.stage !== 'unshared' && <RowMenu row={r} onCopy={r.stage === 'waiting' ? undefined : copy} onStop={() => setBox({ kind: 'stop', row: r })} />}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {pages.length > 0 && (
        <div className={h.group}>
          <h2 className={h.groupHead}>Other pages<span>{pages.length}</span></h2>
          <ul>
            {pages.map(d => (
              <li key={d.doc_key} className={`${h.grid} ${h.row}`}>
                <div className={h.who}><span className={h.avatar}><FileText size={18} aria-hidden /></span><div><AppLink href={pageOf(d)} className={h.name}>{d.title}</AppLink><div className={h.about}>Workings, page by page</div></div></div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {box?.kind === 'share' && people && <ShareDialog doc={box.row.doc} people={people} onClose={close} onOpen={() => router.push(pageOf(box.row.doc))} />}
      {box?.kind === 'stop' && <StopSharingDialog doc={box.row.doc} what={whatStops(box.row)} onClose={close} />}
      <Toast toast={toast} onDismiss={dismiss} />
    </section>
  )
}

/** quiet: only the empty ring is drawn (the words stay for a screen reader), so an unshared row is not three "Not yet". */
function Step({ label, step, quiet }: { label: string; step: OfferStep; quiet?: boolean }) {
  return (
    <div className={`${h.step} ${h[step.tone]}`}>
      <span className={h.label}>{label}</span>
      <span className={h.dot} aria-hidden="true">{step.tone === 'done' ? <Check size={14} strokeWidth={2.6} /> : step.tone === 'wait' ? <Clock size={14} strokeWidth={2.2} /> : null}</span>
      <span className={quiet ? 'sr-only' : h.value}>{step.text}{step.sub && <small>{step.sub}</small>}</span>
    </div>
  )
}

function RowMenu({ row, onCopy, onStop }: { row: OfferRow; onCopy?: () => void; onStop: () => void }) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (e: Event) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('focusin', outside) }
  }, [open])
  // The focus goes back to the button first, so a box opened from here returns it there.
  const pick = (then: () => void) => { button.current?.focus(); setOpen(false); then() }
  return (
    <div ref={wrap} className={open ? h.menuOpen : undefined} onKeyDown={e => { if (e.key === 'Escape' && open) { e.stopPropagation(); pick(() => {}) } }}>
      <button ref={button} type="button" className={h.more} aria-label={`More for ${row.name}`} aria-expanded={open} onClick={() => setOpen(o => !o)}><MoreHorizontal size={18} aria-hidden /></button>
      {open && (
        <div className={h.menu}>
          <AppLink href={pageOf(row.doc)}><ArrowRight size={16} aria-hidden />Open page</AppLink>
          {onCopy && <button type="button" onClick={() => pick(onCopy)}><Link2 size={16} aria-hidden />Copy link</button>}
          <button type="button" className={h.menuDanger} onClick={() => pick(onStop)}><Ban size={16} aria-hidden />Stop sharing</button>
        </div>
      )}
    </div>
  )
}
