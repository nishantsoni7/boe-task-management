/**
 * The full-page Edit PI: its addresses, its hand-back, and the name the
 * original Excel downloads under.
 *
 * Run:
 *   npx tsx --test src/lib/orders/editPiPage.test.ts
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  EDIT_PI_OUTCOME_NOTICE,
  draftEditPiPageHref,
  editPiPageHref,
  editPiReturnHref,
  originalWorkbookFileName,
  readEditPiOutcome,
} from './editPiPage'

describe('where Edit PI lives', () => {
  test('one page for an Order, one for a draft', () => {
    assert.equal(editPiPageHref('o-1'), '/orders/o-1/edit-pi')
    assert.equal(draftEditPiPageHref('s-1'), '/orders/drafts/s-1/edit-pi')
  })

  test('it hands back one known word, and nothing else is read', () => {
    assert.equal(editPiReturnHref('/orders/o-1', 'proposed'), '/orders/o-1?edit_pi=proposed')
    for (const word of ['proposed', 'in_force', 'dates', 'saved', 'applied'] as const) {
      assert.equal(readEditPiOutcome(word), word)
      assert.ok(EDIT_PI_OUTCOME_NOTICE[word].length > 0)
    }
    for (const junk of [null, '', 'PROPOSED', '<script>', 'approved']) assert.equal(readEditPiOutcome(junk), null)
  })

  test('a proposal says the current PI stays in force until an Admin approves', () => {
    assert.match(EDIT_PI_OUTCOME_NOTICE.proposed, /stays in force until then/)
  })
})

describe('the original Excel', () => {
  test('downloads under the name Sales uploaded, as an .xlsx', () => {
    assert.equal(originalWorkbookFileName({ workbookName: 'Rivoli PI Final.xlsx', versionNumber: 1 }, '0526'), 'Rivoli PI Final.xlsx')
    assert.equal(originalWorkbookFileName({ workbookName: 'Rivoli PI', versionNumber: 1 }, '0526'), 'Rivoli PI.xlsx')
  })

  test('a record with no kept name gets a readable one — never the storage uuid', () => {
    assert.equal(originalWorkbookFileName({ workbookName: null, versionNumber: 2 }, '0526'), 'Order 0526 PI V2.xlsx')
    assert.equal(originalWorkbookFileName({ workbookName: '  ', versionNumber: 1 }, null), 'PI V1.xlsx')
  })

  test('a name with path characters is made safe', () => {
    assert.equal(originalWorkbookFileName({ workbookName: '../x/PI:1.xlsx', versionNumber: 1 }, null), '.._x_PI_1.xlsx')
  })

  test('the Order page signs the stored workbook itself, under that name', () => {
    const page = readFileSync('src/app/orders/[id]/page.tsx', 'utf8')
    assert.ok(page.includes("mode === 'download' ? { download: originalWorkbookFileName(version, order?.display_number ?? null) } : undefined"))
    assert.ok(page.includes("if (mode === 'download') window.location.assign(data.signedUrl)"),
      'an async download must not open a popup that the browser can block')
    assert.ok(page.includes('fileError={piDownloadError ?? docError}'),
      'a failed download must be reported beside the button')
  })
})

describe('an approver\'s own revision', () => {
  test('is already in force, so the notice says Operations is next — not that an Admin must approve', () => {
    assert.match(EDIT_PI_OUTCOME_NOTICE.in_force, /in force/)
    assert.match(EDIT_PI_OUTCOME_NOTICE.in_force, /Operations/)
    assert.doesNotMatch(EDIT_PI_OUTCOME_NOTICE.in_force, /Admin approval/)
  })
})

describe('Edit PI on a PI draft: opening and coming back (owner, 9 Dec 2026)', () => {
  const page = readFileSync('src/app/orders/drafts/[submissionId]/edit-pi/page.tsx', 'utf8')
  const editor = readFileSync('src/components/orders/PiEditor.tsx', 'utf8')
  test('the PI is read once, beside the access checks, and handed to the form', () => {
    assert.ok(page.includes('loadPiContentAsViewer(supabase, submissionId),\n      ])') || page.includes('loadPiContentAsViewer(supabase, submissionId),\r\n      ])'))
    assert.ok(page.includes('preloaded={ready.content}'))
    assert.ok(editor.includes('const content = preloaded ?? await loadPiContentAsViewer(supabase, submissionId)'), 'the form reads it only when it was not handed it')
  })
  test('a failed read says so and offers Try again; only an absent PI is "not found"', () => {
    assert.ok(page.includes("if (subRes.error || (canEdit.error && canAdmin.error)) { setAccess({ kind: 'failed' }); return }"))
    assert.ok(page.includes("if (!draft) { setAccess({ kind: 'missing' }); return }"))
    assert.ok(page.includes('The PI could not be loaded. Check your connection and try again.'))
  })
  test('it returns with its outcome, replacing itself so Back does not reopen it; Upload files moves within the app', () => {
    assert.ok(page.includes('onDone={outcome => router.replace(editPiReturnHref(draftHref, outcome))}'))
    assert.ok(readFileSync('src/app/orders/[id]/edit-pi/page.tsx', 'utf8').includes('router.replace(editPiReturnHref(orderHref, outcome))'))
    assert.ok(!editor.includes('window.location.assign'), 'no full reload out of the editor')
  })
})
