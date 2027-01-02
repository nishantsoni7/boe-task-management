/**
 * Sales: what Meta's WhatsApp webhook may send to /api/sales/capture/whatsapp, and what is taken from it. Made-up data and a
 * made-up secret only.
 *
 * Run:
 *   npm run test:file -- src/lib/salesLeads/whatsapp.test.ts
 */

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FALLBACK, UNREADABLE } from './classify'
import { chatRows, deliveryHash, mergeByPhone, onlyOurReplies, readChatLines, readDelivery, safeEqual, signatureMatches, UNREADABLE_WORDS } from './whatsapp'

const SECRET = 'not-a-real-app-secret'
const sign = (body: Buffer, secret = SECRET) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`

/** A delivery shaped as Meta's reference shows it. */
const delivery = (messages: unknown[], contacts: unknown[] = [{ profile: { name: 'Grand Hotel' }, wa_id: '919811100050' }], field = 'messages') => ({
  object: 'x',
  entry: [{ id: '1', changes: [{ field, value: { messaging_product: 'whatsapp', metadata: {}, contacts, messages } }] }],
})

const text = (id: string, from: string, body: string, extra: Record<string, unknown> = {}) => ({ from, id, timestamp: '1', type: 'text', text: { body }, ...extra })

describe('the signature', () => {
  const body = Buffer.from(JSON.stringify(delivery([text('wamid.1', '919811100050', 'Hello')])))

  test('the right secret over the bytes that arrived is accepted', () => {
    assert.equal(signatureMatches(body, sign(body), SECRET), true)
  })

  test('another secret, another body, a missing, short or odd header are all refused', () => {
    assert.equal(signatureMatches(body, sign(body, 'other'), SECRET), false)
    assert.equal(signatureMatches(Buffer.from(body.toString() + ' '), sign(body), SECRET), false)
    assert.equal(signatureMatches(body, null, SECRET), false)
    assert.equal(signatureMatches(body, '', SECRET), false)
    assert.equal(signatureMatches(body, 'sha256=abc', SECRET), false)
    assert.equal(signatureMatches(body, sign(body).replace('sha256=', 'sha1='), SECRET), false)
    assert.equal(signatureMatches(body, `${sign(body)}00`, SECRET), false)
  })

  test('safeEqual compares text of the same length only', () => {
    assert.equal(safeEqual('abc', 'abc'), true)
    assert.equal(safeEqual('abc', 'abd'), false)
    assert.equal(safeEqual('abc', 'abcd'), false)
  })
})

describe('the chats in a delivery', () => {
  test('a text from a client: the number with its plus, the profile name, the words and the message id', () => {
    const rows = chatRows(delivery([text('wamid.A', '919811100050', '  Need 40 chairs  ')]))
    assert.deepEqual(rows, [{
      key: 'wamid.A', phone: '+919811100050', name: 'Grand Hotel', message: 'Need 40 chairs',
      ad_id: null, ad_headline: null, ad_url: null, ctwa_clid: null, kind: 'text', file: null,
    }])
  })

  test('a document keeps its file name for the judge only', () => {
    const rows = chatRows(delivery([
      { from: '919811100050', id: 'wamid.DOC', type: 'document', document: { id: 'm9', filename: 'Resume_Rahul.pdf' } },
      { from: '919811100050', id: 'wamid.IMG', type: 'image', image: { id: 'm8', filename: 'not-a-document.jpg' } },
    ]))
    assert.deepEqual(rows.map(r => [r.kind, r.file, r.message]), [['document', 'Resume_Rahul.pdf', '[document]'], ['image', null, '[image]']])
  })

  test('a chat opened from an ad carries the ad', () => {
    const rows = chatRows(delivery([text('wamid.B', '919811100050', 'Price?', {
      referral: { source_url: 'https://fb.example/ad', source_id: '120226305854810726', source_type: 'ad', headline: 'Hotel furniture', ctwa_clid: 'AbC' },
    })]))
    assert.equal(rows.length, 1)
    assert.deepEqual([rows[0].ad_id, rows[0].ad_headline, rows[0].ad_url, rows[0].ctwa_clid], ['120226305854810726', 'Hotel furniture', 'https://fb.example/ad', 'AbC'])
  })

  test('a picture takes its caption, or is named by its kind; a button takes its label', () => {
    const rows = chatRows(delivery([
      { from: '919811100050', id: 'wamid.C', type: 'image', image: { id: 'm1', caption: 'This design' } },
      { from: '919811100050', id: 'wamid.D', type: 'image', image: { id: 'm2' } },
      { from: '919811100050', id: 'wamid.E', type: 'audio', audio: { id: 'm3' } },
      { from: '919811100050', id: 'wamid.F', type: 'button', button: { text: 'Get a quote', payload: 'q' } },
      { from: '919811100050', id: 'wamid.G', type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: '1', title: 'Yes' } } },
    ]))
    assert.deepEqual(rows.map(r => r.message), ['This design', '[image]', '[audio]', 'Get a quote', 'Yes'])
  })

  test('a name is only taken from the contact with the same number', () => {
    const rows = chatRows(delivery([text('wamid.H', '919811100051', 'Hi')], [{ profile: { name: 'Someone else' }, wa_id: '919811100050' }]))
    assert.equal(rows[0].name, null)
  })

  test('receipts, reactions, other fields and rows that cannot be a lead are left out', () => {
    assert.deepEqual(chatRows({ entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id: 'wamid.S', status: 'delivered' }] } }] }] }), [])
    assert.deepEqual(chatRows(delivery([{ from: '919811100050', id: 'wamid.R', type: 'reaction', reaction: { emoji: 'x' } }])), [])
    assert.deepEqual(chatRows(delivery([text('wamid.T', '919811100050', 'Hi')], [], 'account_update')), [])
    assert.deepEqual(chatRows(delivery([{ from: '919811100050', type: 'text', text: { body: 'no id' } }])), [])
    assert.deepEqual(chatRows(delivery([text('wamid.U', '12345', 'too short')])), [])
    assert.deepEqual(chatRows(delivery([text('wamid.V', '+91 98111 00050', 'not digits only')])), [])
    assert.deepEqual(chatRows(delivery([{ id: 'wamid.W', type: 'text', text: { body: 'no sender (a hidden number)' } }])), [])
  })

  test('junk in, nothing out', () => {
    for (const junk of [null, undefined, 'x', 7, [], {}, { entry: 'x' }, { entry: [null, 3, { changes: 'x' }] }, { entry: [{ changes: [{ field: 'messages', value: { messages: 'x' } }] }] }]) {
      assert.deepEqual(chatRows(junk), [])
    }
  })

  test('words are cut to what the database takes, and one delivery can hold several clients', () => {
    const rows = chatRows(delivery([text('wamid.X', '919811100050', 'x'.repeat(5000)), text('wamid.Y', '919811100052', 'Hi')]))
    assert.equal(rows.length, 2)
    assert.equal(rows[0].message?.length, 4000)
    assert.equal(rows[1].phone, '+919811100052')
  })
})

describe('nothing in a delivery is forgotten (20271040000000)', () => {
  test('a message WhatsApp could not pass on is kept, under a key of its own, with words that say so', () => {
    const { rows, hidden, unread } = readDelivery(delivery([
      { from: '919811100050', id: 'wamid.N1', type: 'unsupported', errors: [{ code: 131060 }] },
      { from: '919811100050', id: 'wamid.N2', type: 'unknown' },
    ]))
    assert.deepEqual(rows.map(r => [r.key, r.kind, r.message, r.phone]), [
      ['wamid.N1:unreadable', 'unsupported', UNREADABLE_WORDS, '+919811100050'],
      ['wamid.N2:unreadable', 'unsupported', UNREADABLE_WORDS, '+919811100050'],
    ])
    assert.deepEqual([hidden, unread], [[], 0])
  })

  test('a reaction or an edit inside "unsupported" is still not a client writing in', () => {
    for (const kind of ['reaction', 'edit', 'poll_update', 'pin', 'keep_in_chat']) {
      assert.deepEqual(readDelivery(delivery([{ from: '919811100050', id: 'wamid.N3', type: 'unsupported', unsupported: { type: kind } }])), { rows: [], hidden: [], unread: 0 }, kind)
    }
    assert.equal(chatRows(delivery([{ from: '919811100050', id: 'wamid.N4', type: 'unsupported', unsupported: { type: 'image' } }])).length, 1)
  })

  test('a client whose number is hidden is not a row, and is not dropped: WhatsApp\'s own id and their name are kept', () => {
    const contacts = [{ profile: { name: 'Hidden Hotel', username: 'hiddenhotel' }, user_id: 'IN.13491208655302741918' }]
    const { rows, hidden, unread } = readDelivery(delivery([{ id: 'wamid.H1', from_user_id: 'IN.13491208655302741918', type: 'text', text: { body: 'Need 50 beds' } }], contacts))
    assert.deepEqual(rows, [])
    assert.deepEqual(hidden, [{ key: 'wamid.H1', user: 'IN.13491208655302741918', name: 'Hidden Hotel', message: 'Need 50 beds' }])
    assert.equal(unread, 0)
    // With the number as well, they are an ordinary client.
    assert.equal(readDelivery(delivery([{ id: 'wamid.H2', from: '919811100050', from_user_id: 'IN.1', type: 'text', text: { body: 'Hi' } }])).rows.length, 1)
  })

  test('a message nothing can be made of is counted, so the delivery is marked a problem; receipts and reactions are not', () => {
    assert.equal(readDelivery(delivery([{ from: '919811100050', type: 'text', text: { body: 'no id' } }])).unread, 1)
    assert.equal(readDelivery(delivery([{ id: 'wamid.Q1', type: 'text', text: { body: 'no sender at all' } }])).unread, 1)
    assert.equal(readDelivery(delivery([text('wamid.Q2', '12345', 'too short')])).unread, 1)
    assert.equal(readDelivery(delivery([{ from: '919811100050', id: 'wamid.Q3', type: 'reaction', reaction: { emoji: 'x' } }])).unread, 0)
    assert.equal(readDelivery({ entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id: 'wamid.S', status: 'delivered' }] } }] }] }).unread, 0)
  })

  test('the same bytes are kept under the same name', () => {
    assert.match(deliveryHash(Buffer.from('{"a":1}')), /^[0-9a-f]{64}$/)
    assert.equal(deliveryHash(Buffer.from('{"a":1}')), deliveryHash(Buffer.from('{"a":1}')))
    assert.notEqual(deliveryHash(Buffer.from('{"a":1}')), deliveryHash(Buffer.from('{"a":2}')))
  })
})

describe('one chat per client', () => {
  test('messages from the same number are merged in order: first id and ad, every word, the other ids in keys', () => {
    const rows = chatRows(delivery([
      text('wamid.1', '919811100050', 'Hi'),
      text('wamid.2', '919811100052', 'Job?'),
      text('wamid.3', '919811100050', 'Need 20 chairs', { referral: { source_id: 'AD1', headline: 'Chairs' } }),
    ], [{ profile: { name: 'Grand Hotel' }, wa_id: '919811100050' }]))
    const chats = mergeByPhone(rows)
    assert.deepEqual(chats.map(c => c.phone), ['+919811100050', '+919811100052'])
    assert.equal(chats[0].rows.length, 2)
    assert.deepEqual(chats[0].row, {
      key: 'wamid.1', phone: '+919811100050', name: 'Grand Hotel', message: 'Hi\nNeed 20 chairs',
      ad_id: 'AD1', ad_headline: 'Chairs', ad_url: null, ctwa_clid: null, keys: ['wamid.3'],
    })
    // A single message has no keys, and what the database gets never carries the judge's two fields.
    assert.equal('keys' in chats[1].row, false)
    assert.equal('kind' in chats[1].row || 'file' in chats[1].row, false)
  })

  test('the merged words are cut to what the database takes', () => {
    const chats = mergeByPhone(chatRows(delivery([text('a', '919811100050', 'x'.repeat(3000)), text('b', '919811100050', 'y'.repeat(3000))])))
    assert.equal(chats[0].row.message?.length, 4000)
  })
})

describe('the chat beside the lead (20271113000000)', () => {
  const echo = (messages: unknown[]) => ({ entry: [{ id: 'W', changes: [{ field: 'smb_message_echoes', value: { message_echoes: messages } }] }] })
  const ours = { from: '918769100000', to: '919811100050', timestamp: '1798909583' }

  test('both sides: the client by their number, the company phone by whom it wrote to', () => {
    assert.deepEqual(readChatLines(delivery([{ ...text('wamid.A', '919811100050', 'Need 40 chairs'), timestamp: '1798909000' }])), [
      { do: 'message', key: 'wamid.A', phone: '+919811100050', from: 'client', kind: 'text', text: 'Need 40 chairs', file: null, at: '1798909000' },
    ])
    assert.deepEqual(readChatLines(echo([
      { ...ours, id: 'wamid.B', type: 'text', text: { body: 'Hello' } },
      { ...ours, to: '+919811100050', id: 'wamid.C', type: 'document', document: { filename: 'Hotel.pdf' } },
      { ...ours, id: 'wamid.D', type: 'image', image: { caption: 'This one' } },
    ])).map(l => [l.key, l.from, l.phone, l.kind, l.text, l.file]), [
      ['wamid.B', 'us', '+919811100050', 'text', 'Hello', null],
      ['wamid.C', 'us', '+919811100050', 'file', null, 'Hotel.pdf'],
      ['wamid.D', 'us', '+919811100050', 'photo', 'This one', null],
    ])
  })

  test('an edit and a delete name the message they change, and never count as a client writing in', () => {
    const changes = [
      { ...ours, id: 'wamid.E', type: 'edit', edit: { original_message_id: 'wamid.B', message: { type: 'text', text: { body: 'Hello sir' } } } },
      { ...ours, id: 'wamid.F', type: 'revoke', revoke: { original_message_id: 'wamid.C' } },
    ]
    const want = [{ do: 'edit', key: 'wamid.B', text: 'Hello sir' }, { do: 'delete', key: 'wamid.C' }]
    assert.deepEqual(readChatLines(echo(changes)), want)
    assert.deepEqual(readChatLines(delivery(changes)), want)
    assert.deepEqual(readDelivery(delivery(changes)), { rows: [], hidden: [], unread: 0 })
  })

  test('hidden numbers, reactions, receipts and junk are left out', () => {
    assert.deepEqual(readChatLines(echo([{ from: '918769100000', to_user_id: 'IN.1', id: 'x', type: 'text', text: { body: 'Hi' } }, { ...ours, id: 'y', type: 'reaction', reaction: {} }, { ...ours, type: 'text', text: { body: 'no id' } }, null])), [])
    for (const junk of [null, 'x', {}, { entry: 'x' }, { entry: [{ changes: [{ field: 'history', value: { history: [] } }] }] }]) assert.deepEqual(readChatLines(junk), [])
  })

  test('a delivery of only our own replies makes no lead and is not kept as it arrived', () => {
    const body = echo([{ ...ours, id: 'wamid.B', type: 'text', text: { body: 'Hello' } }])
    assert.deepEqual(readDelivery(body), { rows: [], hidden: [], unread: 0 })
    assert.equal(onlyOurReplies(body), true)
    assert.equal(onlyOurReplies({ entry: [...body.entry, ...delivery([text('a', '919811100050', 'Hi')]).entry] }), false)
    assert.equal(onlyOurReplies({}), false)
    const route = readFileSync(join(process.cwd(), 'src/app/api/sales/capture/whatsapp/route.ts'), 'utf8')
    const post = route.slice(route.indexOf('export async function POST'))
    assert.ok(post.indexOf('signatureMatches(') < post.indexOf('onlyOurReplies(body)') && post.indexOf('onlyOurReplies(body)') < post.indexOf("rpc('sales_whatsapp_delivery_in'"))
    assert.ok(post.indexOf("rpc('capture_sales_chats'") < post.lastIndexOf('await saveChat()') && post.lastIndexOf('await saveChat()') < post.indexOf('await finish({ ...total'))
  })
})

describe('the route', () => {
  const route = readFileSync(join(process.cwd(), 'src/app/api/sales/capture/whatsapp/route.ts'), 'utf8').replace(/\r\n/g, '\n')
  const code = route.split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')

  test('the signature is checked before the body is read as JSON', () => {
    const post = code.slice(code.indexOf('export async function POST'))
    assert.ok(post.indexOf('signatureMatches(') !== -1 && post.indexOf('signatureMatches(') < post.indexOf('JSON.parse('))
  })

  test('it answers 503 with its settings missing, and the challenge only as a number', () => {
    assert.ok(code.includes('WA_VERIFY_TOKEN') && code.includes('META_APP_SECRET'))
    assert.equal((code.match(/status: 503/g) ?? []).length, 2)
    assert.ok(code.includes('/^[0-9]{1,20}$/.test(challenge)'))
  })

  test('RECEIVE ONLY: the route makes no outbound call and names no address', () => {
    assert.equal(/\bfetch\s*\(/.test(code), false)
    assert.equal(/https?:\/\//.test(code), false)
  })

  test('it logs no number, name or message, and a failed save asks Meta to try again', () => {
    for (const line of code.split('\n').filter(l => l.includes('console.'))) {
      // Meta's or the database's own error text (error.message) is fine; the client's data is not.
      assert.equal(/rows|phone|name|message|body/.test(line.replace('[sales/capture/whatsapp]', '').replace('error.message', '')), false, line)
    }
    assert.ok(code.includes('{ status: 500 }'))
  })

  test('a known lead is never judged; an ad is a lead without judging; past the per-delivery cap a chat is Check', () => {
    const post = code.slice(code.indexOf('export async function POST'))
    const known = post.indexOf('if (known?.known && !known.check) return c.row')
    const ad = post.indexOf('if (c.row.ad_id) verdict = FROM_AD')
    const cap = post.indexOf('else if (i >= MAX_JUDGED) verdict = FALLBACK')
    const judge = post.indexOf('judgeChat(')
    assert.ok(known !== -1 && ad !== -1 && cap !== -1 && judge !== -1)
    assert.ok(known < ad && ad < cap && cap < judge, 'the checks come before any judging')
    // The context is read before anything is judged, and a failure to read it asks Meta to try again.
    assert.ok(post.indexOf("rpc('sales_chat_context'") < judge)
  })
})

describe('the route keeps every delivery (20271040000000)', () => {
  const route = readFileSync(join(process.cwd(), 'src/app/api/sales/capture/whatsapp/route.ts'), 'utf8').replace(/\r\n/g, '\n')
  const post = route.slice(route.indexOf('export async function POST'))

  test('it is kept after the signature is proven and before anything is read, and a store that fails does not stop the chat', () => {
    const keep = post.indexOf("rpc('sales_whatsapp_delivery_in'")
    assert.ok(post.indexOf('signatureMatches(') < keep && keep < post.indexOf('readDelivery(body)'))
    assert.ok(post.includes("if (kept.error) console.error('[sales/capture/whatsapp] keeping the delivery failed:', kept.error.message)"))
    assert.ok(post.includes("if (kept.data === 'done') return NextResponse.json({ received: 0, already: true })"))
  })

  test('every way out with 200 says what became of it; a chat left unsaved makes it a problem', () => {
    assert.ok(post.includes('await finish({ received: 0, unread }, unread > 0)'))
    assert.ok(post.includes('await finish({ ...total, hidden: told, unread }, total.failed > 0 || unread > 0)'))
    assert.equal((post.match(/NextResponse\.json\(\{ received: 0 \}\)/g) ?? []).length, 1)
  })

  test('a message that could not be passed on is never sent to the judge, and a hidden number is told to the allotters', () => {
    const unreadable = post.indexOf("else if (c.rows.every(r => r.kind === 'unsupported')) verdict = known?.check ? FALLBACK : UNREADABLE")
    assert.ok(unreadable !== -1 && unreadable < post.indexOf('judgeChat('))
    assert.ok(post.includes("rpc('sales_whatsapp_hidden_chats'"))
  })
})

describe('the safety migration (20271040000000)', () => {
  const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20271040000000_sales_whatsapp_safety.sql'), 'utf8').replace(/\r\n/g, '\n')

  test('the kept deliveries are closed to browsers, and each door is for the service role only', () => {
    for (const table of ['sales_whatsapp_deliveries', 'sales_whatsapp_hidden']) {
      assert.ok(sql.includes(`alter table public.${table} enable row level security;`), table)
      assert.ok(sql.includes(`revoke all on table public.${table} from public, anon, authenticated;`), table)
    }
    for (const fn of ['sales_whatsapp_delivery_in(text, jsonb)', 'sales_whatsapp_delivery_out(text, jsonb, boolean)', 'sales_whatsapp_hidden_chats(jsonb)', 'sales_whatsapp_watch(text)']) {
      assert.ok(sql.includes(`revoke all on function public.${fn} from public, anon, authenticated;`), fn)
      assert.ok(sql.includes(`grant execute on function public.${fn} to service_role;`), fn)
    }
    for (const fn of ['sales_whatsapp_promote_unread()', 'sales_whatsapp_tell_admins(text, text)']) {
      assert.ok(sql.includes(`revoke all on function public.${fn} from public, anon, authenticated;`), fn)
      assert.equal(sql.includes(`grant execute on function public.${fn}`), false, fn)
    }
  })

  test('the status asks for an Admin, and the capture is not replaced', () => {
    const body = sql.slice(sql.indexOf('create function public.sales_whatsapp_status()'))
    assert.ok(body.slice(0, body.indexOf('$$;')).includes("u.role = 'admin' and u.is_active"))
    assert.equal(/function public\.capture_sales_chats/.test(sql), false)
  })

  test('the database and the code use the same words for "could not pass on" and "could not be checked"', () => {
    assert.ok(sql.includes(`x.reason = '${UNREADABLE.reason}'`))
    assert.ok(sql.includes(`l.wa_reason = '${FALLBACK.reason}'`))
    assert.deepEqual([UNREADABLE.kind, UNREADABLE.category], ['other', 'other'])
  })

  test('an alarm opens the WhatsApp connection page; every other waiting notice still opens the Lead Master', () => {
    const meta = readFileSync(join(process.cwd(), 'src/lib/notificationMeta.ts'), 'utf8')
    assert.ok(meta.includes("if (type === 'sales_lead_waiting' && n.title.startsWith('WhatsApp alarm'))"))
    for (const title of [...sql.matchAll(/sales_whatsapp_tell_admins\('([^']+)'/g)].map(m => m[1])) assert.ok(title.startsWith('WhatsApp alarm'), title)
    assert.equal([...sql.matchAll(/sales_whatsapp_tell_admins\('/g)].length, 3)
    assert.ok(readFileSync(join(process.cwd(), 'src/app/api/sales/alerts/[slot]/route.ts'), 'utf8').includes("rpc('sales_whatsapp_watch', { p_slot: slot })"))
  })
})

describe('the migration', () => {
  const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20270609000000_sales_whatsapp_capture.sql'), 'utf8').replace(/\r\n/g, '\n')

  test('the chat capture is for the service role only, and the ad table is closed to browsers', () => {
    assert.ok(sql.includes('revoke all on function public.capture_sales_chats(jsonb) from public, anon, authenticated;'))
    assert.ok(sql.includes('grant execute on function public.capture_sales_chats(jsonb) to service_role;'))
    assert.ok(sql.includes('alter table public.sales_lead_ad_clicks enable row level security;'))
    assert.ok(sql.includes('revoke all on table public.sales_lead_ad_clicks from public, anon, authenticated;'))
  })

  test('the website capture is not replaced, and the source it writes is one the Lead Master accepts', () => {
    assert.equal(/function public\.capture_sales_leads/.test(sql), false)
    const master = readFileSync(join(process.cwd(), 'supabase/migrations/20270524000000_sales_lead_master.sql'), 'utf8')
    assert.ok(master.includes(`'website', 'whatsapp', 'instagram'`))
    assert.ok(sql.includes(`values (v_phone, 'whatsapp', v_name, v_msg)`))
  })
})

describe('the judging migration (20270613000000)', () => {
  const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20270613000000_sales_whatsapp_classify.sql'), 'utf8').replace(/\r\n/g, '\n')

  test('the capture and its context stay service role only; Filtered chats is for signed-in people, never anon', () => {
    for (const fn of ['capture_sales_chats(jsonb)', 'sales_chat_context(jsonb)']) {
      assert.ok(sql.includes(`revoke all on function public.${fn} from public, anon, authenticated;`), fn)
      assert.ok(sql.includes(`grant execute on function public.${fn} to service_role;`), fn)
    }
    for (const fn of ['list_whatsapp_held_chats()', 'make_whatsapp_chat_a_lead(uuid)', 'clear_whatsapp_held_chat(uuid)']) {
      assert.ok(sql.includes(`revoke all on function public.${fn} from public, anon;`), fn)
      assert.ok(sql.includes(`grant execute on function public.${fn} to authenticated;`), fn)
    }
    assert.ok(sql.includes('alter table public.sales_whatsapp_held enable row level security;'))
    assert.ok(sql.includes('revoke all on table public.sales_whatsapp_held from public, anon, authenticated;'))
  })

  test('each Filtered chats door asks for Sales assign', () => {
    for (const fn of ['list_whatsapp_held_chats', 'make_whatsapp_chat_a_lead', 'clear_whatsapp_held_chat']) {
      const body = sql.slice(sql.indexOf(`create function public.${fn}(`))
      const end = body.indexOf('$$;')
      assert.ok(body.slice(0, end).includes("public.sales_leads_require('assign')"), fn)
    }
  })

  test('sales_lead_row keeps every field 20270602000000 had, and adds the tag', () => {
    const fields = (src: string) => {
      const body = src.slice(src.indexOf('create or replace function public.sales_lead_row('))
      return [...body.slice(0, body.indexOf('$$;', body.indexOf('$$') + 2)).matchAll(/'([a-z_]+)', /g)].map(m => m[1])
    }
    const before = fields(readFileSync(join(process.cwd(), 'supabase/migrations/20270602000000_sales_auto_allot.sql'), 'utf8'))
    const after = fields(sql)
    assert.ok(before.length > 30)
    assert.deepEqual(after, [...before, 'wa_tag', 'wa_reason'])
  })

  test('a chat from an ad is a lead whatever the verdict, and a row without a verdict behaves as before', () => {
    assert.ok(sql.includes("if v_ad is not null then v_kind := 'lead'; end if;"))
    assert.ok(sql.includes("else 'lead' end;"))
    assert.ok(sql.includes('v_tag := case when v_verdict is null then null'))
  })
})
