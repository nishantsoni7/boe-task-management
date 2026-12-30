// Phase 4, Image studio: the rules the picture route checks before anything is paid for, and the route's own
// safety (pinned on its source, as the vendor and Edit PI image routes are).

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { CLEAN_UP_GUIDE_PITCH, CLEAN_UP_PROMPT, MAX_DETAILS, cleanUpGuideSvg, lineDetails, readDetails, readReference, studioProblem, studioPrompt, STUDIO_ROOM, TABLE_CLEAN_UP_PROMPT, tableViewGuideSvg, QUOTATION_PICTURE_MODEL } from './pictureStudio'
import { tableInstruction, tableSize } from './tableResize'

const PATH = '00000000-0000-0000-0000-0000000000b2/0f8fad5b-d9cb-469f-a165-70867728950e.jpg'

describe('what the picture route accepts', () => {
  test('only a saved quotation picture, a known mode, and a real change for Change it', () => {
    assert.equal(studioProblem('clean', PATH, undefined), null)
    assert.equal(studioProblem('change', PATH, 'walnut finish'), null)
    assert.match(studioProblem('repaint', PATH, '')!, /Clean up or Change it/)
    assert.match(studioProblem('clean', '../order-files/x.jpg', '')!, /saved product picture/)
    assert.match(studioProblem('clean', `submissions/${PATH}`, '')!, /saved product picture/)
    assert.match(studioProblem('change', PATH, ' ')!, /Say what to change/)
    assert.match(studioProblem('change', PATH, 'x'.repeat(401))!, /under 400/)
  })
  test('a reference picture is an image data URL under 2 MB, or nothing', () => {
    assert.equal(readReference(undefined), null)
    assert.equal(readReference(''), null)
    assert.deepEqual(readReference('data:image/jpeg;base64,AAAA'), { mime: 'image/jpeg', base64: 'AAAA' })
    assert.equal(readReference('data:text/html;base64,AAAA'), false)
    assert.equal(readReference('https://example.com/x.jpg'), false)
    assert.equal(readReference(`data:image/png;base64,${'A'.repeat(3_000_000)}`), false)
  })
  test('Clean up keeps the design and only cleans; Change it uses Edit PI\'s prompt', () => {
    assert.match(CLEAN_UP_PROMPT, /exactly the same product/)
    assert.match(CLEAN_UP_PROMPT, /Keep the design exactly/)
    assert.match(CLEAN_UP_PROMPT, /Do not redesign/)
    assert.match(CLEAN_UP_PROMPT, /white studio background/)
    // The camera (owner, 5-6 Dec 2026): the sentences proved on paid pictures, with the grey block as IMAGE 2.
    assert.match(CLEAN_UP_PROMPT, /do not mirror or flip it/, 'the 5 Dec wording came back mirrored')
    assert.match(CLEAN_UP_PROMPT, /turned about 45 degrees so that its FRONT and ONE SIDE are both fully seen/)
    assert.match(CLEAN_UP_PROMPT, /IMAGE 2 is a plain grey block seen from exactly the camera wanted/)
    assert.match(CLEAN_UP_PROMPT, /never show a grey block\./)
    assert.match(CLEAN_UP_PROMPT, /from the catalogue hero angle described above\.$/, 'the view is named again last')
    assert.doesNotMatch(CLEAN_UP_PROMPT, /if the original allows it/)
    assert.equal(studioPrompt('clean', 'ignored', false), `${CLEAN_UP_PROMPT} ${STUDIO_ROOM}`)
    assert.match(studioPrompt('change', 'walnut finish', true), /Required change: walnut finish/)
    assert.match(studioPrompt('change', 'walnut finish', true), /Image 2 is a reference picture/)
  })
})

describe('the product details sent with a picture (owner, 23 Nov 2026)', () => {
  test('the line\'s name, size (with the quotation\'s unit) and material become the details; blanks are left out', () => {
    assert.equal(lineDetails({ name: 'Dining chair', size_text: '47 × 52 × 80', material: 'Ash\n wood' }, 'in'), 'Product: Dining chair. Size: 47 × 52 × 80 in. Material: Ash wood')
    assert.equal(lineDetails({ name: 'Bed', size_text: '', material: ' ' }, 'cm'), 'Product: Bed')
    assert.equal(lineDetails({ name: '', size_text: '6\'0" × 6\'6"', material: '' }, 'cm'), 'Size: 6\'0" × 6\'6"') // already carries its unit
    assert.ok(lineDetails({ name: 'x'.repeat(500), size_text: '', material: '' }, 'in').length <= MAX_DETAILS)
  })
  test('they guide size and material but are never drawn; none leaves the prompt exactly as it was', () => {
    assert.equal(studioPrompt('clean', '', false, ''), `${CLEAN_UP_PROMPT} ${STUDIO_ROOM}`)
    assert.equal(studioPrompt('clean', '', false), `${CLEAN_UP_PROMPT} ${STUDIO_ROOM}`)
    const clean = studioPrompt('clean', '', false, 'Product: Chair. Size: 47 × 52 × 80 in')
    const change = studioPrompt('change', 'walnut finish', false, 'Material: Ash wood')
    assert.ok(clean.startsWith(CLEAN_UP_PROMPT))
    assert.match(clean, /Product: Chair\. Size: 47 × 52 × 80 in/)
    assert.match(clean, /Never write these words or numbers on the picture/)
    assert.doesNotMatch(clean, /required change/)
    // Clean up: sizes only, materials from the picture (owner, 6 Dec 2026: a leather cushion came back as wood).
    assert.match(clean, /in exactly these proportions to each other, even where IMAGE 1 looks different\. The materials and colours come from IMAGE 1/)
    assert.doesNotMatch(clean, /proportions and materials/)
    assert.match(change, /in exactly these proportions/)
    assert.match(change, /Required change: walnut finish/)
    assert.match(change, /Material: Ash wood/)
    assert.match(change, /If they differ from the required change, follow the change/)
    assert.equal(studioPrompt('change', 'walnut finish', false, '  '), studioPrompt('change', 'walnut finish', false))
  })
  test('a request carries text up to 300 characters, or nothing; anything else is refused before paying', () => {
    assert.equal(readDetails(undefined), '')
    assert.equal(readDetails(null), '')
    assert.equal(readDetails('  Product: Chair '), 'Product: Chair')
    assert.equal(readDetails('x'.repeat(MAX_DETAILS)), 'x'.repeat(MAX_DETAILS))
    assert.equal(readDetails('x'.repeat(MAX_DETAILS + 1)), false)
    assert.equal(readDetails(5), false)
  })
})

