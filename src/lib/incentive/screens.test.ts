// The Incentives screens' wiring, pinned in the source: the gate, the launcher card, the layout, the plain-words page.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { GLOSSARY } from './glossary'
import { orderMatches, STATE_HINT, STATE_LABEL } from './format'

const root = process.cwd()
const read = (p: string) => readFileSync(join(root, p), 'utf8').replace(/\r/g, '')

describe('the route and its gate', () => {
  test('every page of the module sits under the one guarded layout', () => {
    for (const p of [
      'src/app/my-incentive/page.tsx', 'src/app/my-incentive/how-it-works/page.tsx',
      'src/app/my-incentive/orders/[orderId]/page.tsx', 'src/app/my-incentive/orders/[orderId]/details/page.tsx',
    ]) assert.ok(existsSync(join(root, p)), p)
    const layout = read('src/app/my-incentive/layout.tsx')
    assert.match(layout, /ModuleGuard moduleKey="incentives" deniedRoute="\/modules"/)
    assert.match(layout, /\/login\?redirect=/)
  })
  test('the launcher card is asked of canOpenModule, like every other module card, and goes to My Incentive', () => {
    const page = read('src/app/modules/page.tsx')
    assert.match(page, /\.\.\.\(canOpenModule\('incentives'\) \? \[\{\s+key: 'incentives',/)
    assert.match(page, /href: '\/my-incentive'/)
    assert.match(page, /description: 'Monthly sales incentive: targets, bands, per-order caps and payouts\.'/)
  })
  test('the layout is the standard shell: Home to /modules, module-only items, the shared user area, the phone menu', () => {
    const layout = read('src/components/layout/IncentivesLayout.tsx')
    assert.match(layout, /router\.push\('\/modules'\)/)
    assert.match(layout, /ViewModeSidebarSection/)
    assert.match(layout, /boe-menu-toggle/)
    assert.ok(!/router\.push\('\/(orders|finance|sales|payroll)/.test(layout), 'no link out to another module')
  })
})

describe("the approver's and the senior's pages (piece 3b)", () => {
  test('both pages exist under the guarded layout', () => {
    for (const p of ['src/app/my-incentive/approvals/page.tsx', 'src/app/my-incentive/help/page.tsx']) assert.ok(existsSync(join(root, p)), p)
  })
  test("the menu offers Approvals and Help requests only when the database says so (the queue refuses everybody else)", () => {
    const layout = read('src/components/layout/IncentivesLayout.tsx')
    assert.match(layout, /me\.data\?\.canApprove \? \[\{ href: `\$\{INCENTIVES_BASE\}\/approvals`/)
    assert.match(layout, /me\.data\?\.isSenior \? \[\{ href: `\$\{INCENTIVES_BASE\}\/help`/)
  })
  test('"Approve all clean" shows the list and asks before acting', () => {
    const screen = read('src/components/incentive/ApprovalsScreen.tsx')
    assert.match(screen, /setConfirming\(true\)/)
    assert.match(screen, /Yes, approve \$\{clean\.length\}/)
    assert.match(screen, /clean\.map\(r => <li key=\{r\.order_id\}>/)
  })
  test('a blocked note cannot be approved from the screen, and a return needs words', () => {
    const screen = read('src/components/incentive/ApprovalsScreen.tsx')
    assert.match(screen, /disabled=\{busy != null \|\| row\.blocked\}/)
    assert.match(screen, /returnNote\.trim\(\)\.length < 3/)
  })
})

describe('the page says what View As cannot do', () => {
  test('previewing someone shows a notice that the page is always the signed-in person\'s own', () => {
    const screen = read('src/components/incentive/MyIncentiveScreen.tsx')
    assert.match(screen, /subject\.viewMode/)
    assert.match(screen, /always shows <b>your own<\/b> incentive/)
  })
})

describe('the words', () => {
  test('every order state has a label and a hint in plain words', () => {
    for (const [state, label] of Object.entries(STATE_LABEL)) {
      assert.ok(label.length > 3, state)
      assert.ok(STATE_HINT[state as keyof typeof STATE_HINT].length > 8, state)
    }
  })
  test('the glossary explains band, cap and credit, and holds no figure of the real scheme (the repository is public)', () => {
    const terms = GLOSSARY.map(g => g.term.toLowerCase()).join(' | ')
    for (const t of ['target', 'band', 'cap', 'senior help and credit', 'advance']) assert.match(terms, new RegExp(t), t)
    assert.ok(!GLOSSARY.some(g => /\d/.test(g.meaning)), 'no digit in a meaning: the numbers are on each person\'s own page')
  })
  test('payment is on request, not on a pay day', () => {
    const glossary = GLOSSARY.map(g => g.meaning).join(' ')
    assert.match(glossary, /no fixed pay day/)
    assert.ok(!/7 Jan|7th|payday on/i.test(read('src/components/incentive/MyIncentiveScreen.tsx')))
  })
})

describe('the order filters', () => {
  test('each filter keeps exactly the orders it names', () => {
    const o = (state: string) => ({ state }) as Parameters<typeof orderMatches>[0]
    assert.equal(orderMatches(o('details_needed'), 'needs'), true)
    assert.equal(orderMatches(o('returned'), 'needs'), true)
    assert.equal(orderMatches(o('coming'), 'needs'), false)
    assert.equal(orderMatches(o('not_final'), 'notfinal'), true)
    assert.equal(orderMatches(o('ready'), 'ready'), true)
    assert.equal(orderMatches(o('cancelled'), 'all'), true)
  })
})
