/**
 * Phase C — what the phase must NOT have changed.
 *
 * WHY THIS FILE EXISTS SEPARATELY
 * -------------------------------
 * finalApproval.test.ts proves the new rules behave. finalApprovalSchema.test.ts
 * proves the migration keeps its promises. Neither would notice the failure this
 * file is for: a phase that quietly reshapes the product table, the import
 * preview or an applied migration while adding a genuinely correct approval
 * flow. Those regressions are invisible in a diff summary and catastrophic in
 * production, so they are asserted against the STARTING COMMIT itself rather
 * than against a description of it.
 *
 * The starting commit is pinned. If Phase C is ever rebased onto a later main,
 * this constant moves with it deliberately, in one place, as a visible decision.
 *
 * Reads repository files and `git show`. No database, no network.
 *
 * Run:
 *   npx tsx --test src/lib/orders/finalApprovalScope.test.ts
 */

import { styleBlind, withoutViewerStrip } from '@/lib/testing/presentationDiff'
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join, sep } from 'node:path'

/** The production SHA this phase started from. */
const BASE = '700a30c7a978ee0f6bcc92c5616bd9d6b39978f8'

const lf = (s: string) => s.replace(/\r\n/g, '\n')


/**
 * A file as it stood at the starting commit, or null when git cannot answer.
 *
 * NULL IS TOLERATED, and deliberately: a shallow clone or an exported archive
 * has no object for that commit, and a test that fails because of how the
 * repository was fetched teaches people to ignore it. Where git IS available —
 * every developer machine and CI — the comparison is exact.
 */
function atBase(path: string): string | null {
  try {
    return lf(execFileSync('git', ['show', `${BASE}:${path}`], {
      encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
    }))
  } catch {
    return null
  }
}

const now = (path: string) => lf(readFileSync(path, 'utf8'))

/** The text between two markers, exclusive of the second. */
function region(source: string, start: string, end: string, label: string): string {
  const i = source.indexOf(start)
  assert.notEqual(i, -1, `${label}: opening marker not found`)
  const j = source.indexOf(end, i)
  assert.notEqual(j, -1, `${label}: closing marker not found`)
  return source.slice(i, j)
}

const DETAIL_PAGE = 'src/app/orders/drafts/[submissionId]/page.tsx'
const PREVIEW = 'src/components/orders/piPreview.tsx'
const IMPORT_PAGE = 'src/app/orders/import/page.tsx'
const PREVIEW_VIEW = 'src/lib/pi/previewView.ts'
const PARSER = 'src/lib/pi/masterSheetParser.ts'


/**
 * THE ISSUES-FIRST UPLOAD PASS (2026-09-27), set aside and only that. It moved
 * the Upload PI verdict, warnings and Save Draft above the document, reworded
 * the ready card (saving is not submitting), widened Save Draft on a phone,
 * set the product code in the interface sans rather than the monospace on both
 * PI screens, and retired the two workbook-date warnings. Each edit is undone
 * here by its exact text, so any OTHER drift in these regions still fails.
 */
function undoAll(src: string, undo: [string, string][], label: string): string {
  let out = src
  for (const [is, was] of undo) {
    assert.ok(out.includes(is), `${label}: the issues-first edit is where it was left: ${is.slice(0, 60)}`)
    out = out.replace(is, () => was)
  }
  return out
}

function withoutIssuesFirstReadyCard(card: string): string {
  const noteStart = card.indexOf('                    {READY_NOTE}\n')
  const noteEnd = card.indexOf('                    )}\n', noteStart) + '                    )}\n'.length
  assert.ok(noteStart !== -1 && noteEnd > noteStart, 'ready card: the note is where it was left')
  return undoAll(card, [
    [card.slice(noteStart, noteEnd),
     '                    Nothing blocks this PI. Saving stores it as a private draft — the server reads the\n'
     + '                    workbook again and saves its own verified copy. Submitting for approval comes later.\n'],
    ['                      // A full-width target on a phone, where this card is the\n'
     + '                      // first thing under the heading.\n'
     + "                      style={isMobile ? { width: '100%', justifyContent: 'center' } : undefined}\n", ''],
  ], 'ready card')
}

/**
 * EXPORT SHEETS (owner, 2026-12-31): the workbook is read with the export option, a dollar sheet asks for its rupees per
 * dollar on the ready card, and the save sends that rate. Taken out by exact text; any OTHER drift still fails.
 */
function withoutExportSheets(src: string): string {
  const box = "                  {/* An export sheet: its FOB prices"
  const start = src.indexOf(box)
  const end = src.indexOf("                  <div style={{ marginTop: '10px' }}>\n                    <button\n", start)
  assert.ok(start !== -1 && end > start, 'the rate box is where it was left')
  return undoAll(src, [
    [src.slice(start, end), ''],
    ["  /** Rupees per dollar, typed for an export sheet. */\n  const [rateText, setRateText] = useState('')\n", ''],
    ["    setRateText('')\n", ''],
    ['parseBoePiWorkbook(bytes, { exportSheet: true })', 'parseBoePiWorkbook(bytes)'],
    ["    const usdRate = stage.preview.data.currency === 'USD' ? parseUsdRate(rateText) : null\n    if (stage.preview.data.currency === 'USD' && usdRate === null) return\n", ''],
    ['            ...(usdRate ? { usdRate } : {}),\n', ''],
    ['discardDraft, rateText])', 'discardDraft])'],
    ['replaceBlocked || (isExport && typedRate === null) || !canSaveDraft', 'replaceBlocked || !canSaveDraft'],
  ], 'export sheets')
}

/** The shared builders write in the formatter they are given (₹ by default): the export PI's dollars, and nothing else. */
const withoutMoneyFormat = (src: string) => undoAll(src, [
  ['value: PiAmountOrText | null | undefined, money: typeof formatInr = formatInr)', 'value: PiAmountOrText | null | undefined)'],
  ['display: money(value.amount)', 'display: formatInr(value.amount)'],
  ['commercial: PiCommercialSummary, money: typeof formatInr = formatInr)', 'commercial: PiCommercialSummary)'],
  ['value: money(commercial.grossProductAmount)', 'value: formatInr(commercial.grossProductAmount)'],
  ['value: money(commercial.discount)', 'value: formatInr(commercial.discount)'],
  ['formatPiValue(cell.value, money)', 'formatPiValue(cell.value)'],
  ['formatPiValue(commercial.grandTotal, money)', 'formatPiValue(commercial.grandTotal)'],
  ["'—' : money(advance)", "'—' : formatInr(advance)"],
], 'previewView money format')

// ── The product table ─────────────────────────────────────────────────────────

