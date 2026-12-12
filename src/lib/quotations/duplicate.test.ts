// Duplicate a quotation (10 Dec 2026): the same lead copies everything; a different lead keeps the client's part from that lead.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { CLIENT_FIELDS, copyHeader, duplicateQuotation } from './duplicate'
import { fetchQuotation, type Header } from './api'

const row = (over: Record<string, unknown>) => ({
  id: 'x', quote_no: 'QT-X', status: 'draft', created_at: '', updated_at: '2026-12-10T10:00:00Z', owner_id: 'u1', lead_id: 'lead-a',
  client_name: 'Hotel A', contact_phone: '+911', delivery_city: 'Jodhpur', internal_notes: 'From lead 1', discount_pct: 5,
  transport_note: 'Ex-factory', valid_days: 15, notes: 'Terms A', gst_mode: 'igst', ...over,
})
const SRC = {
  quotation: row({ id: 'src', quote_no: 'QT-S-00001' }), owner_name: 'Asha', may_edit: true, events: [],
  areas: [{ id: 'area-1', name: 'Deluxe', style: null, multiplier: 10, unit_label: 'rooms' }],
  lines: [{ id: 'line-1', area_id: 'area-1', name: 'Bed', size_text: '6x6', material: null, finish: null, qty_per_unit: 1, qty_fixed: null,
    unit_price: 25000, tax_rate: 18, image_path: 'u1/bed.jpg', is_optional: false, client_note: null }],
}
const NEW = (lead: string) => ({
  quotation: row({ id: 'new', quote_no: 'QT-S-00002', lead_id: lead, client_name: lead === 'lead-a' ? 'Hotel A' : 'Resort B',
    contact_phone: '+922', delivery_city: 'Udaipur', internal_notes: 'From lead 2', discount_pct: 0, transport_note: '', valid_days: 7, notes: '' }),
  owner_name: 'Asha', may_edit: true, events: [], areas: [], lines: [],
})

function fake(lead: string, failSave = false, taken = false) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const client = {
    rpc: async (fn: string, args: Record<string, unknown> = {}) => {
      calls.push({ fn, args })
      if (fn === 'quotation_start') return taken ? { data: null, error: { message: 'duplicate key value violates unique constraint "quotations_lead_name_key"' } } : { data: 'new', error: null }
      if (fn === 'quotation_get') return { data: args.p_id === 'src' ? SRC : NEW(lead), error: null }
      if (fn === 'quotation_save') return failSave ? { data: null, error: { message: 'boom' } } : { data: { updated_at: 'x', value_before_gst: 1 }, error: null }
      return { data: null, error: { message: `unexpected ${fn}` } }
    },
  }
  return { calls, client: client as never }
}
const saved = (calls: { fn: string; args: Record<string, unknown> }[]) =>
  calls.find(c => c.fn === 'quotation_save')!.args.p_doc as { expected_updated_at: string; header: Header; areas: { key: string }[]; lines: { area_key: string; image_path: string; unit_price: number }[] }

describe('Duplicate a quotation', () => {
  test('same lead: the whole header is copied, products and rooms too', async () => {
    const f = fake('lead-a')
    const source = await fetchQuotation(f.client, 'src')
    assert.equal(source.lead_id, 'lead-a')
    assert.equal(await duplicateQuotation(f.client, source, 'lead-a', null, 'Budget option'), 'new')
    const start = f.calls.find(c => c.fn === 'quotation_start')!.args
    assert.equal(start.p_lead, 'lead-a')
    assert.deepEqual(start.p_data, { quote_name: 'Budget option', source: 'Copy of QT-S-00001' })
    const doc = saved(f.calls)
    assert.equal(f.calls.find(c => c.fn === 'quotation_save')!.args.p_id, 'new')
    assert.equal(doc.expected_updated_at, '2026-12-10T10:00:00Z')
    assert.deepEqual(doc.header, source.header)
    assert.equal(doc.lines[0].area_key, doc.areas[0].key)
    assert.equal(doc.lines[0].image_path, 'u1/bed.jpg')
    assert.equal(doc.lines[0].unit_price, 25000)
  })

  test('a different lead: the client comes from that lead, the terms from the source', async () => {
    const f = fake('lead-b')
    const source = await fetchQuotation(f.client, 'src')
    await duplicateQuotation(f.client, source, 'lead-b', 'u9', 'Budget option')
    assert.deepEqual(f.calls.find(c => c.fn === 'quotation_start')!.args.p_data, { quote_name: 'Budget option', owner_id: 'u9', source: 'Copy of QT-S-00001' })
    const h = saved(f.calls).header
    assert.equal(h.client_name, 'Resort B')
    assert.equal(h.contact_phone, '+922')
    assert.equal(h.delivery_city, 'Udaipur')
    assert.equal(h.internal_notes, 'From lead 2')
    assert.equal(h.discount_pct, 5)
    assert.equal(h.transport_note, 'Ex-factory')
    assert.equal(h.valid_days, 15)
    assert.equal(h.notes, 'Terms A')
  })

  test('a failed save names the empty draft left behind', async () => {
    const f = fake('lead-a', true)
    const source = await fetchQuotation(f.client, 'src')
    await assert.rejects(duplicateQuotation(f.client, source, 'lead-a', null, 'Budget option'), /QT-S-00002 was started but its products could not be copied/)
  })

  test('the copy gets the name typed for it, sent with the start: never the source\'s, and the save never carries one', async () => {
    const f = fake('lead-a')
    const source = { ...(await fetchQuotation(f.client, 'src')), quote_name: 'Teak option' }
    await duplicateQuotation(f.client, source, 'lead-a', null, 'Budget option')
    assert.equal((f.calls.find(c => c.fn === 'quotation_start')!.args.p_data as { quote_name: string }).quote_name, 'Budget option')
    assert.equal('quote_name' in saved(f.calls).header, false)
    assert.equal(f.calls.some(c => c.fn === 'quotation_rename'), false)
  })

  test('a name already on the lead makes no copy at all, and says why', async () => {
    const f = fake('lead-a', false, true)
    const source = await fetchQuotation(f.client, 'src')
    await assert.rejects(duplicateQuotation(f.client, source, 'lead-a', null, 'Budget option'), /already has a quotation with that name/)
    assert.equal(f.calls.some(c => c.fn === 'quotation_save'), false)
  })

  test('every client field is a real header field and copyHeader takes each from the new lead', () => {
    const src = Object.fromEntries(CLIENT_FIELDS.map(k => [k, 'old'])) as unknown as Header
    const fresh = Object.fromEntries(CLIENT_FIELDS.map(k => [k, 'new'])) as unknown as Header
    const h = copyHeader(src, fresh, false)
    for (const k of CLIENT_FIELDS) assert.equal(h[k], 'new', k)
  })
})
