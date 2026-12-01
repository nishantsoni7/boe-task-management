/**
 * What the Modules launcher shows, and what happens when you activate a tile.
 *
 * The page is a row of up to four big blocks and a compact "All modules" grid, with the For
 * you panel beside them (attentionPanel.test.ts). A tile is AN ICON, THE MODULE NAME AND ITS
 * COUNT IN WORDS, plus a decorative arrow on a big block. Never a
 * description, at any width: that
 * furniture used to cost a phone most of the card to restate what the icon, the
 * name and the count had already said.
 *
 * These read the SOURCE rather than render it. The repository has no DOM test
 * harness for a client page of this size, and the facts worth pinning here are
 * structural: which elements exist, which stylesheet rules survive, and that
 * exactly one element carries the navigation handler. A renderer would not tell
 * us any of them more reliably, and a CSS rule it cannot apply it cannot check.
 *
 * Run:
 *   npx tsx --test src/app/modules/moduleCardSurface.test.ts
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { applyPersonalModuleOrder, DEFAULT_BIG_MODULE_KEYS, moduleCardPressProps } from '@/lib/modules/moduleOrder'

const ROOT = process.cwd()
// \r is stripped on read. A rebase or a fresh clone under core.autocrlf can
// hand these files back with CRLF endings, and every multi-line assertion below
// would then look for a substring that is really there.
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8').replace(/\r/g, '')

const PAGE = read('src/app/modules/page.tsx')
const CSS = read('src/app/modules/modules.module.css')
/** The Edit order controls, whose labels this suite checks but does not own. */
const CONTROLS_SRC = read('src/app/modules/ModuleOrderControls.tsx')

/**
 * The body of the FIRST rule named `selector`, wherever it appears.
 *
 * Deliberately not "everything before the first @media": the grid's column
 * steps are min-width queries that now sit between `.grid` and `.card`, so a
 * slice like that would cut the card out of the file. Every base rule is still
 * declared before any block that overrides it, so the first match is the
 * unconditional one.
 */
function baseRule(selector: string): string {
  const at = CSS.indexOf(`${selector} {`)
  assert.notEqual(at, -1, `${selector} must still exist`)
  return CSS.slice(at, CSS.indexOf('}', at))
}

/** The base `.card` rule, so a match in `.cardEditing` cannot pass for it. */
const DESKTOP_CARD = baseRule('.card')

/** Just the ModuleCard component, so a match elsewhere on the page cannot pass. */
const CARD = (() => {
  const start = PAGE.indexOf('function ModuleCard(')
  assert.notEqual(start, -1, 'ModuleCard must still exist')
  const end = PAGE.indexOf('\nfunction ', start + 1)
  return PAGE.slice(start, end === -1 ? undefined : end)
})()

describe('a card shows the module name and nothing else', () => {
  test('the name is rendered', () => {
    assert.ok(CARD.includes('{mod.title}'), 'the module name is the card')
  })

  test('NO DESCRIPTION IS RENDERED, at any width', () => {
    assert.equal(CARD.includes('{mod.description}'), false,
      'the description must not reach the card')
    assert.equal(CARD.includes('styles.description'), false,
      'and no element may carry the description class')
    // Removed from the MARKUP, not hidden by a rule. A display: none would keep
    // the text in the file and leave a class whose absence is what this suite
    // is really asserting; there is no rule left to unwind at a breakpoint.
    assert.equal(/\.description\b/.test(CSS), false,
      'the stylesheet keeps no .description rule to hide or unhide')
  })

  test('NO "Open" OR "View" FOOTER TEXT IS RENDERED', () => {
    assert.equal(/>\s*Open\b/.test(CARD), false, '"Open" must not appear on a card')
    assert.equal(/>\s*View\b/.test(CARD), false, '"View" must not appear on a card')
    assert.equal(CARD.includes('styles.footer'), false, 'the footer element is gone')
    assert.equal(/\.footer\b/.test(CSS), false, 'and so is every .footer rule')
  })

  test('the description text itself is still DATA, so the registry keeps matching', () => {
    // ModuleDef.description stays on the definitions: the registered module
    // descriptions are asserted against permission_modules and the migrations
    // elsewhere (see src/lib/permissions/imageEditor.test.ts). This change is
    // about what the CARD draws, not about deleting the registry's copy.
    assert.ok(PAGE.includes('description: string'), 'ModuleDef keeps the field')
    assert.ok(PAGE.includes("description: 'Create, assign, and track tasks across your team.'"))
  })
})