describe('one studio and one table camera (owner, 29 Dec 2026)', () => {
  const chair = 'Product: Dining chair'
  const table = 'Product: 4 Seater Rectangular Table'
  const resize = tableInstruction(tableSize('Table', '60 x 42 x 30', 'in')!, 'wood')
  test('every picture, of any product, asks for the same white studio', () => {
    for (const p of [studioPrompt('clean', '', false, chair), studioPrompt('clean', '', false, table), studioPrompt('change', 'walnut finish', false, chair), studioPrompt('change', resize, false, table)]) assert.ok(p.includes(STUDIO_ROOM))
  })
  test('every table picture has the table camera; other products keep theirs', () => {
    assert.doesNotMatch(TABLE_CLEAN_UP_PROMPT, /45 degrees|85 mm|thin strip/)
    assert.match(TABLE_CLEAN_UP_PROMPT, /the LEFT short end is nearer/)
    assert.match(TABLE_CLEAN_UP_PROMPT, /Keep the design exactly/)
    assert.ok(studioPrompt('clean', '', false, table).startsWith(TABLE_CLEAN_UP_PROMPT))
    assert.match(studioPrompt('change', 'walnut finish', false, table), /The LAST picture is a plain grey block/)
    assert.doesNotMatch(studioPrompt('change', 'walnut finish', false, chair), /grey block|LEFT short end/)
    assert.doesNotMatch(studioPrompt('change', resize, false, table), /The LAST picture/, 'a two-base resize brings its own grey model')
    assert.doesNotMatch(studioPrompt('change', 'walnut finish', false, table), /camera angle, lighting/)
    assert.match(studioPrompt('change', 'walnut finish', false, chair), /materials, colours and camera angle\./)
    assert.equal(QUOTATION_PICTURE_MODEL.modelId, 'fal-ai/nano-banana-2/edit')
    assert.notEqual(tableViewGuideSvg(800, 600, 'Product: Table. Size: 96 × 30 × 30 in'), tableViewGuideSvg(800, 600), 'the guide takes the line\'s proportions')
    assert.match(tableViewGuideSvg(800, 600), /scale\(-1 1\)/)
    assert.match(tableViewGuideSvg(2000, 1000), /width="1024" height="512"/)
    assert.notEqual(tableViewGuideSvg(800, 600), cleanUpGuideSvg(800, 600))
  })
})

describe('the picture route', () => {
  const route = readFileSync('src/app/api/quotations/picture/route.ts', 'utf8')
  test('checks access as the caller, writes as the caller, makes one JPEG request with the server key', () => {
    assert.match(route, /rpc\('quotation_my_access'\)/)
    assert.doesNotMatch(route, /adminClient|service_role|SERVICE_ROLE/)
    assert.equal(route.match(/callFal\(/g)?.length, 1)
    assert.match(route, /\.jpeg\(\{ quality/)
    assert.match(route, /process\.env\.FAL_KEY/)
    assert.match(route, /\$\{user\.id\}\/\$\{crypto\.randomUUID\(\)\}\.jpg/)
    // refused before paying: the checks come before the provider call
    assert.ok(route.indexOf('studioProblem(') < route.indexOf('callFal('))
    assert.ok(route.indexOf('readDetails(') < route.indexOf('spendCredits('))
    assert.ok(route.indexOf("rpc('quotation_my_access')") < route.indexOf('callFal('))
  })
  test('Clean up sends the camera guide as the second picture, drawn before paying; a reference goes only with a change', () => {
    assert.ok(route.indexOf('cleanUpGuideSvg(') < route.indexOf('spendCredits('), 'an unreadable source is refused for free')
    assert.match(route, /if \(mode === 'clean' \|\| \(table && !tableGuide\)\) \{\s*try \{/)
    assert.match(route, /\.\.\.\(guide \? \[toDataUrl\(guide, 'image\/png'\)\] : \[\]\)\],/, 'the guide is always the last picture')
  })
  test('the guide takes the shape of the source picture and looks down 12 degrees', () => {
    assert.equal(CLEAN_UP_GUIDE_PITCH, 12)
    assert.match(cleanUpGuideSvg(600, 800), /width="768" height="1024"/)
    assert.match(cleanUpGuideSvg(2000, 1000), /width="1024" height="512"/)
    assert.notEqual(cleanUpGuideSvg(600, 800), cleanUpGuideSvg(800, 600))
  })
})
