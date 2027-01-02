// What Meta's WhatsApp webhook may send to /api/sales/capture/whatsapp, and what is taken from it. The route checks Meta's
// signature first, then reads the messages out of the body here; the database (capture_sales_chats) does the rest.
//
// RECEIVE ONLY. Nothing in this file or its route sends a message, and nothing reads the client's chat except the one text
// Meta delivers with each message.

import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

export type ChatRow = {
  key: string
  phone: string
  name: string | null
  message: string | null
  ad_id: string | null
  ad_headline: string | null
  ad_url: string | null
  ctwa_clid: string | null
  /** What kind of message it was (text, image, document...). Read by the judge; not stored. */
  kind: string
  /** The name of a document the client sent ("Resume_Rahul.pdf"). Read by the judge; never stored. */
  file: string | null
}

/** What capture_sales_chats takes: a ChatRow without the two fields only the judge reads. */
export type CaptureRow = Omit<ChatRow, 'kind' | 'file'> & {
  /** The other message ids merged into this row (see mergeByPhone). */
  keys?: string[]
  verdict?: { kind: 'lead' | 'other' | 'unclear'; category: string | null; reason: string | null; via: string }
}

/** capture_sales_chats takes this many rows at a time. */
export const MAX_ROWS = 100

/** A client whose number WhatsApp hides (a username): there is only WhatsApp's own id for them, so no lead can be made. */
export type HiddenRow = { key: string; user: string; name: string | null; message: string | null }

/** Message kinds that say nothing a salesperson needs: a reaction, or changing an earlier message, is not a client writing in. */
const SKIPPED_KINDS = new Set(['reaction', 'system', 'edit', 'revoke'])
/**
 * "unsupported" is how Meta delivers a message it cannot pass on. A client's FIRST message to a number that stays in the
 * WhatsApp Business app can arrive this way (error 131060), so it is kept, with these words in place of the client's.
 * These kinds inside it are still not a client writing in.
 */
const SKIPPED_UNSUPPORTED = new Set(['reaction', 'edit', 'poll_update', 'pin', 'keep_in_chat'])
export const UNREADABLE_WORDS = '[WhatsApp could not pass this message on. Read it on the company phone.]'

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null
  const s = String(v).trim()
  return s ? s.slice(0, max) : null
}

/** Same length and same bytes, in constant time. */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

/**
 * Meta signs every delivery: `X-Hub-Signature-256: sha256=<hex>`, an HMAC-SHA256 of the raw body with the app secret.
 * The body is checked as the bytes that arrived, never as parsed and written out again.
 */
export function signatureMatches(rawBody: Buffer, header: string | null, appSecret: string): boolean {
  const m = /^sha256=([0-9a-f]{64})$/i.exec(header ?? '')
  if (!m) return false
  const want = createHmac('sha256', appSecret).update(rawBody).digest()
  return timingSafeEqual(want, Buffer.from(m[1], 'hex'))
}

/** What a delivery is kept under (sales_whatsapp_deliveries): Meta sends the same bytes again when it retries. */
export const deliveryHash = (rawBody: Buffer): string => createHash('sha256').update(rawBody).digest('hex')

/** The words of a message: its text, or the caption of a picture or document, or the label of a button. */
function wordsOf(message: Record<string, unknown>, kind: string): string | null {
  if (kind === 'unsupported') return UNREADABLE_WORDS
  if (kind === 'text') return text(obj(message.text).body, 4000)
  if (kind === 'button') return text(obj(message.button).text, 4000)
  if (kind === 'interactive') {
    const i = obj(message.interactive)
    return text(obj(i.button_reply).title ?? obj(i.list_reply).title, 4000)
  }
  const caption = text(obj(message[kind]).caption, 4000)
  return caption ?? (kind ? `[${kind}]` : null)
}

/**
 * Everything in a delivery. `rows`: one per message from a client with a number. `hidden`: messages from a client whose
 * number WhatsApp hides (the allotters are told; no lead can be made). `unread`: messages nothing could be made of (no
 * id, no usable sender), so the route can mark the delivery as a problem instead of forgetting it. Delivery receipts
 * (they arrive as `statuses`, not `messages`) and reactions are none of the three.
 */
export function readDelivery(body: unknown): { rows: ChatRow[]; hidden: HiddenRow[]; unread: number } {
  const out: ChatRow[] = []
  const hidden: HiddenRow[] = []
  let unread = 0
  for (const entry of list(obj(body).entry)) {
    for (const change of list(obj(entry).changes)) {
      const c = obj(change)
      if (c.field !== 'messages') continue
      const value = obj(c.value)
      const names = new Map<string, string>()
      for (const contact of list(value.contacts)) {
        const k = obj(contact)
        const name = text(obj(k.profile).name, 120) ?? text(obj(k.profile).username, 120)
        // A client is named by their number, or by WhatsApp's own id when the number is hidden.
        for (const id of [text(k.wa_id, 40), text(k.user_id, 200)]) if (id && name) names.set(id, name)
      }
      for (const raw of list(value.messages)) {
        const m = obj(raw)
        const id = text(m.id, 200)
        const type = text(m.type, 40) ?? ''
        const unreadable = type === 'unsupported' || type === 'unknown'
        if (SKIPPED_KINDS.has(type) || (unreadable && SKIPPED_UNSUPPORTED.has(text(obj(m.unsupported).type, 40) ?? ''))) continue
        const kind = unreadable ? 'unsupported' : type
        // Meta says such a message arrives normally a few seconds later: under its own key, that one is not "seen before".
        const key = id && unreadable ? `${id}:unreadable` : id
        const from = text(m.from, 40)
        const user = text(m.from_user_id, 200)
        if (!key || !from || !/^[0-9]{8,15}$/.test(from)) {
          if (key && !from && user) hidden.push({ key, user, name: names.get(user) ?? null, message: wordsOf(m, kind) })
          else unread += 1
          continue
        }
        // Only the first message of a chat opened from an ad carries the ad.
        const ref = obj(m.referral)
        out.push({
          key,
          phone: `+${from}`,
          name: names.get(from) ?? null,
          message: wordsOf(m, kind),
          ad_id: text(ref.source_id, 100),
          ad_headline: text(ref.headline, 200),
          ad_url: text(ref.source_url, 500),
          ctwa_clid: text(ref.ctwa_clid, 500),
          kind,
          file: kind === 'document' ? text(obj(m.document).filename, 200) : null,
        })
      }
    }
  }
  return { rows: out, hidden, unread }
}