// THE COUNT IS A CHIP, DRAWN ONLY WHEN IT IS ABOVE ZERO (owner, 2026-11-23, then
// "quiet tiles" the same evening). The red number on the icon of a small tile is
// gone: the chip says the same thing, in both sizes, at every width (see "a tile
// says its count only when there is one" below).
describe('the notification count is a chip, not a badge on the icon', () => {
  test('a positive count draws the chip and a zero or missing one does not', () => {
    assert.ok(CARD.includes('const hasNotif = (mod.notificationCount ?? 0) > 0'))
    assert.ok(CARD.includes('{!editing && hasNotif && ('))
    assert.ok(CARD.includes(styleClass('chip')))
    assert.ok(CARD.includes("{count! > 99 ? '99+' : count}"), '99+ cap is unchanged')
  })

  test('the old "N notifications" footer stays gone', () => {
    assert.equal(CARD.includes("'No notifications'"), false)
    assert.equal(/notification(s)?\`/.test(CARD), false,
      'the "3 notifications" line went with the footer')
  })

  test('there is no badge on the icon any more', () => {
    assert.equal(CARD.includes(styleClass('badge')), false, 'the markup draws no badge')
    assert.equal(/\.badge\b/.test(stripCss(CSS)), false, 'and the stylesheet keeps no .badge rule')
  })
})

// ── The root's interactive props ─────────────────────────────────────────────
//
// THESE ASSERTIONS NOW EXECUTE RATHER THAN PATTERN-MATCH, and that is the only
// thing about them that changed.
//
// `role`, `tabIndex` and the key handler used to be written inline on the card
// root and were checked by looking for their text in this file. The personal
// card-order work moved them into moduleCardPressProps (src/lib/modules/
// moduleOrder.ts), because the launcher now has a second mode — while somebody
// is rearranging the grid, a card is NOT a button — and "what makes a card a
// button" became a decision worth running rather than reading.
//
// The header above says these read the source because the repository has no DOM
// harness for a page this size. That reason does not apply to a pure function:
// it can simply be called. So every promise the inline version made is made
// here, of the real props the card spreads, plus the one the second mode adds.
describe('the WHOLE card is one control', () => {
  test('the card root spreads the press props, and adds no handler of its own', () => {
    assert.ok(CARD.includes('const press = moduleCardPressProps(onClick)'),
      'the card must take its interactive props from the one helper')
    assert.ok(CARD.includes('{...press}'), 'and spread them on the root')

    // A SECOND NAVIGATION onClick would be a duplicate handler. The helper
    // supplies the only one. The single onClick the card declares itself is the
    // "Make big" switch, which exists only while arranging (when the card is not a
    // button at all) and navigates nowhere.
    const handlers = CARD.match(/onClick=/g) ?? []
    assert.equal(handlers.length, 1,
      'a second onClick would be a duplicate navigation handler')
    assert.ok(CARD.includes('onClick={bigToggle.onToggle}'), 'and the one there is the Make big switch')
    assert.ok(CARD.includes('{editing && bigToggle && ('), 'drawn only while arranging')

    // It is on the ROOT: the spread sits on the first element of the returned
    // tree, before the icon wrapper. Everything inside it — the icon, the badge,
    // the name and the empty space around them — therefore activates it.
    assert.ok(CARD.indexOf('{...press}') < CARD.indexOf(styleClass('iconWrap')))
  })

  test('exactly one element carries the navigation handler, and it is that root', () => {
    const press = moduleCardPressProps(() => {})
    assert.equal(typeof press.onClick, 'function')
    // The helper returns a flat set of props for one element. There is no
    // nesting it could distribute a second handler into.
    assert.deepEqual(Object.keys(press).sort(), ['onClick', 'onKeyDown', 'role', 'tabIndex'])
  })

  test('there is no nested link or button inside the card', () => {
    // Comments stripped first: the keyboard handler is explained in prose that
    // names <button>, and that sentence is not an element.
    const markup = CARD.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
    assert.equal(/<a\b/.test(markup), false, 'no anchor may nest inside a role="button"')
    // The one <button> is the Make big switch, drawn only while arranging, when
    // the card is not a role="button" (see the handle note below).
    assert.equal((markup.match(/<button\b/g) ?? []).length, 1, 'and no nested button but the Make big switch')
    assert.ok(markup.indexOf('{editing && bigToggle && (') > -1
      && markup.indexOf('{editing && bigToggle && (') < markup.indexOf('<button'),
    'which sits inside the arranging-only branch')
    assert.equal(/<Link\b/.test(markup), false, 'and no next/link')
    const roles = markup.match(/role="/g) ?? []
    assert.equal(roles.length, 0, 'the only role comes from the press props')

    // The drag handle IS a <button>, and it is why this still holds: it is
    // rendered only while the card is NOT a button (the props above are all
    // undefined then), so a control never nests inside a role="button".
    assert.ok(CARD.includes('{handle}'), 'the handle is injected, not declared here')
    assert.equal(moduleCardPressProps(null).role, undefined,
      'a card showing a handle must not also be announced as a button')
  })

  test('the card fills its grid cell, so the empty area is clickable too', () => {
    // The card IS the grid item — the handler is on the element the grid sizes,
    // so there is no inner wrapper that could leave a dead margin around it.
    assert.ok(/\.card\s*\{[^}]*cursor:\s*pointer/.test(CSS))
    assert.ok(/\.card\s*\{[^}]*min-height:/.test(CSS),
      'a min-height gives the empty area real size to be clicked in')
  })
})

describe('keyboard accessibility', () => {
  test('the card is focusable and announced as a button', () => {
    const press = moduleCardPressProps(() => {})
    assert.equal(press.role, 'button')
    assert.equal(press.tabIndex, 0)
  })

  test('BOTH Enter and Space activate it', () => {
    for (const key of ['Enter', ' ']) {
      let opened = 0
      const press = moduleCardPressProps(() => { opened += 1 })
      press.onKeyDown?.({ key, preventDefault: () => {} })
      assert.equal(opened, 1,
        `role="button" promises both, as a native <button> gives both — ${JSON.stringify(key)} did not activate`)
    }
  })

  test('Space does not also scroll the page', () => {
    // Space is the browser's page-scroll key. Without preventDefault, activating
    // a focused card would open the module AND scroll the launcher behind it —
    // and the default must be cancelled BEFORE navigating.
    for (const key of ['Enter', ' ']) {
      const events: string[] = []
      const press = moduleCardPressProps(() => events.push('navigate'))
      press.onKeyDown?.({ key, preventDefault: () => events.push('preventDefault') })
      assert.deepEqual(events, ['preventDefault', 'navigate'],
        `${JSON.stringify(key)}: the default is cancelled before navigating`)
    }
  })

  test('and no other key is swallowed', () => {
    for (const key of ['ArrowDown', 'Tab', 'Escape', 'a']) {
      const events: string[] = []
      const press = moduleCardPressProps(() => events.push('navigate'))
      press.onKeyDown?.({ key, preventDefault: () => events.push('preventDefault') })
      assert.deepEqual(events, [], `${key} belongs to the page`)
    }
  })

  test('while the grid is being rearranged the card is not a button at all', () => {
    // The second mode, and the reason these moved out of the JSX. Not a handler
    // that declines to navigate — no handler, no role, nothing focusable.
    assert.deepEqual(moduleCardPressProps(null), {
      onClick: undefined, role: undefined, tabIndex: undefined, onKeyDown: undefined,
    })
  })
})

describe('a long module name arrives whole', () => {
  test('nothing clamps or ellipsises the title, at any width', () => {
    // "Performance Management" and "Attendance & Payroll" wrap to two lines in
    // a half-width phone column. The name is the only text left on the card, so
    // a clipped one is the single thing that could still leave a card unreadable.
    assert.equal(/-webkit-line-clamp/.test(CSS), false, 'no clamp survives anywhere')
    assert.equal(/text-overflow:\s*ellipsis/.test(CSS), false)
    assert.equal(/\boverflow:\s*hidden/.test(CSS), false)
    assert.ok(/\.title\s*\{[^}]*overflow-wrap:\s*break-word/.test(CSS),
      'a name wraps at its spaces; one unbroken word wider than its own tile splits inside the tile, not out of it')
    // "Attendanc / e & Payroll" (owner screenshot, 2026-11-28) came from "anywhere" on a 75px name column.
    assert.equal(/overflow-wrap:\s*anywhere|word-break:\s*break-all|word-break:\s*break-word/.test(stripCss(CSS)), false,
      'no rule lets a word break in the middle just because its column is narrow')
  })

  test('every min-height is a floor and never a ceiling', () => {
    assert.equal(/max-height/.test(CSS), false,
      'a max-height would cut the card a wrapped name just grew')
    const floors = CSS.match(/min-height:\s*(\d+)px/g) ?? []
    assert.ok(floors.length >= 2, 'the base card and the phone card each have one')
  })

  test('the launcher still reserves a real title for Attendance, and the retired Performance card stays gone', () => {
    assert.ok(PAGE.includes('Attendance'))
    // Retired by the owner on 2026-11-13: the BOE Scoreboard replaced it (dossier 31).
    assert.equal(PAGE.includes("title: 'Performance Management'"), false)
    assert.equal(PAGE.includes("canOpenModule('performance')"), false)
  })
})

// ── Two tile sizes, one component ────────────────────────────────────────────
//
// The Essentials tile is the larger one; every other module is a compact tile.
// Both are ModuleCard, so every behaviour pinned above applies to both. These
// pin the SHAPE, not exact pixels: a particular number is a design call and
// changing one should not fail a suite.
describe('the tile: icon, name, and an arrow on Essentials', () => {
  test('both sizes are one component, chosen by a variant', () => {
    assert.match(CARD, /variant: 'essential' \| 'compact'/)
    assert.ok(CARD.includes(styleClass('cardEssential')))
    assert.ok(CARD.includes(styleClass('cardCompact')))
    assert.equal((PAGE.match(/function ModuleCard\(/g) ?? []).length, 1,
      'there is no second card component to keep in step')
  })

  test('the icon leads the name, on one row, a short gap apart', () => {
    assert.match(baseRule('.cardBody'), /flex-direction:\s*row/)
    assert.match(baseRule('.cardBody'), /align-items:\s*center/)
    const gap = baseRule('.cardBody').match(/\bgap:\s*(\d+)px/)
    assert.ok(gap && Number(gap[1]) <= 24, 'icon and name sit a short, fixed gap apart')
    const icon = CARD.indexOf(styleClass('iconWrap'))
    const title = CARD.indexOf(styleClass('titleWrap'))
    assert.ok(icon > -1 && title > icon, 'the icon leads')
  })

  test('no number label is drawn on a tile', () => {
    assert.equal(CARD.includes('cardNumber'), false)
    assert.equal(/\.cardNumber\b/.test(CSS), false)
  })

  test('THE ARROW IS DECORATION, and is not drawn in edit mode', () => {
    assert.match(CARD, /\{variant === 'essential' && !editing && \(\s*<ArrowUpRight className=\{styles\.cardArrow\} aria-hidden="true"/,
      'Essentials only, aria-hidden, and only while the tile opens something')
    assert.match(baseRule('.cardArrow'), /pointer-events:\s*none/,
      'it never intercepts the click meant for the tile')
    // It is the lucide component, not hand-drawn artwork.
    assert.equal(/<svg\b/.test(stripJs(CARD)), false,
      'the tile draws no artwork of its own besides the module icon it is given')
  })

  test('"Open" and "View" never come back as words', () => {
    assert.equal(/\bOpen\b/.test(stripJs(CARD)), false)
    assert.equal(/\bView\b/.test(stripJs(CARD)), false)
  })

  test('the Essentials tile is the larger one', () => {
    const at = CSS.indexOf('@container (min-width: 720px) {\n  .cardEssential {')
    assert.notEqual(at, -1, 'the wide Essentials rule exists')
    const wide = CSS.slice(at, CSS.indexOf('}', at))
    const floor = wide.match(/min-height:\s*(\d+)px/)
    const compact = DESKTOP_CARD.match(/min-height:\s*(\d+)px/)
    assert.ok(floor && compact && Number(floor[1]) > Number(compact[1]),
      'a featured tile stands taller than a compact one')
    assert.match(baseRule('.cardEssential .iconBox'), /width:\s*4\d+px/,
      'and carries a boxed icon')
  })

  test('the icon is not squeezed by a long name', () => {
    for (const rule of ['iconWrap', 'iconBox']) {
      assert.match(baseRule(`.${rule}`), /flex-shrink:\s*0/,
        `.${rule} must not shrink when "Performance Management" wraps`)
    }
  })

  test('the name takes the rest of the row and may wrap', () => {
    assert.ok(/\.titleWrap\s*\{[^}]*flex:\s*1 1 auto/.test(CSS))
    assert.ok(/\.titleWrap\s*\{[^}]*min-width:\s*0/.test(CSS))
  })

  test('a phone list row keeps the icon BESIDE the name, at full size', () => {
    // The phone list is one row per module: icon chip, name, chevron. The icon
    // is never stacked over a shrunken name. (The Essentials tiles ARE stacked,
    // and live in their own container block.)
    assert.notEqual(PHONE_LIST, '', 'the 479px list block exists')
    assert.equal(/\.cardCompact \.cardBody\s*\{[^}]*flex-direction:\s*column/.test(PHONE_LIST), false,
      'no stacked compact row')
    const size = PHONE_LIST.match(/\.cardCompact \.title\s*\{[^}]*font-size:\s*([\d.]+)px/)
    assert.ok(size && Number(size[1]) >= 14, 'the name is not shrunk to fit')
  })

  test('the count sits under the name in BOTH tile sizes', () => {
    const title = CARD.indexOf(styleClass('titleWrap'))
    const status = CARD.indexOf(styleClass('status'))
    assert.ok(title > -1 && status > title, 'the status row is inside the name block, after the name')
    assert.equal(/variant === 'essential' && !editing && \(\s*<div className=\{styles\.status\}/.test(CARD), false,
      'it is not an Essentials-only line any more')
  })
})

// ── The phone ────────────────────────────────────────────────────────────────
describe('a phone gets two by two big blocks and a grouped list of modules', () => {
  test('big blocks are two by two from 720px of launcher width, and four across from 1040px', () => {
    assert.match(baseRule('.essentialsGrid'), /grid-template-columns:\s*minmax\(0, 1fr\)/)
    const two = CSS.indexOf('@container (min-width: 720px)')
    assert.match(CSS.slice(two, CSS.indexOf('}', two)),
      /\.essentialsGrid\s*\{[^}]*repeat\(2, minmax\(0, 1fr\)\)/)
    const four = CSS.indexOf('@container (min-width: 1040px)')
    assert.notEqual(four, -1, 'the four-across step exists')
    assert.match(CSS.slice(four, CSS.indexOf('}', four)),
      /\.essentialsGrid\s*\{[^}]*repeat\(4, minmax\(0, 1fr\)\)/)
  })

  test('every tile is a comfortable tap target', () => {
    const essential = baseRule('.cardEssential').match(/min-height:\s*(\d+)px/)
    assert.ok(essential && Number(essential[1]) >= 64,
      `a phone Essentials row must stay tappable — found ${essential?.[1]}px`)
    // 64px is far above the 24px WCAG 2.2 minimum target and above the 48px a
    // phone list row keeps below. The tile used to be 88px; it is 68px since
    // the A+ refinement, so the launcher shows more of itself on a laptop.
    const compact = DESKTOP_CARD.match(/min-height:\s*(\d+)px/)
    assert.ok(compact && Number(compact[1]) >= 64,
      `a compact tile must stay tappable — found ${compact?.[1]}px`)
  })

  test('one compact column until the launcher is 480px wide', () => {
    assert.match(baseRule('.grid'), /grid-template-columns:\s*minmax\(0, 1fr\)/)
    const row = PHONE_LIST.match(/\.grid > \.cardCompact\s*\{[^}]*min-height:\s*(\d+)px/)
    assert.ok(row && Number(row[1]) >= 48, 'a list row is still a tap target of at least 48px')
  })

  test('the compact phone rows are ONE grouped surface with hairline dividers', () => {
    assert.match(PHONE_LIST, /\.grid\s*\{[^}]*background:\s*#fff[^}]*border:\s*1px solid #E4DED7[^}]*border-radius:\s*14px/)
    assert.match(PHONE_LIST, /\.grid > \.cardCompact\s*\{[^}]*border:\s*0;[^}]*border-top:\s*1px solid/)
    assert.match(PHONE_LIST, /\.grid > \.cardCompact:first-child\s*\{[^}]*border-top:\s*0/)
  })

  test('the chevron is phone-only decoration, hidden at every other size', () => {
    assert.match(baseRule('.cardChevron'), /display:\s*none/)
    assert.match(PHONE_LIST, /\.cardChevron\s*\{[^}]*display:\s*block/)
    assert.match(CARD, /variant === 'compact' && !editing && \(\s*<ChevronRight className=\{styles\.cardChevron\} aria-hidden="true"/)
  })

  test('big blocks are icon-over-name tiles, two by two, on a phone', () => {
    assert.notEqual(PHONE_ESSENTIALS, '', 'the 719px big-block block exists')
    assert.match(PHONE_ESSENTIALS, /\.essentialsGrid\s*\{[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/,
      'a fixed two columns, so one to four blocks keep the same tile and a lone one does not stretch')
    assert.match(PHONE_ESSENTIALS, /\.cardEssential \.cardBody\s*\{[^}]*flex-direction:\s*column/)
    const tile = PHONE_ESSENTIALS.match(/\.cardEssential\s*\{[^}]*min-height:\s*(\d+)px/)
    assert.ok(tile && Number(tile[1]) >= 88, 'an Essentials tile is a generous tap target')
    assert.match(PHONE_ESSENTIALS, /\.cardArrow\s*\{\s*display:\s*none/)
  })

  test('arranging keeps the dashed edge and the lifted card inside the list', () => {
    assert.match(PHONE_LIST, /\.grid > \.cardEditing\s*\{[^}]*border-top-style:\s*dashed/)
    assert.match(PHONE_LIST, /\.grid > \.cardDragging[^{]*\{[^}]*border:\s*1px solid #303536/)
  })

  test('there is no hover lift on a touch screen', () => {
    const at = CSS.indexOf('@media (max-width: 767px)')
    assert.notEqual(at, -1)
    assert.match(CSS.slice(at), /\.card:hover\s*\{[^}]*transform:\s*none/)
  })
})

describe('nothing else about the launcher moved', () => {
  test('the module set, its order and its routes are untouched', () => {
    for (const key of [
      'task_management', 'sample_tracking', 'showroom_qr', 'assets_access',
      'employee_records', 'finance', 'meetings', 'orders',
      'image_editor', 'exhibition_leads',
    ]) {
      assert.ok(PAGE.includes(`canOpenModule('${key}')`), `${key} is still gated`)
    }
  })

  test('the parent gate still decides whether a card exists at all', () => {
    assert.ok(PAGE.includes('canAccessManagementModule'),
      'permissions are unchanged — this work never touched the gate')
  })
})

// ── The header, and the latest announcement in the For you panel ─────────────
//
// The app header keeps the page title, the announcements bell and Edit order.
// There is no greeting block at any width. The newest unread announcement is
// the first item of the For you panel beside the tiles (owner, 2026-10-29), so
// the tiles always start directly under the header.
//
// These read the LAYOUT and the panel as well as the page, because the header
// is something this page supplies rather than draws.
describe('the header, and the latest announcement in the For you panel', () => {
  const LAYOUT = read('src/components/layout/BoeOsLayout.tsx')
  const PANEL = read('src/app/modules/AttentionPanel.tsx')

  /** The props the launcher hands the shell. */
  const LAYOUT_CALL = (() => {
    const at = PAGE.indexOf('<BoeOsLayout')
    assert.notEqual(at, -1, 'the launcher still renders the shell')
    return PAGE.slice(at, PAGE.indexOf('>\n', at))
  })()

  /** The panel's AnnouncementCard component. */
  const LATEST = (() => {
    const at = PANEL.indexOf('function AnnouncementCard(')
    assert.notEqual(at, -1, 'AnnouncementCard exists')
    const end = PANEL.indexOf('\n// ── One handover waiting', at)
    return PANEL.slice(at, end === -1 ? undefined : end)
  })()

  test('MODULES IS STILL THE PAGE’S ONLY h1, in the shell', () => {
    assert.match(LAYOUT_CALL, /title="Modules"/)
    assert.match(LAYOUT, /<h1 className="boe-page-title"[^>]*>\{title\}<\/h1>/)
    assert.equal((PAGE.match(/<h1\b/g) ?? []).length, 0)
    assert.equal(LAYOUT_CALL.includes('subtitle='), false, 'no supporting line in the header either')
  })

  test('THERE IS NO GREETING BLOCK, at any width — markup and styles both', () => {
    const code = stripJs(PAGE)
    for (const gone of ['Your BOE workspace', 'Good morning', 'Good afternoon', 'Good evening', 'Choose a module', 'greetingFor', 'firstName']) {
      assert.equal(code.includes(gone), false, `${gone} must not be on the page`)
    }
    for (const cls of ['welcome', 'welcomeSolo', 'greeting', 'greetingTitle', 'greetingLead']) {
      assert.equal(new RegExp(`\\.${cls}\\b`).test(stripCss(CSS)), false, `.${cls} must be deleted`)
    }
  })

  test('THE TILES START UNDER THE HEADER — no announcement row above them', () => {
    for (const gone of ['LatestAnnouncement', 'announcementRow', 'No announcements right now']) {
      assert.equal(PAGE.includes(gone), false, `${gone} is gone from the page`)
    }
    assert.equal(/\.announcement|\.eyebrow/.test(stripCss(CSS)), false, 'and its styles from the tiles')
  })

  test('THE PANEL SHOWS THE NEWEST ANNOUNCEMENT ONLY WHILE IT IS UNREAD', () => {
    // The first row of the page's own list; not while previewing somebody else.
    assert.match(PAGE, /latestAnnouncement: showAnnouncements \? myAnnouncements\[0\] \?\? null : null,/)
    // Unread, and not hidden by the panel's Clear all.
    assert.match(PANEL, /latestAnnouncement && !latestAnnouncement\.read_at\s*&& shown\(itemKeys\.announcement\(latestAnnouncement\.id\)\) \? latestAnnouncement : null/)
  })

  test('THE ANNOUNCEMENT REUSES THE ANNOUNCEMENTS MODULE — no second query', () => {
    assert.match(PAGE, /useMyAnnouncements\(userId, showAnnouncements\)/)
    for (const forbidden of ['rpc(', '.from(', 'fetch(', 'useQuery', 'createClient', '.sort(', 'starts_on', 'created_at']) {
      assert.equal(stripJs(LATEST).includes(forbidden), false,
        `AnnouncementCard must not ${forbidden} — my_announcements() already decides access and order`)
    }
  })

  test('it links to that announcement, which is where it is marked read', () => {
    assert.match(LATEST, /href=\{`\/announcements\/\$\{latest\.id\}`\}/)
    assert.match(LATEST, /\{latest\.title\}/)
    assert.equal(/ACETECH/i.test(PAGE), false)
  })

  test('reading the launcher acknowledges nothing, and the old banner is not back', () => {
    for (const src of [PAGE, PANEL]) {
      assert.equal(src.includes('useAcknowledgeAnnouncement'), false)
      assert.equal(src.includes('acknowledge_announcement'), false)
      assert.equal(src.includes('<AnnouncementBanner'), false)
    }
    // The bell and the Announcements navigation stay.
    assert.match(PAGE, /\{showBell && <AnnouncementBell announcements=\{myAnnouncements\} \/>\}/)
    assert.match(LAYOUT, /label="Announcements"/)
  })

  test('SPACE ONLY BETWEEN BLOCKS, so nothing leaves a gap under the header', () => {
    assert.match(baseRule('.section'), /margin-top:\s*0/)
    assert.match(CSS, /\.section \+ \.section\s*\{\s*margin-top:\s*\d+px;/)
  })

  test('section titles are plain headings — no uppercase tracking, no rules', () => {
    const title = baseRule('.sectionTitle')
    assert.equal(/text-transform:\s*uppercase/.test(title), false)
    assert.equal(/letter-spacing:\s*0\.\d+em/.test(title), false)
    assert.equal(/\.sectionTitle::(before|after)/.test(stripCss(CSS)), false)
  })

  test('Edit order, the bell and Quick Add Expense are still offered', () => {
    assert.match(LAYOUT_CALL, /headerActions=\{showBell \|\| canEditOrder \? \(/)
    assert.match(LAYOUT_CALL, /\{canEditOrder && <ModuleOrderBar/)
    assert.match(LAYOUT_CALL, /<AnnouncementBell/)
    assert.ok(CONTROLS_SRC.includes('Edit order'))
    assert.match(LAYOUT_CALL, /quickActions=\{quickActions\}/)
    assert.ok(PAGE.includes('{!editingOrder && <QuickActionList actions={quickActions} variant="page" />}'))
  })

  test('BOE One is still the sidebar brand, untouched', () => {
    assert.match(LAYOUT, /boe-sidebar-brand-name">BOE One</)
    assert.match(LAYOUT, /boe-sidebar-brand-sub">Best of Exports</)
  })
})

// ── A white page ─────────────────────────────────────────────────────────────
describe('a neutral canvas under white surfaces, with red only in small accents', () => {
  test('the canvas is #F7F5F1 and the header is white — scoped to this page', () => {
    assert.match(CSS, /:global\(\.boe-app-shell\):has\(\.launcher\)\s*\{\s*background:\s*#F7F5F1;/)
    assert.match(CSS, /:global\(\.boe-main-content\):has\(\.launcher\) :global\(\.boe-page-header\)\s*\{\s*background:\s*#FFFFFF;/)
  })

  test('every tile stays white, with neutral borders', () => {
    assert.match(DESKTOP_CARD, /background:\s*#fff/i)
    assert.match(DESKTOP_CARD, /border:\s*1px solid #E4DED7/i)
  })

  test('the sidebar is not restyled here', () => {
    assert.equal(/boe-sidebar/.test(stripCss(CSS)), false)
  })

  test('NO BEIGE, NO PINK: none of the earlier tints survive', () => {
    for (const tint of ['#F9F8F6', '#FBEAEA', '#F7F5F2', '#FBFBFA', '#F0D2D2', '#FCEFEE', '#F8F7F4']) {
      assert.equal(stripCss(CSS).toUpperCase().includes(tint), false, `${tint} must be gone`)
    }
  })

  test('A TILE WITH UNREAD NOTIFICATIONS IS NOT TINTED — the badge says it', () => {
    assert.equal(PAGE.includes('cardAttention'), false)
    assert.equal(CSS.includes('cardAttention'), false)
  })
})

// ── Essentials and More to explore ───────────────────────────────────────────
describe('two sections, drawn from one gated list', () => {
  test('until somebody chooses, the big blocks are Task, Order, Finance and Sales, topped up to four', () => {
    assert.deepEqual([...DEFAULT_BIG_MODULE_KEYS], ['tasks', 'orders', 'finance', 'sales'])
    assert.equal(PAGE.includes('ESSENTIAL_MODULE_KEYS'), false, 'the fixed list is gone')
    assert.ok(PAGE.includes('const defaultBigKeys = defaultBigModuleKeys(canonicalModules)'), 'the default is filled from the canonical list')
    assert.ok(PAGE.includes('?? defaultBigKeys'), 'the default applies when nothing is saved')
  })

  test('BOTH SECTIONS COME OUT OF THE RENDERED LIST — neither can admit a card', () => {
    assert.match(PAGE, /const \{ big: essentialModules, rest: moreModules \} = splitBigModules\(\s*modules,\s*orderEdit\.workingBig \?\? savedBigKeys,\s*\)/)
  })

  test('the big blocks follow the saved choice, and the default while previewing somebody else', () => {
    assert.ok(PAGE.includes('const savedBigKeys = (viewMode ? null : savedPreference.big) ?? defaultBigKeys'))
  })

  test('a section with no cards is not drawn at all', () => {
    assert.ok(PAGE.includes('{!editingOrder && essentialModules.length > 0 && ('))
    assert.ok(PAGE.includes('{!editingOrder && moreModules.length > 0 && ('))
  })

  test('the default order reads Task, Order, Finance', () => {
    const at = (key: string) => PAGE.indexOf(`canOpenModule('${key}') ? [{`)
    assert.ok(at('task_management') < at('orders') && at('orders') < at('finance'))
  })

  test('A SAVED ORDER BEATS THE NEW DEFAULT — the default only fills gaps', () => {
    // Order Management moved ahead of Finance in the default sequence. Somebody
    // who saved Task, Finance, Order on main keeps exactly that; the default
    // only places modules their saved list does not name.
    const canonical = ['tasks', 'orders', 'finance', 'samples'].map(key => ({ key }))
    const saved = ['finance', 'samples', 'tasks', 'orders']
    assert.deepEqual(applyPersonalModuleOrder(canonical, saved).map(m => m.key), saved)
    assert.deepEqual(
      applyPersonalModuleOrder(canonical, ['samples', 'finance']).map(m => m.key),
      ['samples', 'finance', 'tasks', 'orders'],
      'unnamed modules follow, in the default order')
  })

  test('EDIT ORDER STILL ARRANGES THE WHOLE LIST, as it did on main', () => {
    // Arrow keys and drags use the original actions over the full list: no
    // section guard, so any card can move to any position.
    assert.ok(PAGE.includes("onMove={(key, delta) => dispatchOrderEdit({ type: 'move', key, delta })}"))
    assert.ok(PAGE.includes("onMoveToSlotOf: (key, targetKey) => dispatchOrderEdit({ type: 'moveToSlotOf', key, targetKey }),"))
    assert.equal(/isEssential\(key\) !== isEssential\(targetKey\)/.test(PAGE), false,
      'no rule stops a card crossing between sections')
    assert.equal(PAGE.includes('moveWithinSection'), false)
  })

  test('while arranging, every card is drawn in one grid, in stored order', () => {
    assert.ok(PAGE.includes("{modules.map((mod, index) => renderCard(mod, 'compact', index + 1))}"))
    assert.ok(PAGE.includes('{!editingOrder && essentialModules.length > 0 && ('))
    assert.ok(PAGE.includes('{!editingOrder && moreModules.length > 0 && ('))
    assert.ok(PAGE.includes('className={styles.arrangeNote}'),
      'and a note says how the sections read the result')
  })

  test('a handle announces its place in the whole list', () => {
    assert.ok(PAGE.includes('position={position}'))
    assert.ok(PAGE.includes('total={modules.length}'))
  })
})

// ── Colour, state and the page's own surface ─────────────────────────────────
describe('one restrained palette, and every state in the stylesheet', () => {
  test('NO PER-MODULE ACCENT and no inline style', () => {
    assert.equal(/\baccent\b/.test(stripJs(PAGE)), false)
    assert.equal(/style=\{/.test(stripJs(CARD)), false)
    assert.equal(CSS.includes('!important'), false)
  })

  test('BOE red marks the tile being pointed at — icon and arrow — and nothing at rest', () => {
    const icon = CSS.match(/\.card:hover \.iconBox,\s*\.card:focus-visible \.iconBox\s*\{([^}]*)\}/)
    assert.ok(icon)
    assert.match(icon[1], /color:\s*#B9472E/i)
    const arrow = CSS.match(/\.card:hover \.cardArrow,\s*\.card:focus-visible \.cardArrow\s*\{([^}]*)\}/)
    assert.ok(arrow)
    assert.match(arrow[1], /color:\s*#B9472E/i)
    assert.equal(/#B9472E/i.test(baseRule('.iconBox')), false, 'a resting icon is ink')
    assert.equal(/#B9472E/i.test(baseRule('.cardArrow')), false, 'a resting arrow is grey')
  })

  test('the card keeps no hover flag in React — :hover does that job', () => {
    assert.equal(/useState\(/.test(CARD), false)
    assert.equal(/onMouseEnter|onMouseLeave/.test(CARD), false)
  })

  test('HOVER AND FOCUS ARE ONE LANGUAGE', () => {
    assert.ok(/\.card:hover,\s*\.card:focus-visible\s*\{/.test(CSS))
    assert.ok(/\.card:focus-visible\s*\{[^}]*outline:\s*2px solid #303536/.test(CSS))
    assert.ok(/\.card:active\s*\{/.test(CSS))
  })

  test('the drag handle is still absolutely positioned, so it costs no layout', () => {
    assert.ok(/\.dragHandle\s*\{[^}]*position:\s*absolute/.test(CSS))
  })

  test('THE TYPEFACE AND SURFACE ARE SCOPED TO THIS PAGE', () => {
    assert.match(baseRule('.launcher'), /font-family:\s*var\(--font-inter\)/,
      'Inter, which the root layout already loads')
    // Every rule that reaches outside the module is anchored on this page's
    // own launcher, so no other screen can match it.
    for (const line of stripCss(CSS).split('\n').filter(l => l.startsWith(':global('))) {
      assert.match(line, /:has\(\.launcher\)/, `unscoped global rule: ${line}`)
    }
    const ROOT_LAYOUT = read('src/app/layout.tsx')
    assert.match(ROOT_LAYOUT, /variable: '--font-inter'/, 'Inter is loaded once, at the root')
  })
})

// ── The responsive contract ──────────────────────────────────────────────────
describe('the launcher sizes itself from the width it actually has', () => {
  test('COLUMNS COME FROM CONTAINER QUERIES, not the viewport', () => {
    assert.ok(/\.launcher\s*\{[^}]*container-type:\s*inline-size/.test(CSS))
    assert.equal(/@media \(min-width/.test(CSS), false)
  })

  test('THE COMPACT GRID FOLLOWS A MINIMUM TILE WIDTH, never a fixed column count', () => {
    const css = stripCss(CSS)
    const at = css.indexOf('@container (min-width: 480px) {\n  .grid {')
    assert.notEqual(at, -1, 'from 480px the plain .grid sets its columns')
    assert.match(css.slice(at, css.indexOf('\n}\n', at)),
      /grid-template-columns:\s*repeat\(auto-fill, minmax\(min\(100%, var\(--tile-min\)\), 1fr\)\)/,
      'as many columns as fit while every tile stays at least --tile-min wide')
    assert.match(css, /\.gridQuiet\s*\{\s*--tile-min:\s*224px;/, 'All modules: the room a ~16-letter name needs beside a count')
    assert.match(baseRule('.grid'), /--tile-min:\s*260px/, 'Arrange your modules: the same room plus the 60px handle gutter')
    // This is what put six across at a 1130px launcher and left a name 75px (owner, 2026-11-28).
    assert.equal(/\.(grid|gridQuiet)\s*\{[^}]*repeat\(\d/.test(css), false, 'no fixed column count survives on either grid')
    assert.equal(/repeat\(6, /.test(css), false, 'six across is gone')
    assert.equal(/\.gridQuiet\s*\{[^}]*grid-template-columns/.test(css), false,
      'the quiet surface only draws; its columns are the .grid rule')
  })

  test('THE PAGE ASKS FOR ONE 1400px CONTENT COLUMN', () => {
    const LAYOUT = read('src/components/layout/BoeOsLayout.tsx')
    assert.match(PAGE, /contentMaxWidth=\{1400\}/)
    assert.ok(LAYOUT.includes('boe-main-content-capped'))
  })

  test('a name always has room: at every launcher width from 480px to the 1400px column, with and without a count', () => {
    // The arithmetic of the rule above, from the stylesheet's own number. The quiet surface has
    // 10px padding and a 1px border each side, and 2px between tiles.
    const tileMin = Number(CSS.match(/\.gridQuiet\s*\{\s*--tile-min:\s*(\d+)px/)![1])
    const GAP = 2
    const SURFACE = 10 * 2 + 1 * 2
    const columns = (launcher: number) => Math.max(1, Math.floor((launcher - SURFACE + GAP) / (tileMin + GAP)))
    const tile = (launcher: number) => (launcher - SURFACE - (columns(launcher) - 1) * GAP) / columns(launcher)
    for (let launcher = 480; launcher <= 1400; launcher++) {
      assert.ok(tile(launcher) >= tileMin - 0.01, `at ${launcher}px a tile is only ${tile(launcher)}px`)
    }
    // The owner's launcher: a 1536px window with the For you panel docked leaves ~1130px.
    // It used to draw six 183px tiles; it draws four now, so 16 modules make four rows of four.
    assert.equal(columns(1130), 4)
    assert.equal(columns(700), 3, 'a tablet in portrait')
    assert.equal(columns(1400), 6, 'the widest column')

    // What a name has: 12 + 12 padding, a 38px icon, a 12px gap; beside a count, 8px and the 26px chip as well.
    const beside = (count: boolean) => tileMin - 24 - 38 - 12 - (count ? 8 + 26 : 0)
    const titles = [...PAGE.matchAll(/title: '([^']+)'/g)].map((m) => m[1])
    assert.ok(titles.length >= 16, 'the launcher module names are read from the page itself')
    const longestWord = Math.max(...titles.flatMap((t) => t.split(' ').map((w) => w.length)))
    const PX_PER_LETTER = 7.5 // a 14px Inter 500 name, a little generous
    assert.ok(longestWord * PX_PER_LETTER <= beside(true),
      `the longest word (${longestWord} letters) must fit beside a count in ${beside(true)}px`)
    assert.ok(Math.floor(beside(true) / PX_PER_LETTER) >= 15,
      'a future 15-letter single word still fits whole beside a count (the documented limit is about 16)')
  })

  test('nothing can push a tile wider than its column', () => {
    assert.ok(/\.title\s*\{[^}]*overflow-wrap:\s*break-word/.test(CSS))
    assert.ok(/\.titleWrap\s*\{[^}]*min-width:\s*0/.test(CSS))
    assert.match(baseRule('.cardBody'), /min-width:\s*0/)
  })
})

// ── Reorder, permissions and routes are somebody else's tests ────────────────
//
// This suite does not re-assert what moduleOrder.test.ts already proves. What it
// DOES pin is that the redesign left the launcher wired to that machinery — a
// presentation change that quietly dropped a prop would otherwise pass every
// other test in this file.
describe('the redesign did not unwire the launcher', () => {
  test('edit mode still reaches the same reducer, handle and save path', () => {
    for (const wiring of [
      '<ModuleOrderBar',
      '<ModuleDragHandle',
      'saveModuleOrder',
      'onClick={editingOrder ? null : () => router.push(mod.href)}',
    ]) {
      assert.ok(PAGE.includes(wiring), `${wiring} must survive the redesign`)
    }
  })

  test('a card still navigates to its own href, and none is hard-coded', () => {
    assert.ok(PAGE.includes('router.push(mod.href)'),
      'the destination comes from the module definition, as before')
  })

  test('reorder mode is the same card, visibly loosened', () => {
    // A dashed edge says "you are rearranging", on every card at every width,
    // and the handle takes the corner the tile leaves empty.
    assert.ok(/\.cardEditing\s*\{[^}]*border-style:\s*dashed/.test(CSS),
      'the card turns dashed')
    assert.ok(/\.dragHandle\s*\{[^}]*top:\s*\d+px;[^}]*right:\s*\d+px/.test(CSS),
      'the handle sits in the top-right corner')
    assert.equal(CSS.includes('.cardReorder'), false,
      'and no parallel card style was introduced to maintain alongside .card')
  })

  test('the phone Quick Add steps aside while the grid is being arranged', () => {
    assert.ok(PAGE.includes('{!editingOrder && <QuickActionList actions={quickActions} variant="page" />}'))
  })
})

// ── Light only ───────────────────────────────────────────────────────────────
describe('this page has no dark variant, and adds none', () => {
  test('the stylesheet declares no dark-mode block', () => {
    // The AT-RULE, not the phrase: the header comment says in prose that the
    // app has no prefers-color-scheme block anywhere, and a test that could not
    // tell those apart would forbid explaining the decision.
    assert.equal(/@media[^{]*prefers-color-scheme/.test(stripCss(CSS)), false,
      'the launcher is light-only, like the rest of the app')
    assert.equal(/data-theme/.test(stripCss(CSS)), false)
  })

  test('a compact tile is white with the neutral hairline', () => {
    assert.match(DESKTOP_CARD, /background:\s*#fff/i)
    assert.match(DESKTOP_CARD, /border:\s*1px solid #E4DED7/i)
  })

  test('reduced motion drops the movement and keeps the meaning', () => {
    const rm = CSS.slice(CSS.indexOf('@media (prefers-reduced-motion: reduce)'))
    assert.notEqual(rm, '', 'the block must exist')
    assert.ok(/transition:\s*none/.test(rm), 'nothing eases')
    assert.ok(/\.card:hover,\s*\.card:focus-visible\s*\{\s*transform:\s*none/.test(rm),
      'and the 2px lift — motion and nothing else — is dropped')
  })
})

// ── The A+ refinement: count in words, section count, Edit order, icons ──────
describe('a tile says its count only when there is one, at every width', () => {
  /** The status row inside ModuleCard. */
  const STATUS = (() => {
    const at = CARD.indexOf('styles.status')
    assert.notEqual(at, -1, 'the status row exists on the card')
    return CARD.slice(at, CARD.indexOf('</div>', at))
  })()
  /** The container block for a launcher 720px wide or more, big-block part. */
  const WIDE = (() => {
    const at = CSS.indexOf('@container (min-width: 720px) {\n  .cardEssential {')
    assert.notEqual(at, -1, 'the wide big-block block exists')
    return CSS.slice(at, CSS.indexOf('\n}\n', at))
  })()

  test('both sizes draw it only above zero, and never while arranging', () => {
    assert.match(CARD,
      /\{!editing && hasNotif && \(\s*<div className=\{styles\.status\} aria-hidden="true">/)
  })

  test('a count above zero is a chip; zero, no feed and not-yet-known draw NOTHING', () => {
    assert.ok(STATUS.includes("{count! > 99 ? '99+' : count}"), 'the same 99+ cap as before')
    assert.ok(STATUS.includes(styleClass('chipWord')) && STATUS.includes('{label}'),
      'a big block says the word; the stylesheet hides it on a small tile and a phone')
    assert.equal(STATUS.includes('Nothing new'), false, 'no "Nothing new" line')
    assert.equal(STATUS.includes('No alerts'), false, 'no "No alerts" line')
    assert.equal(STATUS.includes('count === 0'), false)
    assert.equal(STATUS.includes('count === null'), false)
    assert.equal(CARD.includes('count === undefined'), false, 'an unresolved count draws nothing')
    assert.equal(CARD.includes("'No notifications'"), false)
    assert.equal(CARD.includes('styles.calm') || CARD.includes('styles.none'), false)
    assert.equal(/\.(calm|none)\b/.test(stripCss(CSS)), false, 'and the stylesheet keeps neither rule')
  })

  test('what the quiet tile would have said is its hover text, and not while arranging', () => {
    assert.ok(CARD.includes(
      "title={editing || hasNotif ? undefined : count === 0 ? 'Nothing new' : count === null ? 'No alerts' : undefined}"),
      'a known zero hovers "Nothing new", no feed hovers "No alerts", an unknown count hovers nothing')
    assert.ok(CARD.includes('<span className={styles.chip} title={`${count} ${label}`}>'),
      'the chip says its word in a tooltip, because a small tile draws the number alone')
  })

  test('a big block\'s chip is out of flow; a small tile\'s is IN ITS ROW, so the name can never run under it', () => {
    assert.match(baseRule('.status'), /position:\s*absolute/)
    assert.match(baseRule('.cardEssential .status'), /top:\s*22px;\s*right:\s*56px/)
    assert.match(baseRule('.cardCompact .status'), /position:\s*static;\s*flex:\s*none/,
      'the number keeps the width it needs and the name shares the rest of the row')
    assert.equal(/:has\(\.chip\)/.test(stripCss(CSS)), false, 'no guessed padding reserves room for a chip')
    assert.equal(/\.status\s*\{[^}]*min-height/.test(stripCss(CSS)), false, 'no row is reserved for it')
  })

  test('a small tile and a phone draw the number alone; a wide big block adds the word', () => {
    assert.match(stripCss(CSS), /\.cardCompact \.chipDot,\s*\.cardCompact \.chipWord\s*\{\s*display:\s*none;/)
    assert.match(PHONE_ESSENTIALS, /\.cardEssential \.chipDot,\s*\.cardEssential \.chipWord\s*\{\s*display:\s*none;/)
    assert.match(PHONE_ESSENTIALS, /\.cardEssential \.status\s*\{\s*top:\s*8px;\s*right:\s*8px;/)
    assert.match(PHONE_LIST, /\.cardCompact:not\(\.cardEditing\) \.status\s*\{[^}]*position:\s*static;[^}]*grid-column:\s*3;/,
      'on a phone the number is in its own column of the row, not floated')
  })

  test('the small modules sit on ONE quiet surface in normal mode, and Edit order keeps its boxes', () => {
    assert.equal(PAGE.split('styles.gridQuiet').length - 1, 1, 'exactly one grid is quiet')
    assert.ok(PAGE.includes('<div className={`${styles.grid} ${styles.gridQuiet}`}>\n                  {moreModules.map('),
      'the quiet grid is the "All modules" one')
    assert.ok(PAGE.includes('<div className={styles.grid}>\n                  {modules.map('),
      'Edit order still draws the plain grid, so every card there is a movable dashed box')
    const at = CSS.indexOf('@container (min-width: 480px) {\n  .gridQuiet {')
    assert.notEqual(at, -1, 'the quiet surface starts at 480px, where the phone list ends')
    const surface = stripCss(CSS.slice(at, CSS.indexOf('\n}\n', at)))
    assert.match(surface, /\.gridQuiet\s*\{[^}]*background:\s*#fff;[^}]*border:\s*1px solid #E4DED7;[^}]*border-radius:\s*16px/)
    assert.match(surface, /\.gridQuiet > \.cardCompact\s*\{[^}]*min-height:\s*64px;[^}]*background:\s*transparent;[^}]*border-color:\s*transparent/,
      'a tile on it has no box of its own, and is still a 64px tap target')
    assert.match(surface, /\.gridQuiet > \.cardCompact:hover,\s*\.gridQuiet > \.cardCompact:focus-visible\s*\{[^}]*background:\s*#F7F5F1/)
    assert.match(surface, /\.gridQuiet > \.cardCompact \.titleWrap\s*\{\s*display:\s*flex;\s*align-items:\s*center;\s*gap:\s*8px/,
      'the name and the number share one row')
    assert.match(surface, /\.gridQuiet > \.cardCompact \.title\s*\{\s*flex:\s*1 1 0;\s*min-width:\s*0/,
      'the name takes what is left, so a number can never sit on it')
  })

  test('the button is named with its count once, and only while it is a button', () => {
    assert.ok(CARD.includes(
      'aria-label={editing ? undefined : hasNotif ? `${mod.title}, ${count} ${label}` : mod.title}'))
    assert.ok(CARD.includes("const label    = mod.countLabel ?? 'unread'"),
      'Quotations counts requests waiting, not an inbox')
  })

  test('the icon tile is ink at rest and BOE red while the tile is pointed at', () => {
    assert.match(stripCss(WIDE), /\.cardEssential \.iconBox\s*\{[^}]*background:\s*#303536;[^}]*color:\s*#fff;/)
    assert.match(stripCss(WIDE),
      /\.cardEssential:hover \.iconBox,\s*\.cardEssential:focus-visible \.iconBox\s*\{[^}]*background:\s*#B9472E;[^}]*color:\s*#fff;/)
  })

  test('the chip is the For you urgent wash; the tile itself is still never tinted', () => {
    assert.match(baseRule('.chip'), /background:\s*#FBF3F2/)
    assert.equal(PAGE.includes('cardAttention'), false)
  })
})

describe('"All modules" carries a count chip on a laptop and a tablet', () => {
  test('it counts the cards of that section and is decoration', () => {
    assert.ok(PAGE.includes('<span className={styles.sectionCount} aria-hidden="true">{moreModules.length}</span>'))
  })

  test('a phone keeps its quiet label, shows no chip, and opens where it did', () => {
    assert.match(PHONE_LIST, /\.sectionCount\s*\{\s*display:\s*none;/)
    assert.match(PHONE_LIST, /\.launcher > \.section:first-child\s*\{\s*padding-top:\s*0;/)
  })
})

describe('Edit order is readable and easy to grab', () => {
  test('the dashed edge reaches 3:1 and the handle is a 36px target', () => {
    assert.match(stripCss(CSS), /\.cardEditing\s*\{[^}]*border-style:\s*dashed;[^}]*border-color:\s*#857F76;/)
    assert.match(stripCss(CSS), /\.dragHandle\s*\{[^}]*width:\s*36px;\s*height:\s*36px;/)
  })
})

describe('the module icons', () => {
  const ICONS = read('src/components/modules/ModuleIcons.tsx')

  test('Finance draws the rupee sign, not a dollar', () => {
    assert.ok(ICONS.includes('<IndianRupee size={size}'))
    assert.equal(/M17 5H9\.5/.test(ICONS), false, 'the hand-drawn dollar is gone')
  })

  test('Sales has an icon of its own, because Performance already draws the rising line', () => {
    assert.ok(PAGE.includes('icon: <ChartNoAxesCombined size={26} strokeWidth={1.8} />'))
    assert.ok(ICONS.includes("case 'sales': return <ChartNoAxesCombined"))
    assert.equal(/TrendingUp/.test(PAGE + ICONS), false)
  })
})

/** The container block that turns the compact grid into the phone list. */
const PHONE_LIST = (() => {
  const at = CSS.indexOf('@container (max-width: 479px) {\n  .sectionTitle')
  return at === -1 ? '' : CSS.slice(at, CSS.indexOf('\n}\n', at))
})()

/** The container block that turns Essentials into one row of tiles. */
const PHONE_ESSENTIALS = (() => {
  const at = CSS.indexOf('@container (max-width: 719px) {\n  .essentialsGrid')
  return at === -1 ? '' : CSS.slice(at, CSS.indexOf('\n}\n', at))
})()

/** `className={styles.x}`, written once so a rename is a single edit. */
function styleClass(name: string): string {
  return `styles.${name}`
}

// ── Comments are prose, not markup ───────────────────────────────────────────
//
// Both files explain, at length, the things these tests forbid: page.tsx says
// the arrow replaces the "Open" footer, and modules.module.css says the app has
// no prefers-color-scheme block anywhere. A suite that searched the raw text
// would fail on the explanation and pass on a file that simply said nothing —
// exactly backwards. So the two assertions that look for a FORBIDDEN string
// strip comments first, as the nested-control test above already does.

/** JSX/TS source with `//` and block comments removed. */
function stripJs(source: string): string {
  return source.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
}

/** CSS with block comments removed. CSS has no line-comment form. */
function stripCss(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '')
}
