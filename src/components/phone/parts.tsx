'use client'

import { useState, type MouseEvent, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { AppLink } from '@/components/ui/AppLink'
import type { PhoneGroup, PhoneRow, PhoneTone } from '@/lib/phone/types'
import styles from './phone.module.css'

export const toneClass: Record<PhoneTone, string> = { good: styles.good, warn: styles.warn, bad: styles.bad, plain: styles.plain }

/** Moves between phone screens inside the page already open; anything else is an ordinary link. */
export function PhoneLink({ href, className, children, current }: { href: string; className?: string; children: ReactNode; current?: boolean }) {
  if (!/^\/phone(\/|$)/.test(href)) return <AppLink href={href} className={className}>{children}</AppLink>
  const go = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    goTo(href)
  }
  return <a href={href} className={className} aria-current={current ? 'page' : undefined} onClick={go}>{children}</a>
}

export function goTo(href: string) {
  window.history.pushState(null, '', href)
  window.scrollTo(0, 0)
}

export function Rows({ rows, empty }: { rows: PhoneRow[]; empty?: string }) {
  if (rows.length === 0) return empty ? <p className={`${styles.card} ${styles.empty}`}>{empty}</p> : null
  return (
    <ul className={`${styles.card} ${styles.rows}`}>
      {rows.map(r => {
        const inside = (
          <>
            <span className={styles.rowText}><b>{r.title}</b>{r.sub && <small>{r.sub}</small>}</span>
            {r.amount && <b className={styles.amount}>{r.amount}</b>}
            {r.tag && <span className={`${styles.tag} ${toneClass[r.tone ?? 'plain']}`}>{r.tag}</span>}
            {r.href && <ChevronRight size={18} className={styles.go} aria-hidden="true" />}
          </>
        )
        return <li key={r.id}>{r.href ? <PhoneLink href={r.href} className={styles.row}>{inside}</PhoneLink> : <div className={styles.row}>{inside}</div>}</li>
      })}
    </ul>
  )
}

/** The figures across the top. Without `onPick` each one is a link to `href`. */
export function Figures({ groups, picked, onPick, href }: { groups: PhoneGroup[]; picked?: string; onPick?: (key: string) => void; href?: string }) {
  return (
    <div className={`${styles.card} ${styles.figures}`}>
      {groups.map(g => {
        const inside = <><span className={`${styles.number} ${toneClass[g.tone]}`}>{g.count}</span><small>{g.label}</small></>
        return onPick
          ? <button key={g.key} type="button" className={styles.figure} aria-pressed={g.key === picked} onClick={() => onPick(g.key)}>{inside}</button>
          : <PhoneLink key={g.key} href={href ?? '/phone'} className={styles.figure}>{inside}</PhoneLink>
      })}
    </div>
  )
}

/** Figures that choose the list under them. Opens on the first one with anything in it. */
export function GroupList({ groups }: { groups: PhoneGroup[] }) {
  const [choice, setChoice] = useState<string | null>(null)
  const shown = groups.find(g => g.key === choice) ?? groups.find(g => g.count > 0) ?? groups[0]
  if (!shown) return null
  return (
    <>
      <Figures groups={groups} picked={shown.key} onPick={setChoice} />
      <Rows rows={shown.rows} empty={shown.empty} />
      {shown.rows.length > 0 && shown.count > shown.rows.length && <p className={styles.note}>The first {shown.rows.length} of {shown.count} are shown here.</p>}
    </>
  )
}

export function Section({ title, link, children }: { title: string; link?: { href: string; label: string }; children: ReactNode }) {
  return (
    <section>
      <div className={styles.section}><h2>{title}</h2>{link && <PhoneLink href={link.href} className={styles.textLink}>{link.label}</PhoneLink>}</div>
      {children}
    </section>
  )
}

export function Top({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return <header className={styles.top}><h1>{title}{sub && <small>{sub}</small>}</h1>{children}</header>
}

/** Loading, a failure with a way out, or the screen. A failed refresh keeps what is already shown and says so. */
export function Screen<T>({ query, children }: { query: { data: T | undefined; error: Error | null; refetch: () => unknown; isFetching: boolean }; children: (data: T) => ReactNode }) {
  const { data, error, refetch, isFetching } = query
  if (!data && !error) {
    return <div role="status" aria-label="Loading" className={styles.loading}><i /><i /><i /></div>
  }
  return (
    <>
      {error && (
        <div role="alert" className={`${styles.card} ${styles.problem}`}>
          <p>{data ? `This may be out of date. ${error.message}` : error.message}</p>
          <button type="button" className={styles.button} disabled={isFetching} onClick={() => void refetch()}>{isFetching ? 'Trying…' : 'Try again'}</button>
        </div>
      )}
      {data && children(data)}
    </>
  )
}
