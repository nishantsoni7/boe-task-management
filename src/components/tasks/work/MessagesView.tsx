'use client'

// Messages between two people, beside the tasks. The admin's reading of everybody's chats is the same two columns without
// the box to write in.

import { useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import { ListTodo, MessageSquare, Paperclip, Search, Send, X } from 'lucide-react'
import { TaskImageViewer } from '@/components/tasks/TaskImageViewer'
import { useChat, useChats, useMessageFile, useMessagePeople } from '@/hooks/queries/useMessages'
import { useDragAndPaste } from '@/hooks/useDragAndPaste'
import { ACCEPTED_ATTACHMENT_TYPES, filterAcceptedFiles, getExt, getFileTypeLabel, IMAGE_EXTS } from '@/lib/attachment-utils'
import { blankTask, createWorkTask } from '@/lib/tasks/work/newTask'
import {
  MESSAGE_MAX, afterFirstPart, blankMessage, byDay, markMessagesRead, partsOf, previewOf, sendMessage, taskFromText, withText,
  type DirectMessage, type MessageDraft,
} from '@/lib/tasks/work/messages'
import { dayLabel, momentLabel } from '@/lib/tasks/work/workList'
import { initials } from '@/lib/ui'
import { Chip, DateField, SelectField } from './fields'
import s from './work.module.css'

/** Half-written messages, by the two people. Outside the component, like the half-written replies. */
const drafts = new Map<string, MessageDraft>()
const PAGE = 100

type Props = {
  me: string; today: string; team: string; names: Record<string, string>; supabase: SupabaseClient
  /** Whose chats are shown: mine, or the person the admin picked ('' = nobody picked yet). null = not reading for somebody else. */
  reading: string | null
  mayReadAll: boolean
  other: string | null
  /**
   * Set on the Operations screen: everybody in the company. There, as in the app Operations used before, everybody is listed,
   * a message starts as a task, and somebody without Messages can still be given one.
   */
  everyone?: readonly string[]
  go: (next: { reading?: string | null; other?: string | null }) => void
  onOpenTask: (id: string) => void
  onSay: (text: string, bad?: boolean) => void
}

export function MessagesView({ me, today, team, names, supabase, reading, mayReadAll, other, everyone, go, onOpenTask, onSay }: Props) {
  const own = reading === null
  const person = own ? me : reading || null
  const chats = useChats(person)
  const people = useMessagePeople(me)
  const [find, setFind] = useState('')

  const list = chats.data ?? []
  const nameOf = (id: string) => list.find(c => c.other_id === id)?.other_name ?? names[id] ?? 'Team member'
  const rest = own ? (everyone ?? people.data ?? []).filter(id => id !== me && !list.some(c => c.other_id === id)).sort((a, b) => nameOf(a).localeCompare(nameOf(b))) : []
  const wanted = find.trim().toLowerCase()
  const rows = [...list.map(c => ({ id: c.other_id, chat: c })), ...rest.map(id => ({ id, chat: null }))].filter(r => nameOf(r.id).toLowerCase().includes(wanted))

  return (
    <div className={`${s.body} ${s.messages}`} data-open={!!other}>
      <section className={s.list} aria-label={own ? 'Messages' : 'Team messages'}>
        <header className={s.head}>
          <h1>{own ? 'Messages' : 'Team messages'}</h1>
          {mayReadAll && <button type="button" className={s.quiet} onClick={() => go({ reading: own ? '' : null, other: null })}>{own ? 'Read team messages' : 'Back to mine'}</button>}
          {own
            ? (
              <label className={s.search}>
                <Search aria-hidden="true" />
                <input type="search" aria-label="Find a person" placeholder={everyone ? 'Jump to...' : 'Find a person'} autoComplete="off" value={find} onChange={e => setFind(e.target.value)} />
              </label>
            )
            : (
              <SelectField label="Whose messages" value={reading} onChange={id => go({ reading: id, other: null })}
                options={[['', 'Choose a person'], ...Object.keys(names).filter(id => id !== me).sort((a, b) => names[a].localeCompare(names[b])).map(id => [id, names[id]] as const)]} />
            )}
        </header>
        <div className={s.scroll}>
          {chats.isError && <p className={s.trouble} role="alert">The messages could not be loaded.<button type="button" className={s.button} onClick={() => void chats.refetch()}>Try again</button></p>}
          {person && chats.isPending && <p className={s.empty} role="status">Loading…</p>}
          {rows.map(({ id, chat }) => {
            const draft = own ? drafts.get(`${me}:${id}`)?.text.trim() : ''
            const unread = own ? chat?.unread ?? 0 : 0
            return (
              <button key={id} type="button" className={s.person} aria-current={id === other} data-new={unread > 0} onClick={() => go({ other: id })}>
                <i className={s.face} aria-hidden="true">{initials(nameOf(id))}</i>
                <span><span>{nameOf(id)}</span>{(draft || chat) && <small>{draft ? `Draft: ${draft}` : previewOf(chat!, me)}</small>}</span>
                {unread > 0 ? <em aria-label={`${unread} new`}>{unread}</em> : chat && <small>{dayOrClock(chat.created_at, today)}</small>}
              </button>
            )
          })}
          {rows.length === 0 && person && chats.data && (!own || people.data) && (
            <p className={s.empty}>{wanted ? `Nobody found for “${find.trim()}”.` : own ? 'Nobody else has Messages yet. People appear here once this screen is switched on for them.' : 'No messages.'}</p>
          )}
          {!person && <p className={s.empty}>Choose a person to read their messages.</p>}
        </div>
      </section>

      <section className={s.panel} aria-label="Chat">
        {other && person
          ? <Chat key={`${person}:${other}`} me={me} person={person} other={other} name={nameOf(other)} personName={own ? 'Me' : names[person] ?? 'Team member'} own={own}
              open={!own || !people.data || people.data.includes(other)} everyone={everyone} today={today} team={team} supabase={supabase} onClose={() => go({ other: null })} onOpenTask={onOpenTask} onSay={onSay} />
          : everyone ? <div className={s.welcome}><MessageSquare aria-hidden="true" /><h2>Your Messages</h2><p>Select a conversation from the sidebar.</p></div>
          : <p className={s.empty}>{person ? 'Choose a person to see the messages.' : ''}</p>}
      </section>
    </div>
  )
}

const dayOrClock = (iso: string, today: string) => {
  const [day, clock] = momentLabel(iso, today).split(', ')
  return day === 'Today' ? clock : day
}

function Chat({ me, person, other, name, personName, own, open, everyone, today, team, supabase, onClose, onOpenTask, onSay }: {
  me: string; person: string; other: string; name: string; personName: string; own: boolean; open: boolean; everyone?: readonly string[]; today: string; team: string
  supabase: SupabaseClient; onClose: () => void; onOpenTask: (id: string) => void; onSay: (text: string, bad?: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [limit, setLimit] = useState(PAGE)
  const chat = useChat(person, other, limit)
  const messages = chat.data?.messages ?? []

  // Seen: everything up to the newest one on this screen. Never while reading for somebody else.
  const newest = own ? messages.findLast(m => m.recipient_id === me && !m.read_at)?.created_at : undefined
  useEffect(() => {
    if (!newest) return
    void markMessagesRead(supabase, other, newest).then(ok => { if (ok) void queryClient.invalidateQueries({ queryKey: ['messages'] }) })
  }, [newest, other, supabase, queryClient])

  return (
    <>
      <div className={s.bar}>
        <button type="button" className={s.icon} aria-label="Close" title="Close" onClick={onClose}><X aria-hidden="true" /></button>
        {everyone && <i className={s.face} aria-hidden="true">{initials(name)}</i>}
        <h2 className={s.who}>{own ? name : `${personName} and ${name}`}</h2>
      </div>
      {/* Drawn from the bottom up: the newest message is in view, and stays there, without scrolling by hand. */}
      <div className={s.thread}>
        <div>
          {chat.data?.older && <button type="button" className={`${s.button} ${s.older}`} disabled={chat.isFetching} onClick={() => setLimit(limit + PAGE)}>Show older</button>}
          {chat.isPending && <p className={s.empty} role="status">Loading…</p>}
          {chat.isError && <p className={s.trouble} role="alert">This chat could not be refreshed.<button type="button" className={s.button} onClick={() => void chat.refetch()}>Try again</button></p>}
          {chat.data && messages.length === 0 && <p className={s.empty}>No messages yet.</p>}
          {byDay(messages).map(d => (
            <section key={d.day} aria-label={dayLabel(d.day, today)}>
              <p className={s.day}>{dayLabel(d.day, today)}</p>
              {d.messages.map(m => <Bubble key={m.id} m={m} mine={m.sender_id === person} from={own ? null : m.sender_id === person ? personName : name} openLabel={everyone ? 'View details in Tasks' : 'Open task'} today={today} onOpenTask={onOpenTask} />)}
            </section>
          ))}
        </div>
      </div>
      {!own ? <p className={s.ended}>You are only reading. It does not show as seen.</p>
        : open || everyone?.includes(other) ? <Composer me={me} other={other} name={name} operations={!!everyone} tasksOnly={!open} today={today} team={team} supabase={supabase} onSay={onSay} />
          : <p className={s.ended}>{name} cannot get messages here at the moment.</p>}
    </>
  )
}

function Bubble({ m, mine, from, openLabel, today, onOpenTask }: { m: DirectMessage; mine: boolean; from: string | null; openLabel: string; today: string; onOpenTask: (id: string) => void }) {
  const clock = momentLabel(m.created_at, today).split(', ')[1]
  return (
    <div className={s.bubble} data-mine={mine}>
      {from && <b>{from}</b>}
      <div>
        {m.body.trim() && <p className={s.words}>{m.body}</p>}
        {m.file_path && m.file_name && <MessageFile path={m.file_path} name={m.file_name} />}
        {m.task_id && <button type="button" className={s.button} onClick={() => onOpenTask(m.task_id!)}><ListTodo aria-hidden="true" />{openLabel}</button>}
      </div>
      <small>{clock}{mine && (m.read_at ? ', seen' : ', sent')}</small>
    </div>
  )
}

function MessageFile({ path, name }: { path: string; name: string }) {
  const { data: url, isError } = useMessageFile(path)
  const [large, setLarge] = useState(false)
  if (isError) return <p className={s.lateText}>{name} could not be opened.</p>
  if (!(IMAGE_EXTS as readonly string[]).includes(getExt(path))) {
    return <a className={s.button} href={url} target="_blank" rel="noopener noreferrer"><Paperclip aria-hidden="true" />{name}</a>
  }
  return (
    <>
      <button type="button" className={s.photo} disabled={!url} onClick={() => setLarge(true)} aria-label={`Open ${name}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url ? <img src={url} alt="" /> : <span>{name}</span>}
      </button>
      {large && url && <TaskImageViewer images={[{ key: path, path, fileName: name, typeLabel: getFileTypeLabel(name), isImage: true }]} urls={new Map([[path, url]])} startIndex={0} onClose={() => setLarge(false)} />}
    </>
  )
}

function Composer({ me, other, name, operations, tasksOnly, today, team, supabase, onSay }: {
  me: string; other: string; name: string; operations: boolean; /** They have no Messages: a task reaches them, a message would not. */ tasksOnly: boolean; today: string; team: string; supabase: SupabaseClient; onSay: (text: string, bad?: boolean) => void
}) {
  const queryClient = useQueryClient()
  const key = `${me}:${other}`
  /** Operations: no date until one is chosen, and the Task switch stays as it was left. */
  const blank = (task: boolean): MessageDraft => ({ ...blankMessage(today), ...(operations && { task, due: '' }) })
  const [draft, setShown] = useState(() => drafts.get(key) ?? blank(true))
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [similar, setSimilar] = useState<string | null>(null)
  const busy = useRef(false)
  const guard = useRef(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const empty = !draft.text.trim() && draft.files.length === 0
  const first = name.split(' ')[0]
  const asTask = tasksOnly || draft.task

  const setDraft = (next: MessageDraft) => {
    if (next.text || next.files.length > 0) drafts.set(key, next)
    else drafts.delete(key)
    setShown(next)
  }
  const addFiles = (incoming: File[]) => {
    const { accepted, rejectedNames } = filterAcceptedFiles(incoming)
    setError(rejectedNames.length ? `This kind of file cannot be sent: ${rejectedNames.join(', ')}` : null)
    if (accepted.length > 0) setDraft({ ...draft, files: [...draft.files, ...accepted.map(file => ({ id: crypto.randomUUID(), file }))] })
  }
  const { dropActive, ...drop } = useDragAndPaste(addFiles)

  const sendAsTask = async (evenIfSimilar: boolean) => {
    const { title, note } = taskFromText(draft.text)
    if (!title) { setError(`Write what ${first} should do.`); return }
    const made = await createWorkTask(supabase, me, team, other, { ...blankTask(today), title, note, due: draft.due, high: draft.high, files: draft.files.map(f => f.file) }, { guard, evenIfSimilar })
    if (made.kind === 'similar') { setSimilar(made.title); return }
    if (made.kind === 'failed') { setError(made.message); return }
    if (made.kind === 'busy') return
    setDraft(blank(true))
    const shown = tasksOnly ? null : await sendMessage(supabase, me, other, { id: draft.id, body: draft.text.trim(), taskId: made.id })
    onSay(shown ? `The task is with ${first}, but it is not shown in this chat.` : `Task sent to ${first}.`, !!shown)
    void made.trouble.then(text => { if (text) onSay(text, true) })
    void queryClient.invalidateQueries({ queryKey: ['tasks'] })
  }
  const sendAsMessage = async () => {
    let left = draft
    for (const part of partsOf(draft)) {
      const why = await sendMessage(supabase, me, other, part)
      if (why) { setError(why); return }
      left = afterFirstPart(left)
      setDraft(left.files.length > 0 ? left : blank(false))
    }
  }
  const send = async (evenIfSimilar = false) => {
    if (busy.current || empty) return
    busy.current = true
    setSending(true)
    setError(null)
    setSimilar(null)
    await (asTask ? sendAsTask(evenIfSimilar) : sendAsMessage())
      .catch(e => { console.error('[messages] send failed:', e); setError('The message was not sent. Please try again.') })
    // Not waited for: with the connection down it would hold the box shut.
    void queryClient.invalidateQueries({ queryKey: ['messages'] })
    busy.current = false
    setSending(false)
    box.current?.focus()
  }

  const choices = asTask && (
    <>
      <DateField label="Due date" value={draft.due} today={today} empty={operations ? 'Due' : undefined} disabled={sending} onChange={due => setDraft({ ...draft, due })} />
      {operations
        ? <button type="button" className={s.field} disabled={sending} aria-label={`Priority: ${draft.high ? 'High' : 'Medium'}. Press to change.`} onClick={() => setDraft({ ...draft, high: !draft.high })}>{draft.high ? 'High' : 'Medium'}</button>
        : <button type="button" className={s.field} aria-pressed={draft.high} disabled={sending} onClick={() => setDraft({ ...draft, high: !draft.high })}>High</button>}
    </>
  )

  return (
    <form className={s.reply} onSubmit={e => { e.preventDefault(); void send() }} {...drop}>
      {error && <p className={s.lateText} role="alert">{error}</p>}
      {similar && (
        <p className={s.trouble} role="alert">
          {first} already has a similar task: “{similar}”
          <button type="button" className={s.button} onClick={() => void send(true)}>Send anyway</button>
        </p>
      )}
      {draft.files.length > 0 && (
        <div className={s.waiting}>
          {draft.files.map(f => <Chip key={f.id} name={f.file.name} onRemove={() => { if (!sending) setDraft({ ...draft, files: draft.files.filter(x => x !== f) }) }} />)}
        </div>
      )}
      {!operations && choices && <div className={s.waiting}>{choices}</div>}
      <div className={s.box} data-drop={dropActive}>
        <button type="button" className={s.icon} aria-label="Attach photos or files" title="Attach photos or files" disabled={sending} onClick={() => fileInput.current?.click()}><Paperclip aria-hidden="true" /></button>
        <input ref={fileInput} type="file" multiple hidden accept={ACCEPTED_ATTACHMENT_TYPES.join(',')} onChange={e => { addFiles([...e.target.files ?? []]); e.target.value = '' }} />
        <textarea ref={box} rows={1} value={draft.text} readOnly={sending} maxLength={MESSAGE_MAX} aria-label={`Message ${name}`} placeholder={operations ? (asTask ? `Describe the task for ${first}...` : `Message ${first}...`) : asTask ? `What should ${first} do?` : `Message ${first}`}
          onChange={e => { setSimilar(null); setDraft(withText(draft, e.target.value)) }}
          onKeyDown={e => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || window.matchMedia('(pointer: coarse)').matches) return
            e.preventDefault()
            void send()
          }} />
        <button type="button" className={`${s.quiet} ${s.asTask}`} aria-pressed={asTask} disabled={sending || tasksOnly} title="Make it a task" onClick={() => { setSimilar(null); setDraft({ ...draft, task: !draft.task }) }}><ListTodo aria-hidden="true" />Task</button>
        {operations && choices}
        <button type="submit" className={`${s.main} ${s.icon}`} disabled={sending || empty} aria-label={sending ? 'Sending' : 'Send'}><Send aria-hidden="true" /></button>
      </div>
      <p className={s.note}>{tasksOnly ? `${first} does not have Messages yet. What you write goes to them as a task.` : 'The admin can read messages here.'}</p>
    </form>
  )
}