describe('the PI product table is byte-for-byte what it was', () => {
  // The PI Draft page's Products card, from its heading comment to Activity.
  const MARKERS = ['{/* ── 4. Products, and what they add up to', '{/* ── 7. Worth checking'] as const

  test('the Products card was redesigned on purpose (owner, 2026-10-30): every figure is still the stored one, as text', () => {
    // WHY THIS IS NO LONGER A COMPARISON WITH THE STARTING COMMIT. The card was
    // held line for line against Phase C's base, editing controls undone, so
    // that no later pass could reshape it unnoticed. The owner has since
    // redesigned it in the open — a mockup agreed first — merging the Fabric &
    // Finish cost sheet into the list: two cost columns, a strip of totals, a
    // totals row and the breakdown as the card's foot. What the guard protected
    // still holds and is asserted here: every figure on a line is the stored
    // one, formatted, never computed, and the shared pieces it is drawn with are
    // piPreview's, which stay byte-for-byte below.
    const card = region(now(DETAIL_PAGE), ...MARKERS, 'current')
    for (const figure of ['money(p.costPerPiece)', 'money(p.lineTotal)', "{p.quantity ?? '—'}"]) {
      assert.ok(card.includes(figure), `${figure} is still drawn as stored`)
    }
    for (const shared of ['<PiProductThumbnail', '<PiCustomizationCell', 'PI_THUMBNAIL_SIZE.representativeCompact', '<PiFieldRow']) {
      assert.ok(card.includes(shared), `${shared} is still the shared piece`)
    }
    assert.ok(!/p\.quantity\s*\*|\*\s*p\.costPerPiece/.test(card), 'no line total is recomputed in the browser')
  })

  test('and the editing controls really are there', () => {
    const card = region(now(DETAIL_PAGE), ...MARKERS, 'current')
    // Four affordances, no more: reorder, the mobile line control, the desktop
    // line control, and the note naming what needs a corrected workbook (now
    // under the Commercial terms, at the card's foot).
    assert.equal((card.match(/\{canEditProducts /g) ?? []).length, 4)
    assert.ok(card.includes('setReorderOpen(true)'))
    assert.ok(card.includes('setProductEditId(p.id)'))
    assert.ok(card.includes('PI_CHANGE_PI_ONLY'))
    // NO FIGURE ACQUIRED A CONTROL. The card renders quantities, rates and line
    // totals as it always did — as text.
    assert.ok(!/<input|<textarea/.test(card),
      'a form control appeared in the product table')
  })

  /**
   * piPreview.tsx ABOVE the commercial summary — which is the part this guard
   * is actually for.
   *
   * WHY THE WHOLE-FILE COMPARISON NARROWED (second time, same reason as the
   * import screen below). The property being protected is that a phase which
   * changes what happens AFTER submission does not quietly reshape the pieces a
   * PI is READ with: the cards, the field rows, the thumbnails and their sizes,
   * the customization cell, the nine columns, the table head, the diagnostic
   * list and the image viewer. Every one of those lives above this marker, and
   * every one of them is still held byte-for-byte.
   *
   * Below the marker is PiCommercialSummary alone, which the authorized PI
   * preview refinement redesigned — tabular figures, a grouping rule, the Grand
   * Total highlight on both screens and the advance lifted into its own
   * callout. Its FIGURES are guarded where figures belong: piDetail.render
   * .test.tsx pins the rendered labels and amounts, and importAccess.test.ts
   * holds the component to rendering what the builder hands it.
   */
  const COMMERCIAL_SECTION = '// ── The commercial summary ─'

  function previewFurniture(source: string, label: string): string {
    const at = source.indexOf(COMMERCIAL_SECTION)
    assert.notEqual(at, -1, `${label}: the commercial summary section marker must still be there`)
    return source.slice(0, at)
  }

  test('the shared table head and thumbnails are untouched', () => {
    const base = atBase(PREVIEW)
    if (base === null) return
    assert.equal(styleBlind(previewFurniture(withoutViewerStrip(now(PREVIEW)), 'current')), styleBlind(previewFurniture(withoutViewerStrip(base), 'base')),
      'piPreview.tsx is shared with the import preview; a change here changes two screens')
  })

  test('and the commercial summary below it still only RENDERS', () => {
    // The one part of the file the refinement was allowed to touch, held to the
    // property that made the byte comparison worth having: it computes nothing.
    const summary = now(PREVIEW).slice(now(PREVIEW).indexOf(COMMERCIAL_SECTION))
    for (const arithmetic of ['* 0.4', 'PI_ADVANCE_PERCENT', 'Math.round', 'reduce(', 'toFixed(']) {
      assert.ok(!summary.includes(arithmetic),
        `${arithmetic} must not appear — this component renders figures, it does not derive them`)
    }
    assert.ok(!/<input|<textarea|onChange/.test(summary),
      'and no figure acquired a control')
  })

  test('the columns themselves are still the ones the workbook has', () => {
    // A belt-and-braces reading of the declaration, so a future refactor that
    // rewrote the head component would still have to keep the columns and their
    // order. The labels are read from the definition rather than the markup:
    // that is where they live, and where a change would be made.
    const columns = region(
      now(PREVIEW), 'export const PI_PRODUCT_COLUMNS', 'export function PiProductTableHead', 'columns')
    const labels = [...columns.matchAll(/label: '([^']+)'/g)].map(m => m[1])
    assert.deepEqual(labels, [
      '#', 'Image', 'Product', 'Qty', 'Dimensions', 'Material',
      'Customization', 'Cost / piece', 'Line total',
    ])
    assert.ok(columns.includes("accent: 'customization'"),
      'and Customization keeps the accent that separates it from Material')
  })
})

// ── The import preview ────────────────────────────────────────────────────────

// WHY THE WHOLE-FILE COMPARISON NARROWED.
//
// This guard read the import screen byte-for-byte against the pinned commit,
// because Phase C changes what happens AFTER a PI is submitted and nothing
// about uploading one. That is still the property worth holding. What made the
// whole-file proxy wrong is a later, deliberate layout decision: the
// ready-to-submit card — the verdict on the PI and the Save Draft button — now
// sits directly under the order information and above the product table,
// instead of at the bottom of the preview.
//
// So the guard asserts the more specific thing the byte comparison stood in
// for: the card's markup is IDENTICAL, everything around it is IDENTICAL, and
// the only difference is where the card was inserted. A change to the drop
// zone, the parse wiring, the save flow, or the card's own contents still fails
// here, exactly as it did before.

const READY_CARD_START = '{/* Ready state, and the one action this phase performs.'

/**
 * THE ORDERS & FINANCE USABILITY PASS (2026-09-18), set aside and only that:
 * the shell-and-skeleton loading state instead of the full-screen spinner, the
 * title that matches the "Upload PI" control, a way back to PI Drafts before a
 * PI is read, and `replace` after a save so Back does not land on an empty
 * upload form. Each is undone exactly; any OTHER drift on this screen still
 * fails the comparison below.
 */
function withoutUsabilityPass(src: string): string {
  const undo: [string, string][] = [
    ["import { OrdersRouteFallback } from '@/components/layout/ModuleRouteFallback'", "import { LoadingScreen } from '@/components/ui/atoms'"],
    ['<Suspense fallback={<OrdersRouteFallback />}>', '<Suspense fallback={<LoadingScreen />}>'],
    ["if (access === 'checking') return <OrdersRouteFallback />", "if (access === 'checking') return <LoadingScreen />"],
    [`      //
      // REPLACE, not push. The upload screen has done its job, and it holds
      // nothing once the draft is saved; left in history, Back from the new
      // draft landed on an empty upload form instead of where the reader
      // started. The draft's own Back control names PI Drafts.
      router.replace(draftSavedHref(success.submissionId))`, '      router.push(draftSavedHref(success.submissionId))'],
    [`      // The same words as the control that leads here ("Upload PI"). An Order
      // comes into existence at approval; this screen saves a PI Draft.
      title="Upload PI"
      subtitle="Upload the approved PI workbook to save it as a PI Draft for review."`, `      title="New Order"
      subtitle="Upload the approved PI to start a new order."`],
    [`      //
      // The way out is the page's one Back button, left of the title. Leaving
      // with a preview on screen discards it (it is only read, not saved), and
      // the one action here is replacing it.
      actions={`, '      actions={'],
    // THE ONE BACK BUTTON (2026-11-24): the two "PI Drafts" header buttons this screen carried
    // were removed, and the Link and ArrowLeft imports with them. Put back exactly, so the
    // comparison with the base still sees only what the base had.
    ["  ImageOff, Images, Lock,\n} from 'lucide-react'", "  ImageOff, Images, Lock, ArrowLeft,\n} from 'lucide-react'"],
    [`        showRefresh={false}
      >
        <Card style={{ borderColor: 'rgba(196,138,26,0.35)' }}>`, `        showRefresh={false}
        actions={
          <button className="boe-btn boe-btn-ghost" onClick={() => router.push('/orders/drafts')}>
            <ArrowLeft size={13} strokeWidth={2} />
            PI Drafts
          </button>
        }
      >
        <Card style={{ borderColor: 'rgba(196,138,26,0.35)' }}>`],
  ]
  let out = src
  for (const [is, was] of undo) {
    assert.ok(out.includes(is), `the usability-pass edit is where it was left: ${is.slice(0, 60)}`)
    out = out.replace(is, was)
  }
  return out
}

/**
 * THE LAUNCH AUDIT'S DRAFT CLEANUP (20261219000000, PR #172): a failed save no
 * longer leaves an empty PI Draft. The create carries a key, a definitive failure
 * discards the unsaved draft this screen created, and leaving the screen asks
 * the server to do the same. Undone exactly — and in reverse order — so any
 * OTHER drift on this screen still fails the comparison below.
 */
function withoutUnsavedDraftDiscard(src: string): string {
  const undo: [string, string][] = [
    [`  afterSaveFailure,
  canSaveDraft,
  describeSaveFailure,
  discardUnsavedDraft,`,
     `  canSaveDraft,
  describeSaveFailure,`],
    [`  const draftRef = useRef<{ submissionId: string; workbookPath: string | null } | null>(null)
  /**
   * ONE KEY PER UPLOAD ATTEMPT (20261219000000), sent with the create so a
   * retry after a lost response returns the SAME draft instead of a second.
   * In memory only; cleared when the draft it made is discarded.
   */
  const creationKeyRef = useRef<string | null>(null)
  /** True only for a row THIS screen created — a replacement's record is never
   *  discarded. */
  const createdHereRef = useRef(false)
`,
     `  const draftRef = useRef<{ submissionId: string; workbookPath: string | null } | null>(null)
`],
    [`  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      releaseImages()
    }
  }, [releaseImages])

  // ── A failed save leaves nothing behind (saveDraftFlow, 20261219000000) ──
  //
  // The workbook THIS attempt uploaded goes first — only when the row holds no
  // saved workbook — and then the server discards the row if, and only if, it
  // was never saved. A refusal is an answer: the row is kept for Retry.
  const discardDraft = useCallback(async (strayPaths: readonly string[]) => {
    const draft = draftRef.current
    if (!draft || !createdHereRef.current) return
    const gone = await discardUnsavedDraft(draft.submissionId, [draft.workbookPath, ...strayPaths], {
      readSavedWorkbookPath: async id => {
        const { data, error } = await supabase
          .from('order_submissions')
          .select('source_workbook_path')
          .eq('id', id)
          .maybeSingle()
        if (error) return undefined
        return (data as { source_workbook_path?: string | null } | null)?.source_workbook_path ?? null
      },
      removeWorkbook: async path => !(await supabase.storage.from('order-files').remove([path])).error,
      discard: async id => {
        const { data, error } = await supabase.rpc('discard_unsaved_order_submission', { p_submission_id: id })
        if (error) return 'failed'
        const outcome = data as { discarded?: boolean; reason?: string } | null
        return outcome?.discarded ? 'discarded' : outcome?.reason === 'absent' ? 'absent' : 'kept'
      },
    })
    if (gone && draftRef.current === draft) {
      draftRef.current = null
      creationKeyRef.current = null
      createdHereRef.current = false
    }
  }, [supabase])

  // LEAVING WITH AN UNSAVED DRAFT. The server discards it only if nothing was
  // ever saved to it; the workbook is not touched here, because a save may
  // still be finishing on the server.
  const discardOnLeave = useRef(discardDraft)
  useEffect(() => { discardOnLeave.current = discardDraft }, [discardDraft])
  useEffect(() => {
    const leave = discardOnLeave
    const saving = savingRef
    return () => {
      if (!saving.current) void leave.current([])
    }
  }, [])
`,
     `  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      releaseImages()
    }
  }, [releaseImages])
`],
    [`        // The key is KEPT on failure: if the draft was made and the answer was
        // lost, Retry returns that same draft.
        if (!creationKeyRef.current) creationKeyRef.current = crypto.randomUUID()
        const { data, error } = await supabase.rpc('create_order_submission', {
          p_client_name: null,
          p_idempotency_key: creationKeyRef.current,
        })
        if (error || !data || typeof (data as { id?: unknown }).id !== 'string') {
          setSaveFailure(describeSaveFailure('CREATE_FAILED'))
          return
        }
        draftRef.current = { submissionId: (data as { id: string }).id, workbookPath: null }
        createdHereRef.current = true
      }`,
     `        const { data, error } = await supabase.rpc('create_order_submission', { p_client_name: null })
        if (error || !data || typeof (data as { id?: unknown }).id !== 'string') {
          setSaveFailure(describeSaveFailure('CREATE_FAILED'))
          return
        }
        draftRef.current = { submissionId: (data as { id: string }).id, workbookPath: null }
      }`],
    [`          // The path is NOT recorded, so a retry uploads afresh rather than
          // pointing the server at a key that may hold nothing. The preview
          // stays on screen — the parse is still valid.
          setSaveFailure(describeSaveFailure('UPLOAD_FAILED'))
          // The draft this attempt created is discarded, and the object too in
          // case it landed before its answer was lost. Retry starts clean.
          if (afterSaveFailure({ createdHere: createdHereRef.current, ambiguous: false }) === 'discard') {
            await discardDraft([path])
          }
          return`,
     `          // The path is NOT recorded, so a retry uploads afresh rather than
          // pointing the server at a key that may hold nothing. The preview
          // stays on screen — the parse is still valid.
          setSaveFailure(describeSaveFailure('UPLOAD_FAILED'))
          return`],
    [`      } catch {
        // NO ANSWER: the server may have saved it. Everything is kept, so Retry
        // resumes the same draft and the same stored workbook.
        setSaveFailure(describeSaveFailure('NETWORK'))
        return
      }`,
     `      } catch {
        setSaveFailure(describeSaveFailure('NETWORK'))
        return
      }`],
    [`        setSaveFailure(describeSaveFailure(typeof body?.error === 'string' ? body.error : null))
        // A coded answer from the route is a decision: nothing was saved, so
        // this attempt's draft and workbook are discarded. An uncoded one (a
        // gateway timeout) is not — the save may still finish — so it is kept.
        const ambiguous = typeof body?.error !== 'string'
        if (afterSaveFailure({ createdHere: createdHereRef.current, ambiguous }) === 'discard') {
          await discardDraft([])
        }
        return
      }`,
     `        setSaveFailure(describeSaveFailure(typeof body?.error === 'string' ? body.error : null))
        return
      }`],
    [`      const success = summariseSaveResult(body, draft.submissionId)
      setSaveSuccess(success)
      // Saved: nothing about this draft is ever discarded from here now.
      createdHereRef.current = false`,
     `      const success = summariseSaveResult(body, draft.submissionId)
      setSaveSuccess(success)`],
    [`  }, [stage, supabase, router, replaceTarget, discardDraft])`,
     `  }, [stage, supabase, router, replaceTarget])`],
  ]
  let out = src
  for (const [is, was] of [...undo].reverse()) {
    assert.ok(out.includes(is), `the draft-cleanup edit is where it was left: ${is.slice(0, 60)}`)
    out = out.replace(is, was)
  }
  return out
}

/**
 * THE PI PREVIEW REFINEMENT'S PLUMBING, set aside and only that.
 *
 * The refinement is a layout task, and all of it lives in the preview block —
 * except four plumbing edits that reach above it: the order-information builder
 * it imports instead of the old one, the date formatter it borrows, the field
 * on the Preview type that carries the upload moment, and the one line that
 * fills that field when a parse succeeds.
 *
 * Each is undone exactly, so the regions compared below still hold the workbook
 * read, the save flow and the access gate to the pinned commit character for
 * character. Any OTHER drift in them still fails.
 */
function withoutUploadTimestamp(src: string): string {
  return withoutNewPiFromLeads(withoutUploadTimestampOnly(src))
}

/**
 * NO NEW PI UPLOAD (owner, 2026-12-15): opened without a Change PI target the screen now points to the Lead Board.
 * Takes out exactly those two pieces; any other drift in the guarded regions still fails.
 */
function withoutNewPiFromLeads(src: string): string {
  const elseBranch = " else if (!mayUploadOldOrderPi((me as UserProfile).role, searchParams.get(OLD_ORDER_PARAM))) {\n        setProfile(me as UserProfile)\n        setAccess('from_leads')\n        return\n      }"
  assert.ok(src.includes(elseBranch), 'the from-leads branch is where it was left')
  let out = src.replace(elseBranch, '')
  const start = out.indexOf("  if (access === 'from_leads') {")
  const end = out.indexOf('  const limitText', start)
  assert.ok(start > 0 && end > start, 'the from-leads screen is where it was left')
  out = out.slice(0, start) + '\n' + out.slice(end)
  return out
}

function withoutUploadTimestampOnly(src: string): string {
  const undo: [string, string][] = [
    ['  buildOrderInformationRows,\n', '  buildHeaderRows,\n'],
    ["import { draftDetailHref, draftSavedHref, formatSavedAt } from '@/lib/orders/draftsView'",
     "import { draftDetailHref, draftSavedHref } from '@/lib/orders/draftsView'"],
    [`  viewerItems: readonly PiViewerItem[]
  /**
   * When this workbook was taken into the application, formatted for display.
   *
   * WHY THIS SCREEN HAS TO CARRY ITS OWN. Order information states an upload
   * date, and the STORED one — order_submissions.created_at — does not exist
   * yet: this screen reads the file on the device and writes nothing until the
   * employee presses Save. So the moment recorded here is the moment the parse
   * succeeded, which on this screen is the upload event.
   *
   * It is a caption and nothing else. Nothing reads it back, the save does not
   * send it, and the saved draft's own page shows created_at instead — so the
   * record's timestamp is always the server's, never this one.
   */
  readAt: string
}`,
     `  viewerItems: readonly PiViewerItem[]
}`],
    [`          viewerItems: buildImageViewerItems(result.data.products, images),
          // Read once, here, rather than in render: a clock called during
          // render would tick on every re-render and the Order information
          // block would quietly disagree with itself.
          readAt: formatSavedAt(new Date().toISOString()),
`,
     `          viewerItems: buildImageViewerItems(result.data.products, images),
`],
  ]
  let out = src
  for (const [is, was] of undo) {
    assert.ok(out.includes(is), `the PI-preview-refinement edit is where it was left: ${is.slice(0, 60)}`)
    out = out.replace(is, was)
  }
  return out
}

/** The ready-to-submit card, and the screen with that card lifted out of it. */
function readyCard(source: string, label: string): { card: string; rest: string } {
  const start = source.indexOf(READY_CARD_START)
  assert.notEqual(start, -1, `${label}: the ready-to-submit card must still be there`)
  // Its next sibling, whichever it now is: the standing-promise note when the
  // card sits last, the products card when it sits above the table.
  const ends = ['{/* The standing promise of this screen', '{/* Products */}', '{/* Warnings — shown whether', '{/* Order information.']
    .map(marker => source.indexOf(marker, start))
    .filter(index => index !== -1)
  assert.ok(ends.length > 0, `${label}: the card must be followed by a sibling this guard knows`)
  const end = Math.min(...ends)
  return { card: source.slice(start, end), rest: source.slice(0, start) + source.slice(end) }
}

describe('the import preview and the parser are untouched', () => {
  test('the import screen still DOES exactly what it did', () => {
    const base = atBase(IMPORT_PAGE)
    if (base === null) return
    const current = withoutUploadTimestamp(
      withoutUsabilityPass(withoutUnsavedDraftDiscard(withoutExportSheets(now(IMPORT_PAGE)))))

    // The ready card itself — the verdict, the Save Draft button, the saving
    // and failure states — is byte-for-byte the base's, WHEREVER it now sits.
    // The refinement moved it; it did not touch a character inside it.
    assert.equal(styleBlind(withoutIssuesFirstReadyCard(readyCard(current, 'current').card)), styleBlind(readyCard(base, 'base').card),
      'the verdict, the Save Draft button, the saving and failure states are unchanged')

    // And every region of the screen that DOES something rather than draws
    // something is still identical: the permission gate, the workbook read, the
    // save flow, the file acceptance, the access-denied screen, the drop zone
    // and the parse-failure panel. What the refinement changed is the preview
    // block below all of this, which is layout and nothing else.
    for (const [from, to] of [
      ['// ── Access ──',                        '// ── Reading a chosen workbook ──'],
      ['// ── Reading a chosen workbook ──',     '// ── The Orders access-denied screen ──'],
      ['// ── The Orders access-denied screen ──', '// ── Preview ──'],
    ] as const) {
      assert.equal(styleBlind(region(current, from, to, 'current')), styleBlind(region(base, from, to, 'base')),
        `${from} — Phase C still touches nothing about uploading a PI`)
    }
  })

  test('the approved section order: the verdict and Save Draft first, the document after', () => {
    // SUPERSEDED TWICE, and said so rather than hidden. The ready card once sat
    // above the products, then last of all; the order approved on 2026-09-27
    // puts what blocks the PI — or, when nothing does, the Save Draft card —
    // directly under the heading, then what is worth checking, then Order
    // information, the lines and the money. Sales no longer scrolls a product
    // table to learn whether the PI can be saved or to reach the button.
    //
    // What this guard is FOR has not changed: the import screen has exactly one
    // save control, drawn exactly once, and it is the ready card's.
    const source = now(IMPORT_PAGE)
    const order = [
      '{/* THE VERDICT AND THE ACTION COME FIRST',
      READY_CARD_START,
      '{/* Warnings — shown whether',
      '{/* Order information.',
      '{/* Products */}',
      '<PiCommercialSummary',
    ].map(marker => {
      const at = source.indexOf(marker)
      assert.notEqual(at, -1, `the preview must still render ${marker}`)
      return at
    })
    assert.deepEqual([...order].sort((a, b) => a - b), order,
      'blocking errors → Save Draft → warnings → Order information → products → commercial summary')
    assert.ok(source.indexOf('SAVE_BUTTON_LABEL}') < source.indexOf('<PiProductTableHead'),
      'the one control of this screen is reached without scrolling the lines')
    assert.equal((source.match(/READY_TITLE/g) ?? []).length, 2,
      'the import and the one rendering of it — the card is drawn once, never twice')
    assert.equal((source.match(/SAVE_BUTTON_LABEL/g) ?? []).length, 2,
      'and there is still exactly one Save Draft button on the screen')
  })

  test('the shared preview view layer gained one block, renamed one label, and changed nothing else', () => {
    const base = atBase(PREVIEW_VIEW)
    if (base === null) return

    // TWO SET-ASIDES, AND ONLY TWO.
    //
    //   1. THE ADDED BLOCK. The PI preview refinement added the Upload PI
    //      screen's own order-information builder beside the existing one; it
    //      removed no line and edited none.
    //
    //   2. ONE LABEL, RENAMED ON PURPOSE (owner decision 2026-09-21).
    //      buildHeaderRows said 'Created by' for source_created_by — the
    //      SALESPERSON, and a second word for somebody the Order flow already
    //      names once (see SALESPERSON_LABEL in lib/orders/orderConfirmation).
    //      The guard existed to stop this file drifting, not to preserve a
    //      word the business has since replaced, so the rename is admitted
    //      here explicitly rather than by weakening the comparison.
    //
    // Everything else must still equal the pinned commit exactly: formatInr,
    // formatPiValue, formatPiDate, buildCommercialRows, computeAdvanceAmount
    // and computeRequiredAdvance are all still provably untouched, and so is
    // every other row buildHeaderRows returns.
    const source = now(PREVIEW_VIEW)
    const from = source.indexOf('/**\n * Where a PI is going.')
    const to = source.indexOf('// ── Commercial summary ─')
    assert.ok(from !== -1 && to > from, 'the added block is where it was left')

    const RENAMED =
      "    { key: 'createdBy',  label: 'Salesperson',         value: orDash(header.createdBy) },"
    const WAS =
      "    { key: 'createdBy',  label: 'Created by',          value: orDash(header.createdBy) },"
    assert.ok(source.includes(RENAMED),
      'the set-aside rename is the one this test admits')

    // 3. THE ISSUES-FIRST PASS (2026-09-27): the ready card's title (saving is
    //    not submitting) and its note, and the two retired workbook-date
    //    warnings filtered out of the "Worth checking" list. Set aside by text.
    const issuesFirst = (src: string) => {
      const cut = (from: string, to: string) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)))
      return undoAll(src, [
        [cut('/**\n * SAVING IS NOT SUBMITTING.', "export const READY_TITLE = 'Ready to save as a draft'"), ''],
        ["export const READY_TITLE = 'Ready to save as a draft'\n", "export const READY_TITLE = 'PI ready for submission'\n"],
        [cut('export const READY_NOTE =', '\nexport type PiDiagnosticEntry'), ''],
        [cut('/**\n * WARNINGS THE PARSER NO LONGER RAISES', '/**\n * Split what the parser reported'), ''],
        ['    .filter(warning => !isRetiredWarning(warning.code))\n', ''],
      ], 'previewView')
    }
    // 4. THE ADVANCE IS TAKEN OF THE TOTAL BEFORE GST (2026-10): the advance
    //    percentage is a share of the pre-GST total everywhere, so the 40% row,
    //    its constant and its note moved with it. What changed, and ONLY this:
    //      * PI_ADVANCE_PERCENT is the shared STANDARD_ADVANCE_PERCENT;
    //      * the note says what the 40% is taken of;
    //      * computeAdvanceAmount / computeRequiredAdvance name their argument
    //        for what it now is (the Total before GST), and computeRequiredAdvance
    //        rounds through the shared requiredAdvance (up to the paisa);
    //      * the 'advance' row is built from commercial.totalBeforeGst.
    //    formatInr, formatPiValue, formatPiDate and every other row builder stay
    //    provably untouched, because each edit below is undone by exact text.
    const advanceBaseChange = (src: string) => undoAll(src, [
      ["import { STANDARD_ADVANCE_PERCENT, requiredAdvance } from '@/lib/orders/advanceFormula'\n", ''],
      ['export const PI_ADVANCE_PERCENT = STANDARD_ADVANCE_PERCENT\n', 'export const PI_ADVANCE_PERCENT = 40\n'],
      ["  'Required advance only, taken on the Total before GST. No payment has been recorded or requested.'\n",
       "  'Required advance only. No payment has been recorded or requested.'\n"],
      [[
        ' * A percentage of the Total before GST, in rupees. THE ONE FORMULA.',
        ' *',
        ' * The first argument is the ADVANCE BASE — the Total before GST — and not the',
        ' * Grand Total (see src/lib/orders/advanceFormula.ts, which owns the rule).',
      ].join('\n'), ' * A percentage of a grand total, in rupees. THE ONE FORMULA.'],
      ['  totalBeforeGst: number | null | undefined,\n  percent: number | null | undefined,',
       '  grandTotal: number | null | undefined,\n  percent: number | null | undefined,'],
      ['  if (totalBeforeGst === null || totalBeforeGst === undefined || !Number.isFinite(totalBeforeGst)) return null',
       '  if (grandTotal === null || grandTotal === undefined || !Number.isFinite(grandTotal)) return null'],
      ['  return Math.round(totalBeforeGst * percent) / 100', '  return Math.round(grandTotal * percent) / 100'],
      [' * 40% of the Total before GST.', ' * 40% of the grand total.'],
      [[
        ' * Computable only when the Total before GST is a real, positive figure. A',
        ' * workbook whose I120 holds text, or nothing, has no base to take a percentage',
        ' * of, and the honest answer there is an em dash — not a number derived from a',
        ' * guess, and not a requirement of ₹0 that anything would satisfy.',
      ].join('\n'), [
        ' * Computable only when the grand total is a real figure. A workbook whose',
        ' * I122 holds text has no grand total to take a percentage of, and the honest',
        ' * answer there is an em dash — not a number derived from a guess.',
      ].join('\n')],
      [[
        " * The arithmetic is the shared advanceFormula's, so this row, the gates and the",
        ' * database all round the same way (up to the paisa).',
      ].join('\n'), [
        " * The arithmetic itself is computeAdvanceAmount's; this only decides what counts",
        ' * as a grand total worth taking a percentage of.',
      ].join('\n')],
      [[
        'export function computeRequiredAdvance(totalBeforeGst: PiAmountOrText | null | undefined): number | null {',
        '  const total = formatPiValue(totalBeforeGst)',
      ].join('\n'), [
        'export function computeRequiredAdvance(grandTotal: PiAmountOrText | null | undefined): number | null {',
        '  const total = formatPiValue(grandTotal)',
      ].join('\n')],
      [[
        '  const required = requiredAdvance(total.amount, PI_ADVANCE_PERCENT)',
        '  return required === null ? null : Number(required)',
      ].join('\n'), '  return computeAdvanceAmount(total.amount, PI_ADVANCE_PERCENT)'],
      ['  const advance = computeRequiredAdvance(commercial.totalBeforeGst)', '  const advance = computeRequiredAdvance(commercial.grandTotal)'],
    ], 'previewView advance base')
    const undone = withoutMoneyFormat(advanceBaseChange(issuesFirst((source.slice(0, from) + source.slice(to)).replace(RENAMED, WAS))))
    assert.equal(undone, base, 'nothing else in previewView.ts changed')
  })

  test('no screen still calls the salesperson anything else', () => {
    // ONE WORD FOR ONE PERSON. source_created_by is the salesperson, and the
    // three surfaces that render it must agree — the Upload PI preview, the
    // Drafts list and the PI detail strip. "Created by" beside "Uploaded by"
    // read as two versions of one idea and hid that they are two people.
    for (const file of [PREVIEW_VIEW, 'src/app/orders/drafts/page.tsx']) {
      assert.ok(!/Created by/.test(now(file)),
        `${file} still calls the salesperson "Created by"`)
    }
    assert.ok(now(IMPORT_PAGE).includes("'salesperson'"),
      'the Upload PI preview names the salesperson by that key')
  })

  test('the workbook parser is byte-for-byte what it was', () => {
    const base = atBase(PARSER)
    if (base === null) return

    // TWO LATER, DELIBERATE CHANGES are set aside, and only those two.
    // Everything else must still equal the starting commit, so any other
    // drift in the parser still fails here.
    //
    //   1. THE PI HEADER REQUIREMENTS (Sales Person G21, the two dates
    //      A113/E113 — owner decision 2026-09-18, revised 2026-09-21). They
    //      landed as BLOCKING ISSUES, which refused the upload; they are now
    //      WARNINGS, and the requirement is enforced at finalization against
    //      the stored columns instead. See PiWarningCode.
    //
    //   2. THE PI'S OWN TERMS AND ITS WRITTEN DATE (owner decision
    //      2026-09-21). One contiguous stretch between readDateValue and the
    //      header reader, holding: the fabric-
    //      responsibility dropdown beside the fabric cost, and the standard
    //      commercial-terms note. Both are PREFILL and neither produces a
    //      diagnostic, so neither can change what the parser accepts.
    //
    //   3. THE FOOTER FINGERPRINT (2026-09-24). A production PI with one product
    //      row deleted stored its grand total as GST and left Grand total empty,
    //      because the footer is read by position and nothing proved it. The
    //      column-G labels now fingerprint it, and the footer — with the two
    //      dates, the terms and the fabric cell below the band — is read as ONE
    //      block at the offset where every label lines up (0 when the template
    //      is intact, which is exactly the original reading). Plus one reported,
    //      never-repaired check: Total + GST against the grand total.
    //
    // Undoing all three must yield the original file line for line. A changed cell
    // address, a changed tolerance, a dropped warning or a reworded diagnostic
    // all survive the undo and show up here.
    const undoFooterFingerprint = (src: string) => src
      .replace(/\n\/\*\*\n \* THE FOOTER IS FINGERPRINTED TOO[\s\S]*?\n {2}return `\$\{m\[1\]\}\$\{Number\(m\[2\]\) \+ offset\}`\n\}\n/, '')
      .replace(/ {2}\/\/ ── Where the footer sits\.[\s\S]*?\n {2}\}\n\n(?= {2}\/\/ ── Products ──)/, '')
      .replace('        lastRow: lastProductRow,\n', '        lastRow: LAST_PRODUCT_ROW,\n')
      .replace('row <= lastProductRow; row++', 'row <= LAST_PRODUCT_ROW; row++')
      .replace('between rows ${FIRST_PRODUCT_ROW} and ${lastProductRow}.', 'between rows ${FIRST_PRODUCT_ROW} and ${LAST_PRODUCT_ROW}.')
      .replace('readHeader(sheet, warnings, footerOffset)', 'readHeader(sheet, warnings)')
      .replace('readCommercial(sheet, products, warnings, footerOffset)', 'readCommercial(sheet, products, warnings)')
      .replace('        lastProductRow,\n        footerOffset,\n', '        lastProductRow: LAST_PRODUCT_ROW,\n')
      .replace('function readHeader(sheet: PiSheet, warnings: PiWarning[], footerOffset = 0): PiHeader {', 'function readHeader(sheet: PiSheet, warnings: PiWarning[]): PiHeader {')
      .replace('date(shiftAddress(HEADER_CELLS.orderConfirmationDate, footerOffset), ', 'date(HEADER_CELLS.orderConfirmationDate, ')
      .replace('date(shiftAddress(HEADER_CELLS.dispatchCommitment, footerOffset), ', 'date(HEADER_CELLS.dispatchCommitment, ')
      .replace('  warnings: PiWarning[],\n  footerOffset = 0,\n): PiCommercialSummary {\n', '  warnings: PiWarning[],\n): PiCommercialSummary {\n')
      .replace(/ {2}\/\/ The template cells, moved as one block[\s\S]*?as Record<keyof typeof COMMERCIAL_CELLS, string>\n/, '')
      .replace(/\n {2}\/\/ The last line of the footer must be the two above it[\s\S]*?\n {2}\}\n(?=\n {2}return \{\n {4}discount,)/, '')
      .replace(/(function readCommercial\([\s\S]*?\n\}\n)/, block => block.replace(/\bCELLS\./g, 'COMMERCIAL_CELLS.'))

    const undo = (src: string) => undoFooterFingerprint(src)
      .replace(/\n\/\*\*\n \* A DATE THE TEMPLATE WROTE AS WORDS[\s\S]*?\n\/\/ ── Header /, '\n// ── Header ')
      .replace(/\n {6}\/\/ What the workbook itself said about its terms[\s\S]*?\n {6}\},\n/, '\n')
      .replace(/\n\/\*\*\n \* The three header cells a PI is expected to fill[\s\S]*?\n {2}return issues\n\}\n/, '')
      .replace('  warnings.push(...headerRequirementWarnings(header))\n', '')
      .replace("import { DUE_DATE_FLOOR, isCalendarDate, plausibleDueDate } from '@/lib/orders/dueDate'\n", '')

    const source = now(PARSER)

    //   4. THE LAYOUT BY LABELS (2026-09-26). After a production draft saved a
    //      blank Grand Total, every fixed address was replaced: each block is
    //      found by its own labels (src/lib/pi/layout.ts) and proved by its own
    //      figures, and a missing Grand Total now refuses the upload. That is a
    //      rewrite of how every cell is addressed, which no regex undo can
    //      reverse. From that change on, the parser is held by its OWN suites —
    //      masterSheetParser.test.ts, including "an edited sheet is read by its
    //      labels and proved by its figures", which proves an unedited sheet
    //      still reads exactly as the template did. This test keeps the
    //      properties it existed to protect: the final-approval work added
    //      nothing to the parser beyond the set-aside blocks.
    if (source.includes("from './layout'")) {
      assert.ok(source.includes('export function headerRequirementWarnings('), 'the header-requirement rule is still here')
      assert.ok(source.includes('export function readFabricResponsibility('), 'the PI terms reader is still here')
      assert.ok(source.includes('export function readCommercialTermsNote('), 'and the terms note with it')
      assert.ok(source.includes('export function creationDateIso('), 'and the written date of creation')
      assert.ok(!/approve|approval|order_submissions|supabase/i.test(source.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')),
        'the parser still knows nothing about approval or the database')
      return
    }

    assert.ok(source.includes('export function headerRequirementWarnings('),
      'the first set-aside block is the header-requirement rule')
    assert.ok(source.includes('export function readFabricResponsibility('),
      'the second set-aside block reads the PI terms')
    assert.ok(source.includes('export function readCommercialTermsNote('),
      'and the terms note with it')
    assert.ok(source.includes('export function creationDateIso('),
      'and the written date of creation the production template actually uses')

    assert.equal(undo(source), base,
      'no cell, no header rule and no diagnostic changed')
  })

  test('the header requirements no longer refuse an upload', () => {
    // THE PROPERTY, not the wording. Whatever these three say, they must
    // reach `warnings` and never `blockingIssues`: a blocking issue means
    // "no editor can fix this, correct the workbook and import it again", and
    // all three land in ordinary editable draft columns.
    const source = now(PARSER)
    // Since 2026-09-26 the call also passes the cells the layout read them
    // from, so a message names the real cell. The property is unchanged.
    assert.ok(/warnings\.push\(\.\.\.headerRequirementWarnings\(header[,)]/.test(source),
      'the header requirements must be warnings')
    assert.ok(!source.includes('blockingIssues.push(...headerRequirement'),
      'a missing salesperson or date must not refuse the upload')

    // And the type system agrees: the three codes are warning codes now.
    const types = now('src/lib/pi/types.ts')
    const warningBlock = region(
      types, 'export type PiWarningCode =', 'export type PiError = ', 'warning codes')
    for (const code of ['PI_SALESPERSON_MISSING', 'PI_CONFIRMATION_DATE_MISSING', 'PI_DISPATCH_DATE_MISSING']) {
      assert.ok(warningBlock.includes(code), `${code} must be a warning code`)
    }
    const blockingBlock = region(
      types, 'export type PiBlockingIssueCode =', 'export type PiWarningCode =', 'blocking codes')
    for (const code of ['PI_SALESPERSON_MISSING', 'PI_CONFIRMATION_DATE_MISSING', 'PI_DISPATCH_DATE_MISSING']) {
      assert.ok(!blockingBlock.includes(code), `${code} must no longer be a blocking code`)
    }
  })
})

