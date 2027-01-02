'use client'

import { Fragment, useLayoutEffect, useRef } from 'react'
import { Clock, FileText, Image as ImageIcon, MessageCircle, Mic, Paperclip, Pencil, Video } from 'lucide-react'
import type { ChatLine } from '@/lib/salesLeads/api'
import { dayHeading, istDayOf, timeLabel } from '@/lib/salesLeads/format'
import s from './leadChat.module.css'

// The company number's WhatsApp chat with this lead, to read only: what the client wrote, and what was answered from the company
// phone. Chats on a salesperson's own phone never reach BOE One, so an update clears the "waiting" mark as well as a reply.

/** "20 min", "3 h", "2 days": how long a client has waited. */
export function waitedFor(since: string, now: number): string {
  const min = Math.max(1, Math.floor((now - Date.parse(since)) / 60_000))
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h} h`
  const d = Math.floor(h / 24)
  return `${d} ${d === 1 ? 'day' : 'days'}`
}

/** On My day, beside the name: the client wrote on WhatsApp and nobody has answered. */
export function ChatWaiting({ since, now }: { since: string | null | undefined; now: number }) {
  if (!since) return null
  return <span className={s.waiting}><MessageCircle aria-hidden="true" />No reply for {waitedFor(since, now)}</span>
}

const KINDS = { photo: { label: 'Photo', Icon: ImageIcon }, file: { label: 'File', Icon: FileText }, voice: { label: 'Voice message', Icon: Mic },
  video: { label: 'Video', Icon: Video }, other: { label: 'Something else, see the phone', Icon: Paperclip },
} as const

export function LeadChat({ lines, waitingSince, now, today, head, onUpdate }: {
  lines: readonly ChatLine[]; waitingSince: string | null | undefined; now: number; today: string
  /** The Activity / WhatsApp chat switch. */
  head: React.ReactNode
  /** Opens the update box; missing for somebody who may only read the lead. */
  onUpdate?: () => void
}) {
  const feed = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { if (feed.current) feed.current.scrollTop = feed.current.scrollHeight }, [lines.length])
  return (
    <div className={s.side} aria-label="WhatsApp chat">
      {head}
      <div ref={feed} className={s.feed} tabIndex={0} role="log" aria-label="Messages">
        {lines.map((m, i) => {
          const day = istDayOf(m.at)
          const prev = lines[i - 1]
          const newDay = !prev || istDayOf(prev.at) !== day
          const kind = m.kind === 'text' ? null : KINDS[m.kind]
          return (
            <Fragment key={m.id}>
              {newDay && <div className={s.day}>{dayHeading(day, today)}</div>}
              <div className={s.msg} data-us={m.from === 'us' ? '' : undefined} data-first={newDay || prev.from !== m.from ? '' : undefined}>
                {(newDay || prev.from !== m.from) && <span className={s.who}>{m.from === 'us' ? 'Company phone' : 'Client'}</span>}
                {kind && <span className={s.kind}><kind.Icon aria-hidden="true" />{kind.label}{m.file && <small>{m.file}</small>}</span>}
                {m.text && <p>{m.text}</p>}
                <time dateTime={m.at}>{timeLabel(m.at)}</time>
              </div>
            </Fragment>
          )
        })}
      </div>
      {waitingSince && (
        <div className={s.band} role="status">
          <Clock aria-hidden="true" />
          <span><b>The client has waited {waitedFor(waitingSince, now)} for a reply</b>Answered from your own phone or by a call? Post an update.</span>
          {onUpdate && <button type="button" onClick={onUpdate}><Pencil aria-hidden="true" />Post an update</button>}
        </div>
      )}
      <p className={s.foot}>To read only. Replies typed on the company phone show here. Photos, files and voice messages open on that phone.</p>
    </div>
  )
}

/** Over the right card when the lead has a chat: what happened, or the chat. On a phone the tabs at the top do this. */
export function SideTabs({ chat, activity, waiting, onPick }: { chat: boolean; activity: number | null; waiting: boolean; onPick: (chat: boolean) => void }) {
  return (
    <div className={s.tabs} role="group" aria-label="Show on this side">
      <button type="button" aria-pressed={!chat} onClick={() => onPick(false)}>Activity{activity !== null && <span className={s.count}>{activity}</span>}</button>
      <button type="button" aria-pressed={chat} onClick={() => onPick(true)}>WhatsApp chat{waiting && <span className={s.dot} role="img" aria-label="waiting for a reply" />}</button>
    </div>
  )
}
