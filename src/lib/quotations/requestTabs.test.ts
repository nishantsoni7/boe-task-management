// Quotations › Requests: Pending and Completed (owner, 18 Nov 2026).
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isRequestDesk, requestTabs, sentToMe } from './requestTabs'
import type { Task } from '@/lib/types'

const t = (id: string, status: string, created_at: string, last_update_at: string | null = null, extra: Partial<Task> = {}) =>
  ({ id, status, created_at, last_update_at, customer_name: id, company_name: null, city_project: null, title: `Quotation - ${id}`, note: null, ...extra }) as unknown as Task

describe('requestTabs', () => {
  const rows = [
    t('new', 'working', '2026-11-18T08:00:00Z'),
    t('old', 'waiting', '2026-11-10T08:00:00Z'),
    t('sent-early', 'completed', '2026-11-01T08:00:00Z', '2026-11-05T08:00:00Z'),
    t('sent-late', 'completed', '2026-11-02T08:00:00Z', '2026-11-17T08:00:00Z'),
    t('dropped', 'cancelled', '2026-11-03T08:00:00Z'),
  ]
  test('pending is longest-waiting first; completed is newest first; a cancelled request is in neither', () => {
    const tabs = requestTabs(rows, '')
    assert.deepEqual(tabs.pending.map(x => x.id), ['old', 'new'])
    assert.deepEqual(tabs.completed.map(x => x.id), ['sent-late', 'sent-early'])
  })
  test('the search covers the lead, company, project and note, in both tabs', () => {
    const more = [...rows, t('x', 'working', '2026-11-18T09:00:00Z', null, { company_name: 'Babylon Resort' })]
    assert.deepEqual(requestTabs(more, 'babylon').pending.map(x => x.id), ['x'])
    assert.deepEqual(requestTabs(more, 'sent-late').completed.map(x => x.id), ['sent-late'])
  })
})

describe('Sent to me | Everyone (owner, 15 Dec 2026)', () => {
  test('the desk is Admin, or see-all with edit; a salesperson (create only) and a see-all reader are not', () => {
    assert.equal(isRequestDesk({ admin: true, view_all: false, edit: false }), true)
    assert.equal(isRequestDesk({ admin: false, view_all: true, edit: true }), true)
    assert.equal(isRequestDesk({ admin: false, view_all: false, edit: true }), false)
    assert.equal(isRequestDesk({ admin: false, view_all: true, edit: false }), false)
  })
  test('Sent to me keeps only the requests sent to the signed-in person, waiting or answered', () => {
    const rows = [{ id: 'a', to_id: 'u-owner' }, { id: 'b', to_id: 'u-nitish' }, { id: 'c', to_id: 'u-owner' }]
    assert.deepEqual(sentToMe(rows, 'u-owner').map(r => r.id), ['a', 'c'])
    assert.deepEqual(sentToMe(rows, null), [])
  })
  test('the page starts on Sent to me and shows the switch to the desk only', () => {
    const screen = readFileSync('src/components/quotations/RequestsScreen.tsx', 'utf8')
    assert.ok(screen.includes('const [everyone, setEveryone] = useState(false)'))
    assert.ok(screen.includes("{desk && tab !== 'earlier' && ("))
  })
})

describe('the screens', () => {
  const read = (p: string) => readFileSync(p, 'utf8')
  test('the Requests page reads quotation_requests_list, keeps the old Tasks list on its own tab, and opens an old request in Tasks', () => {
    const screen = read('src/components/quotations/RequestsScreen.tsx')
    assert.ok(screen.includes('fetchRequests(supabase)'))
    assert.ok(screen.includes("useQuotationRequests(userId, ready && caps.canViewQuotations && tab === 'earlier', caps.canSeeAllQuotations)"))
    assert.ok(read('src/lib/quotations/api.ts').includes("s.rpc('quotation_requests_list')"))
    assert.ok(screen.includes('router.push(taskDetailHref(t.id, HERE))'))
    assert.ok(read('src/components/layout/QuotationsLayout.tsx').includes("label: 'Requests'"))
    assert.ok(read('src/app/quotations/requests/page.tsx').includes('<RequestsScreen />'))
  })
  test('the old Tasks pages redirect into the Quotations module', () => {
    assert.ok(read('src/app/tasks/quotation-requests/page.tsx').includes("redirect('/quotations/requests')"))
    assert.ok(read('src/app/tasks/quotation-requests/new/page.tsx').includes("redirect('/quotations?new=1')"))
  })
})