// ── The applied migrations ────────────────────────────────────────────────────

// A later migration is allowed to exist — the company ships other things. What
// this guard is really protecting is that it does not REACH INTO the PI
// submission tables. Until 20260918000000 the filename was a good enough proxy
// for that, because every later file so far belonged to this feature; the first
// unrelated phase to land made the proxy wrong rather than the property wrong.
//
// So the property is now tested directly: a later file passes if it belongs to
// this feature by name, OR if it does not restructure order_submissions or its
// children. Naming one of those tables as a FOREIGN KEY TARGET or reading it is
// explicitly fine — that is what a neighbouring module is supposed to do, and it
// changes nothing about approval, deletion or the schema this suite guards.
// The ONE structural change an outside phase is allowed to make to these tables,
// and the reason it is allowed: order_submission_activity.action is a CLOSED set,
// and 20260915000000 §10 states that a phase producing a new kind of event
// extends it "in its own migration — a visible change rather than a silent new
// event type". That IS the sanctioned extension point, so a migration that only
// drops and re-adds the action CHECK is doing what the design asks of it.
//
// Nothing else is forgiven: the statements below are removed before the
// structural test runs, so a file that also alters a column, adds a policy, or
// writes a row still fails on that.
const PI_ACTIVITY_ACTION_CHECK_EXTENSION =
  /(?:execute\s+format\(\s*'alter\s+table\s+(?:public\.)?order_submission_activity\s+drop\s+constraint[^;]*;|alter\s+table\s+(?:public\.)?order_submission_activity\s+(?:drop|add)\s+constraint\s+[^;]*order_submission_activity_action_check[^;]*;|alter\s+table\s+(?:public\.)?order_submission_activity\s+add\s+constraint\s+order_submission_activity_action_check[^;]*;)/gi

// THE SECOND SANCTIONED EXTENSION (the advance is taken of the Total before GST,
// 20270227000000). The advance rule lives in ONE constraint on order_submissions,
// order_submissions_advance_amount_matches_condition, and moving its base from
// the Grand Total to the Total before GST means dropping and re-adding exactly
// that constraint. Only those two statements are forgiven: the pattern names the
// constraint, so a file that also alters a column, adds a policy or touches any
// other constraint still fails the structural test below.
const PI_ADVANCE_CONSTRAINT_REWRITE =
  /alter\s+table\s+(?:public\.)?order_submissions\s+(?:drop\s+constraint\s+(?:if\s+exists\s+)?|add\s+constraint\s+)order_submissions_advance_amount_matches_condition\b[^;]*;/gi

function withoutSanctionedActivityExtension(sql: string): string {
  return sql.replace(PI_ACTIVITY_ACTION_CHECK_EXTENSION, '').replace(PI_ADVANCE_CONSTRAINT_REWRITE, '')
}

const PI_STRUCTURAL_CHANGE =
  /(alter\s+table\s+(?:if\s+exists\s+)?(?:public\.)?order_submission\w*|drop\s+table\s+(?:if\s+exists\s+)?(?:public\.)?order_submission\w*|(?:alter|drop|create)\s+policy\s+[^;]*\bon\s+(?:public\.)?order_submission\w*)/i

function reachesIntoPiSubmissions(file: string): boolean {
  if (/order_submission/i.test(file)) return false          // this feature's own work
  const sql = withoutSanctionedActivityExtension(
    // ONE NAMED EXCEPTION: 20271056000000 adds a SELECT policy, so a pod senior reads their juniors' PIs. Nothing else is forgiven.
    readFileSync(join(process.cwd(), 'supabase', 'migrations', file), 'utf8')
      .replace(/create\s+policy\s+order_submissions_pod_senior_select\s+on\s+public\.order_submissions\s+for\s+select\s/i, ''))
  return PI_STRUCTURAL_CHANGE.test(sql)
}

describe('no applied migration was edited, renamed or reapplied', () => {
  const MIGRATIONS = join(process.cwd(), 'supabase', 'migrations')
  const CUTOFF = '20260914000000_order_submission_permanent_deletion.sql'

  test('every migration up to and including the cutoff is unchanged', () => {
    const files = readdirSync(MIGRATIONS).filter(f => f.endsWith('.sql')).sort()
    let compared = 0

    for (const file of files.filter(f => f <= CUTOFF)) {
      const path = `supabase/migrations/${file}`
      const base = atBase(path)
      if (base === null) continue
      assert.equal(now(path), base, `${file} is applied and must never be edited`)
      compared += 1
    }

    // If git answered at all, it must have answered for the cutoff itself —
    // otherwise this suite would pass by comparing nothing.
    if (atBase(`supabase/migrations/${CUTOFF}`) !== null) {
      assert.ok(compared > 100, `expected to compare the whole applied history, compared ${compared}`)
    }
  })

  test('none of them was deleted or renamed', () => {
    const files = new Set(readdirSync(MIGRATIONS).filter(f => f.endsWith('.sql')))
    let listed: string[] = []
    try {
      listed = execFileSync('git', ['ls-tree', '--name-only', `${BASE}:supabase/migrations`], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
      }).split('\n').filter(name => name.endsWith('.sql'))
    } catch {
      return
    }
    for (const file of listed) {
      assert.ok(files.has(file), `${file} existed at the starting commit and is now missing`)
    }
  })

  test('Phase C itself added exactly one migration, after the cutoff', () => {
    const files = readdirSync(MIGRATIONS).filter(f => f.endsWith('.sql')).sort()
    const PHASE_C = '20260915000000_order_submission_final_approval.sql'
    assert.deepEqual(files.filter(f => f > CUTOFF && f <= PHASE_C), [PHASE_C])
    // Later files are allowed and must belong to this feature. 20260916000000 is
    // the Test Data Cleanup fix for the mutual foreign key Phase C introduced.
    for (const file of files.filter(f => f > PHASE_C)) {
      assert.equal(reachesIntoPiSubmissions(file), false,
        `${file} lands after Phase C and restructures the PI submission tables`)
    }
  })
})

// ── No client-side numbering, anywhere in the application ─────────────────────

describe('nothing in the browser generates or guesses an Order number', () => {
  /** Every TypeScript source under src, excluding test files. */
  function sources(dir = 'src', out: string[] = []): string[] {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) sources(path, out)
      else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(path)
    }
    return out
  }

  const files = sources()

  test('there is no max(display_number) + 1, in any form', () => {
    for (const file of files) {
      const source = now(file)
      assert.ok(!/max\s*\(\s*['"]?display_number/i.test(source), `${file}`)
      assert.ok(!/display_number\s*\+\s*1/.test(source), `${file}`)
      assert.ok(!/order\('display_number'[^)]*\)[\s\S]{0,120}\.limit\(1\)/.test(source),
        `${file} reads the highest existing number, which is the same defect by another route`)
    }
  })

  test('no client code calls the allocator, or reads the cycle table', () => {
    // THE ADMIN CYCLE SCREEN IS LEGITIMATE and is deliberately not caught here:
    // get_confirmed_order_number_cycle() and set_next_confirmed_order_number()
    // are the sanctioned, admin-only doors, and Control Center calls the first
    // of them. What must never appear is the ALLOCATOR — which is revoked from
    // every role and reachable only through the INSERT trigger — or a direct
    // read of the cycle table, which has RLS with no policies at all.
    for (const file of files) {
      const source = now(file)
      for (const forbidden of [
        "rpc('allocate_confirmed_order_number'", "rpc('next_order_display_number'",
        "rpc('assign_order_display_number'", ".from('order_number_cycle')",
      ]) {
        assert.ok(!source.includes(forbidden), `${file} reaches for ${forbidden}`)
      }
    }
  })

  test('no browser writes public.orders', () => {
    for (const file of files) {
      const source = now(file)
      if (!source.includes(".from('orders')")) continue
      const usage = source.slice(source.indexOf(".from('orders')"))
      assert.ok(!/^\s*\.(insert|upsert)\(/m.test(usage.slice(0, 400)),
        `${file} inserts into public.orders; only a definer RPC may create one`)
    }
  })

  test('the PI screens send no order number to the database, ever', () => {
    for (const file of files.filter(f => f.includes('orders/drafts') || f.includes('orders/import'))) {
      const source = now(file)
      assert.ok(!/p_display_number|p_order_number|display_number:/.test(source), `${file}`)
    }
  })
})

// ── No payment writes ─────────────────────────────────────────────────────────

describe('this phase records no payment of any kind', () => {
  test('the PI screens touch no Finance or payment table', () => {
    for (const file of [DETAIL_PAGE, 'src/app/orders/drafts/page.tsx']) {
      const tables = [...now(file).matchAll(/\.from\('([^']+)'\)/g)].map(m => m[1])
      for (const table of tables) {
        assert.ok(!/payment|finance/i.test(table), `${file} reads ${table}`)
      }
    }
  })

  test('the only new RPCs are the two this phase adds', () => {
    const source = now(DETAIL_PAGE)
    const rpcs = [...source.matchAll(/\.rpc\('([^']+)'/g)].map(m => m[1])
    for (const name of rpcs) {
      assert.ok(!/payment|receipt|reconcil/i.test(name), `${name} moves money`)
    }
    // ONE DOOR NOW, NOT TWO. This phase added verify_pi_finance_check and
    // approve_order_submission; 20261226000000 removed the PI-level finance
    // sign-off, so the first has no caller on this screen any more. The
    // function is still in the database, still granted, and still holds every
    // verification it recorded — it simply gates nothing.
    assert.ok(!rpcs.includes('verify_pi_finance_check'))
    assert.ok(rpcs.includes('approve_order_submission'))
  })

  test('final approval happens through the new RPC and nothing else', () => {
    // One door, named once, on one screen. If a second screen ever grows an
    // approval it must be a deliberate, visible change here first.
    const callers: string[] = []
    for (const file of readdirSync('src/app', { recursive: true, withFileTypes: true }) as unknown as {
      name: string; parentPath?: string; path?: string; isFile(): boolean
    }[]) {
      if (!file.isFile() || !/\.tsx?$/.test(file.name) || /\.test\./.test(file.name)) continue
      const path = join(file.parentPath ?? file.path ?? 'src/app', file.name).split(sep).join('/')
      if (now(path).includes("rpc('approve_order_submission'")) callers.push(path)
    }
    assert.deepEqual(callers, [DETAIL_PAGE])
  })
})