/** What save_sales_lead_chat takes: one message of either side, or a change to one that was sent before. */
export type ChatLineRow = {
  do: 'message' | 'edit' | 'delete'; key: string; phone?: string; from?: 'client' | 'us'
  kind?: 'text' | 'photo' | 'video' | 'voice' | 'file' | 'other'; text?: string | null; file?: string | null; at?: string | null
}

const LINE_KIND: Record<string, ChatLineRow['kind']> = {
  text: 'text', button: 'text', interactive: 'text', unsupported: 'text', image: 'photo', sticker: 'photo', video: 'video', audio: 'voice', document: 'file',
}

/** The field that carries what was typed on the company phone. */
const ECHOES = 'smb_message_echoes'

/**
 * Every message in a delivery as the lead's chat shows it: from the client (`messages`) and from the company phone
 * (`smb_message_echoes`). The database keeps only those of a number that is a lead.
 */
export function readChatLines(body: unknown): ChatLineRow[] {
  const out: ChatLineRow[] = []
  for (const entry of list(obj(body).entry)) {
    for (const change of list(obj(entry).changes)) {
      const c = obj(change)
      const us = c.field === ECHOES
      if (!us && c.field !== 'messages') continue
      for (const raw of list(us ? obj(c.value).message_echoes : obj(c.value).messages)) {
        const m = obj(raw)
        const type = text(m.type, 40) ?? ''
        if (type === 'edit' || type === 'revoke') {
          const change = obj(m[type])
          const key = text(change.original_message_id, 200)
          if (!key) continue
          const now = obj(change.message)
          const kind = text(now.type, 40) ?? ''
          out.push(type === 'revoke' ? { do: 'delete', key } : { do: 'edit', key, text: lineText(now, kind) })
          continue
        }
        const unreadable = type === 'unsupported' || type === 'unknown'
        if (!type || SKIPPED_KINDS.has(type) || (unreadable && SKIPPED_UNSUPPORTED.has(text(obj(m.unsupported).type, 40) ?? ''))) continue
        const kind = unreadable ? 'unsupported' : type
        const id = text(m.id, 200)
        const phone = text(us ? m.to : m.from, 40)?.replace(/^\+/, '')
        // A client whose number is hidden cannot be matched to a lead.
        if (!id || !phone || !/^[0-9]{8,15}$/.test(phone)) continue
        out.push({
          do: 'message', key: unreadable ? `${id}:unreadable` : id, phone: `+${phone}`, from: us ? 'us' : 'client', kind: LINE_KIND[kind] ?? 'other',
          text: lineText(m, kind), file: kind === 'document' ? text(obj(m.document).filename, 200) : null, at: text(m.timestamp, 20),
        })
      }
    }
  }
  return out
}

/** The words alone: a picture without a caption has none (the chat names its kind beside it). */
const lineText = (m: Record<string, unknown>, kind: string): string | null => {
  const words = wordsOf(m, kind)
  return words === `[${kind}]` ? null : words
}

/** Only what was typed on the company phone: nothing in it can be a lead, so the delivery itself is not kept. */
export function onlyOurReplies(body: unknown): boolean {
  const fields = list(obj(body).entry).flatMap(e => list(obj(e).changes).map(c => obj(c).field))
  return fields.length > 0 && fields.every(f => f === ECHOES)
}

/** The chats in a delivery that can become leads (see readDelivery). */
export const chatRows = (body: unknown): ChatRow[] => readDelivery(body).rows

/**
 * One delivery can hold several messages from the same client ("Hi", then "need 20 chairs"). They are judged, and saved,
 * as one chat: the first message's id and ad, every message's words in order, the other ids in `keys` (the database
 * remembers them all, so a resend of any of them counts once). Clients keep the order they first appear in.
 */
export function mergeByPhone(rows: ChatRow[]): { phone: string; rows: ChatRow[]; row: CaptureRow }[] {
  const groups = new Map<string, ChatRow[]>()
  for (const r of rows) groups.set(r.phone, [...(groups.get(r.phone) ?? []), r])
  return [...groups].map(([phone, rs]) => {
    const first = rs[0]
    const ad = rs.find(r => r.ad_id) ?? first
    const words = rs.map(r => r.message).filter((w): w is string => !!w).join('\n')
    return {
      phone,
      rows: rs,
      row: {
        key: first.key,
        phone,
        name: rs.find(r => r.name)?.name ?? null,
        message: words ? words.slice(0, 4000) : null,
        ad_id: ad.ad_id,
        ad_headline: ad.ad_headline,
        ad_url: ad.ad_url,
        ctwa_clid: ad.ctwa_clid,
        ...(rs.length > 1 ? { keys: rs.slice(1).map(r => r.key) } : {}),
      },
    }
  })
}
