// The pages of the printed catalogue, one component per kind of page. EVERY NUMBER HERE IS THE APPROVED ARTWORK
// (the Signature layout, owner, 30 Dec 2026): the style strings are copied from it as they were drawn. Do not tidy them.
// What goes on which page is decided in lib/catalogManager/catalog.ts (planBook); this file only draws.
//
// A tables catalogue has its own pages (design, tiles, guide, finishes and its opener), drawn to the version 3 mock-up
// the owner approved the same day ("Build it"): one grid on every page, a 272 px text column and a 667 px picture
// column, no bands, tabs or boxes. Their numbers are that artwork's too.
//
// A chairs catalogue's opener, highlight page and family page follow the "improved C" mock-up he approved after it
// ("Build improved C"): three chairs to a page, tall photos, a code tag on each. The mock-up's dark band is left out: he
// wants one colour on a page ("I'm not liking the dual colour"), so these pages are the light paper from edge to edge, and
// since "make the cover and How to order one colour too" so are those two. A tables catalogue keeps its dark panels.

import type { CSSProperties, ReactNode } from 'react'
import {
  FRAMES, PAGE_COLOUR, SIZE_PHOTO_WIDTH, benchOf, cm, cropOf, cropStyle, dims, extraSpecs, fitCrop, pageNo, photoOf, sizePhoto, sizesText, tableSizes, topText, widenCrop, widest,
  type Crop, type FrameKey, type PagePlan, type Pair, type Photo, type Plan, type Product, type SectionPlan, type Settings, type Size,
} from '@/lib/catalogManager/catalog'
import c from './pages.module.css'

const INK = '#3D4244', MUTE = '#5F5A55', TERRA = '#BD4B37', TERRA_T = '#A23B29', BEIGE = '#ECE7DF', DARK = '#2B2F31', IVORY = '#F3EEE7'

export type PageContext = {
  settings: Settings
  plan: Plan
  /** A link for a stored photo; `big` asks for the print file, else the small one. */
  url: (path: string, big?: boolean) => string | undefined
  today: string
}

// "width: 517px; padding: 56px" as a style object, so the artwork's own strings can be kept.
const parsed = new Map<string, CSSProperties>()
function st(css: string): CSSProperties {
  let style = parsed.get(css)
  if (!style) {
    style = Object.fromEntries(css.split(';').filter(d => d.includes(':')).map(d => {
      const i = d.indexOf(':')
      return [d.slice(0, i).trim().replace(/-(\w)/g, (_, ch: string) => ch.toUpperCase()), d.slice(i + 1).trim()]
    }))
    parsed.set(css, style)
  }
  return style
}

// eslint-disable-next-line @next/next/no-img-element -- short-lived signed links, drawn at exact print sizes
const Img = ({ src, alt, style }: { src: string; alt: string; style: CSSProperties }) => <img src={src} alt={alt} style={style} />

/**
 * A product photo in a box of the page: the box shows the part chosen for that frame in the product's dialog, cut to the
 * box's own shape (`ratio`, width / height), so a photo is never stretched.
 */
function Framed({ ctx, photo, frame, ratio, big, css, alt }: { ctx: PageContext; photo?: Photo; frame: FrameKey; ratio: number; big?: boolean; css: string; alt: string }) {
  const src = photo && ctx.url(photo.path, big)
  return (
    <div style={{ position: 'relative', overflow: 'hidden', background: '#E0D7CB', ...st(css) }}>
      {photo && src
        ? <Img src={src} alt={alt} style={cropStyle(fitCrop(cropOf(photo, frame), photo, ratio))} />
        : ctx.settings.draft && <span style={st(`position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 12px; color: ${MUTE}`)}>[PHOTO]</span>}
    </div>
  )
}

/** A photo that simply fills its box (cover, section opener, workshop). */
const Fill = ({ src, css, alt }: { src?: string; css: string; alt: string }) =>
  src ? <Img src={src} alt={alt} style={{ objectFit: 'cover', ...st(css) }} /> : <div style={{ background: '#3a3f41', ...st(css) }} />

const Lb = ({ css, children }: { css?: string; children: ReactNode }) => <div className={c.lb} style={css ? st(css) : undefined}>{children}</div>
const Rule = ({ css }: { css: string }) => <div style={st(`height: 2px; background: ${TERRA}; ${css}`)} />
const lines = (list: string[]) => list.map((t, i) => <span key={i}>{i > 0 && <br />}{t}</span>)

function Footer({ section, page, left = 56, right = 56 }: { section: string; page: number; left?: number; right?: number }) {
  return (
    <div style={st(`position: absolute; left: ${left}px; right: ${right}px; bottom: 30px; display: flex; align-items: center; gap: 16px; color: ${MUTE}`)}>
      <span className={c.lb}>Best of Exports</span><span style={st('flex: 1; height: 1px; background: #c9c1b6')} />
      <span className={c.lb}>{section}</span><span style={st(`width: 28px; height: 2px; background: ${TERRA}`)} /><span className={c.lb}>{pageNo(page)}</span>
    </div>
  )
}

const Dot = ({ colour, size = 24 }: { colour: string; size?: number }) =>
  <span style={st(`width: ${size}px; height: ${size}px; border-radius: 50%; background: ${colour}; box-shadow: inset 0 0 0 1px rgba(0,0,0,.2); display: block`)} />

function SpecRows({ pairs, thWidth = 44, label = MUTE }: { pairs: Pair[]; thWidth?: number; label?: string }) {
  return (
    <tbody>
      {pairs.map(([k, v], i) => (
        <tr key={k}>
          <th scope="row" style={{ color: label, ...(i === 0 && { width: `${thWidth}%` }) }}>{k}</th>
          <td style={i === 0 ? { width: `${100 - thWidth}%` } : undefined}>{v}</td>
        </tr>
      ))}
    </tbody>
  )
}

// shortcut: a labelled empty box, when a real QR code is needed add its picture to the settings and draw it here
const Qr = ({ ctx }: { ctx: PageContext }) => ctx.settings.draft
  ? <div style={st(`width: 84px; height: 84px; flex: none; background: ${IVORY}; color: ${INK}; font-size: 12px; display: flex; align-items: center; justify-content: center; text-align: center`)}>QR code</div>
  : null

/** The section's own photo, or its first product's. */
const leadOf = (s: SectionPlan) => s.groups[0].items[0]

// ── tables ──

const RULE_T = '#cfc7bb'

/** A table photo in the wide frame, as wide as its box (`css` gives the width). It is stored on the page colour, so it stands on the page. */
function Wide({ ctx, photo, css, big, alt }: { ctx: PageContext; photo?: Photo; css: string; big?: boolean; alt: string }) {
  const src = photo && ctx.url(photo.path, big)
  return (
    <div style={{ position: 'relative', overflow: 'hidden', flex: 'none', aspectRatio: `${FRAMES.wide.w} / ${FRAMES.wide.h}`, ...st(css) }}>
      {photo && src
        ? <Img src={src} alt={alt} style={cropStyle(cropOf(photo, 'wide'))} />
        : ctx.settings.draft && <span style={st(`position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 12px; color: ${MUTE}`)}>[PHOTO]</span>}
    </div>
  )
}

/** The text column of a table page: a small label, the title, a line under it, a paragraph, then whatever follows. */
function Column({ label, title, size = 44, sub, text, children }: { label: string; title: ReactNode; size?: number; sub?: string; text: string; children?: ReactNode }) {
  return (
    <div style={st('position: absolute; left: 64px; top: 64px; width: 272px')}>
      <Lb css={`color: ${TERRA_T}`}>{label}</Lb>
      <h1 className={c.sf} style={st(`margin: 14px 0 0; font-size: ${size}px; line-height: ${size + 6}px`)}>{title}</h1>
      {sub && <div style={st('font-size: 13px; line-height: 20px; margin-top: 4px')}>{sub}</div>}
      {text && <p style={st(`margin: 18px 0 0; font-size: 13px; line-height: 22px; color: ${MUTE}`)}>{text}</p>}
      {children}
    </div>
  )
}

const Facts = ({ pairs, top = 30 }: { pairs: Pair[]; top?: number }) => pairs.length > 0 && (
  <div style={st(`margin-top: ${top}px; border-top: 1px solid ${INK}`)}>
    {pairs.map(([k, v]) => (
      <div key={k} style={st(`display: flex; justify-content: space-between; gap: 16px; padding: 9px 0; border-bottom: 1px solid ${RULE_T}; font-size: 13px; line-height: 20px`)}>
        <span style={{ color: MUTE }}>{k}</span><span style={{ textAlign: 'right' }}>{v}</span>
      </div>
    ))}
  </div>
)

const PlainFooter = ({ section, page }: { section: string; page: number }) => (
  <div style={st(`position: absolute; left: 64px; right: 64px; bottom: 36px; display: flex; justify-content: space-between; color: ${MUTE}`)}>
    <span className={c.lb}>Best of Exports</span>
    <span className={c.lb}>{section}<span style={st(`display: inline-block; width: 24px; height: 1px; background: ${TERRA}; vertical-align: middle; margin: 0 14px`)} />{pageNo(page)}</span>
  </div>
)

/** "Ø 36 in" in the heading face, whose own Ø is a different letter: the sign is set in the text face. */
const inches = (text: string) => text.startsWith('Ø') ? <><span style={st("font-family: 'BOE Doc Poppins', Poppins, sans-serif; font-size: .76em")}>Ø</span>{text.slice(1)}</> : text

// ── chairs ──

/** The height a chair's photo is shown at is its card frame's; a box wider than the frame shows more backdrop, never a larger chair. */
const inBox = (photo: Photo, ratio: number) => {
  const card = cropOf(photo, 'card')
  return ratio > FRAMES.card.w / FRAMES.card.h ? widenCrop(card, photo, ratio) : fitCrop(card, photo, ratio)
}

function ChairPhoto({ ctx, photo, crop, w, h, tag, alt }: { ctx: PageContext; photo?: Photo; crop?: Crop; w: number; h: number; tag?: string; alt: string }) {
  const src = photo && ctx.url(photo.path, true)
  return (
    <div style={{ position: 'relative', overflow: 'hidden', background: '#E0D7CB', width: w, height: h }}>
      {photo && crop && src
        ? <Img src={src} alt={alt} style={cropStyle(crop)} />
        : ctx.settings.draft && <span style={st(`position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 12px; color: ${MUTE}`)}>[PHOTO]</span>}
      {tag && <span style={st(`position: absolute; left: 0; top: 0; background: ${DARK}; color: ${IVORY}; font-size: 10px; line-height: 14px; letter-spacing: .16em; font-weight: 500; padding: 7px 10px 6px`)}>{tag}</span>}
    </div>
  )
}

/** The words under a photo: a number, a name, something at the right, and a line under them. */
const Caption = ({ n, name, right, note, size = 26 }: { n: number; name: string; right?: string; note?: string; size?: number }) => (
  <div style={st(`margin-top: 14px; padding-bottom: 10px; border-bottom: 1px solid ${RULE_T}; color: ${INK}`)}>
    <div style={st('display: flex; justify-content: space-between; align-items: baseline; gap: 10px')}>
      <span><span className={c.sf} style={st(`font-size: 15px; color: ${TERRA}; margin-right: 10px`)}>{pageNo(n)}</span><span className={c.sf} style={st(`font-size: ${size}px; line-height: ${size + 6}px`)}>{name}</span></span>
      {right && <span style={st(`font-size: 12px; line-height: 19px; color: ${MUTE}; white-space: nowrap`)}>{right}</span>}
    </div>
    {note && <div style={{ ...st(`font-size: 12px; line-height: 19px; color: ${MUTE}; margin-top: 2px; overflow: hidden; display: -webkit-box`), WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{note}</div>}
  </div>
)

const ChairFooter = ({ ctx, section, page }: { ctx: PageContext; section: string; page: number }) => (
  <div style={st(`position: absolute; left: 64px; right: 64px; bottom: 36px; display: flex; align-items: center; color: ${MUTE}`)}>
    <span className={c.lb}>Best of Exports</span><span style={st(`flex: 1; height: 1px; background: ${RULE_T}; margin: 0 20px`)} />
    <span className={c.lb}>{ctx.settings.whatsapp ? `Enquire with the code · WhatsApp ${ctx.settings.whatsapp}` : section}</span>
    <span style={st(`width: 24px; height: 1px; background: ${TERRA}; margin: 0 12px`)} /><span className={c.lb}>{pageNo(page)}</span>
  </div>
)

/** What the section's Arrange choice adds to "on page NN": which colours there are to choose. */
const CHOICES: Record<SectionPlan['options'], string> = { frame: 'Colours', weave: 'Frame and weave colours', upholstery: 'Colours and fabrics' }

const COUNT = ['', 'One size', 'Two sizes', 'Three sizes', 'Four sizes', 'Five sizes', 'Six sizes']

/** A table seen from above with its chairs, to scale (`scale` page pixels to the inch). */
function SeatPlan({ shape, w, d, seats, scale }: { shape: Size['shape']; w: number; d: number; seats: number; scale: number }) {
  const cw = 17 * scale, cd = 10 * scale, gap = Math.max(2, 3.5 * scale), pad = cd + gap + 1.5
  const tw = w * scale, td = d * scale, W = tw + 2 * pad, H = td + 2 * pad, cx = W / 2, cy = H / 2
  const chair = (key: string, x: number, y: number, turn = 0) => (
    <rect key={key} x={x - cw / 2} y={y - cd / 2} width={cw} height={cd} rx={Math.max(1.2, 3 * scale)} fill="#CFC6B9" stroke={INK} strokeWidth={1.1} transform={`rotate(${turn} ${x} ${y})`} />
  )
  const chairs: ReactNode[] = []
  if (shape === 'round') {
    for (let i = 0; i < seats; i++) {
      const a = (2 * Math.PI * i) / seats - Math.PI / 2, r = tw / 2 + gap + cd / 2
      chairs.push(chair(`r${i}`, cx + r * Math.cos(a), cy + r * Math.sin(a), (a * 180) / Math.PI + 90))
    }
  } else {
    // a long table for eight or ten has a seat at each end; a square one for four has a seat on every side
    const ends = (shape === 'square' && seats === 4) || (seats >= 8 && w > d) ? 2 : 0
    const side = (seats - ends) / 2
    for (let i = 0; i < side; i++) {
      const x = pad + (tw * (i + 0.5)) / side
      chairs.push(chair(`t${i}`, x, pad - gap - cd / 2), chair(`b${i}`, x, pad + td + gap + cd / 2))
    }
    if (ends) chairs.push(chair('l', pad - gap - cd / 2, cy, 90), chair('e', pad + tw + gap + cd / 2, cy, 90))
  }
  return (
    <svg aria-hidden="true" width={Math.round(W)} height={Math.round(H)} viewBox={`0 0 ${W} ${H}`} style={{ display: 'block', flex: 'none' }}>
      {chairs}
      {shape === 'round'
        ? <circle cx={cx} cy={cy} r={tw / 2} fill="#F6F2EC" stroke={INK} strokeWidth={1.4} />
        : <rect x={pad} y={pad} width={tw} height={td} rx={Math.max(1.5, 2.5 * scale)} fill="#F6F2EC" stroke={INK} strokeWidth={1.4} />}
    </svg>
  )
}

/** The sizes the seating guide draws: [shape, width, depth, seats], and the width of each column of the page. */
const GUIDE: [string, [Size['shape'], number, number, number][]][] = [
  ['Round', [['round', 24, 24, 2], ['round', 30, 30, 2], ['round', 36, 36, 4], ['round', 48, 48, 6], ['round', 60, 60, 8]]],
  ['Square', [['square', 24, 24, 2], ['square', 30, 30, 2], ['square', 36, 36, 4], ['square', 42, 42, 4]]],
  ['Rectangle', [['rect', 48, 30, 4], ['rect', 60, 30, 4], ['rect', 72, 36, 6], ['rect', 84, 42, 8], ['rect', 96, 42, 10]]],
]

export function CatalogPage({ page, number: i, ctx }: { page: PagePlan; number: number; ctx: PageContext }) {
  const { settings: S, plan } = ctx
  const ph = (text: string) => (S.draft ? `[${text}]` : '') // a gap shows as [BRACKETS] in a draft and is left out of a final
  const draft = S.draft && (
    <div style={st(`position: absolute; z-index: 5; top: 12px; left: 50%; transform: translateX(-50%); background: ${TERRA_T}; color: #fff; padding: 3px 14px; font-size: 12px; line-height: 18px; letter-spacing: .14em; text-transform: uppercase; font-weight: 500; white-space: nowrap`)}>
      Draft · {ctx.today} · not for circulation
    </div>
  )
  const sheet = (background: string, body: ReactNode, flex = false) => (
    <section className={c.pg} aria-label={`Page ${i}`} style={{ background, ...(flex && { display: 'flex' }) }}>{draft}{body}</section>
  )
  const contacts = lines(S.contacts)
  const tables = S.kind === 'tables'
  // a tables catalogue is on the paper its photos are stored on, so no picture shows a box
  const paper = tables ? PAGE_COLOUR : BEIGE
  // the cover's and "How to order"'s words: on a dark panel in a tables catalogue, on the paper in a chairs catalogue
  const panel = tables
    ? { background: DARK, ink: IVORY, text: '#D8D1C7', label: '#B9B2A8', accent: '#E08A75', rule: '#565b5e', logo: 'light' }
    : { background: paper, ink: INK, text: MUTE, label: MUTE, accent: TERRA_T, rule: '#c9c1b6', logo: 'dark' }

  switch (page.kind) {
    case 'cover': {
      const cover = plan.ordered.find(p => p.code === S.cover_code) ?? plan.ordered[0]
      const photo = cover && (photoOf(cover, 'angle') ?? photoOf(cover, 'front'))
      return sheet(panel.background, <>
        <div style={st(`width: 517px; box-sizing: border-box; padding: 56px 48px 48px 56px; display: flex; flex-direction: column; color: ${panel.ink}`)}>
          <Img src={`/catalog-manager/logo-${panel.logo}.svg`} alt="Best of Exports" style={st('width: 190px; height: auto')} />
          <div style={st('margin-top: auto')}>
            <Lb css={`color: ${panel.accent}`}>{S.year} Product Catalogue</Lb>
            <h1 className={c.sf} style={st('margin: 18px 0 0; font-size: 66px; line-height: 1.05')}>{S.title || ph('TITLE')}</h1>
            <Rule css="width: 56px; margin: 26px 0 22px" />
            <p style={st(`margin: 0; font-size: 15px; line-height: 1.6; color: ${panel.text}; max-width: 350px`)}>{S.tagline}</p>
          </div>
          <div style={st(`margin-top: 52px; display: flex; justify-content: space-between; border-top: 1px solid ${panel.rule}; padding-top: 18px`)}>
            <div><Lb css={`color: ${panel.label}`}>Range</Lb><div style={st('font-size: 14px; margin-top: 6px')}>{plan.ordered.length} designs · {plan.sections.length} collections</div></div>
            <div><Lb css={`color: ${panel.label}`}>Made in</Lb><div style={st('font-size: 14px; margin-top: 6px')}>Jodhpur, India</div></div>
          </div>
        </div>
        <div style={st(tables ? `flex: 1; position: relative; background: ${PAGE_COLOUR}; display: flex; align-items: center; padding: 0 40px` : 'flex: 1; position: relative')}>
          {tables
            ? <Wide ctx={ctx} photo={cover && photoOf(cover, 'front')} big css="width: 100%" alt={cover?.name ?? ''} />
            : <Framed ctx={ctx} photo={photo} frame="card" ratio={606 / 794} big css="width: 100%; height: 100%" alt={cover ? `${cover.name} Chair` : ''} />}
          {cover && (
            <div style={st(`position: absolute; right: 28px; bottom: 28px; background: ${IVORY}; padding: 12px 16px; color: ${INK}`)}>
              <Lb css={`color: ${TERRA_T}`}>On the cover</Lb>
              <div style={st('font-size: 13px; margin-top: 4px')}>{cover.name}{tables ? '' : ' Chair'} · {cover.code}</div>
            </div>
          )}
        </div>
      </>, true)
    }

    case 'about': {
      const a = S.about
      return sheet(paper, <>
        <Fill src={a.photo ? ctx.url(a.photo, true) : undefined} css="position: absolute; left: 0; top: 0; width: 470px; height: 794px" alt="The Best of Exports workshop" />
        <div style={st('position: absolute; left: 526px; top: 56px; width: 541px')}>
          <Lb css={`color: ${MUTE}`}>About Best of Exports</Lb>
          <Rule css="width: 40px; margin-top: 12px" />
          <h1 className={c.sf} style={st('margin: 26px 0 0; font-size: 46px; line-height: 1.1')}>{a.headline.length ? lines(a.headline) : ph('HEADLINE')}</h1>
          {a.paragraphs.map((t, j) => <p key={j} style={st(`margin: ${j === 0 ? 18 : 12}px 0 0; font-size: 14px; line-height: 1.65; color: ${MUTE}; max-width: 480px`)}>{t}</p>)}
          <div style={st('display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 22px 32px; margin-top: 34px')}>
            {a.stats.map(([n, t], j) => (
              <div key={j} style={st('border-top: 1px solid #c9c1b6; padding-top: 12px')}>
                <div className={c.sf} style={st('font-size: 34px; line-height: 1.1')}>{n}</div><div style={st(`font-size: 13px; color: ${MUTE}; margin-top: 4px`)}>{t}</div>
              </div>
            ))}
          </div>
          <Lb css={`margin-top: 34px; color: ${TERRA_T}`}>{a.markets}</Lb>
        </div>
        <Footer section="About" page={i} left={526} />
      </>)
    }

    case 'contents': {
      const head = plan.sections.length > 3 ? 20 : 26 // a fourth column leaves less room for the names
      const line = (text: string, pg: number) => pg > 0 && (
        <div key={text} style={st('display: flex; justify-content: space-between; gap: 12px; padding: 9px 0; border-bottom: 1px solid #c9c1b6; font-size: 13px')}>
          <span>{text}</span><span style={{ color: MUTE }}>{pageNo(pg)}</span>
        </div>
      )
      return sheet(paper, <>
        <div style={st('position: absolute; left: 56px; top: 56px; width: 250px')}>
          <Lb css={`color: ${MUTE}`}>Contents</Lb>
          <Rule css="width: 40px; margin-top: 12px" />
          <h1 className={c.sf} style={st('margin: 24px 0 0; font-size: 40px; line-height: 1.12')}>The range at a glance</h1>
          <p style={st(`margin: 16px 0 22px; font-size: 13px; line-height: 1.6; color: ${MUTE}`)}>{tables
            ? 'Tables are grouped by how they are made, so similar designs sit together. Every design carries a code: quote it with the size when you enquire and we will know exactly which table you mean.'
            : 'Chairs are grouped by how they are made, so similar designs sit together. Every design carries a code: quote it when you enquire and we will know exactly which chair you mean.'}</p>
          {line('About Best of Exports', 2)}{line('Visual index', plan.indexPage)}{line('Seating guide', plan.guidePage)}{line('Tops and finishes', plan.finishesPage)}
          {line(tables ? 'How to order' : 'Finishes & how to order', plan.orderPage)}{line('Code index', plan.codesPage)}
        </div>
        <div style={st(`position: absolute; left: 356px; top: 56px; width: 711px; display: grid; grid-template-columns: repeat(${Math.max(plan.sections.length, 3)}, minmax(0, 1fr)); gap: 24px`)}>
          {plan.sections.map(s => (
            <div key={s.id}>
              {s.photo_path
                ? <Fill src={ctx.url(s.photo_path)} css={`width: 100%; aspect-ratio: ${tables ? '5 / 3' : '4 / 5'}`} alt={s.name} />
                : tables
                  ? <Wide ctx={ctx} photo={photoOf(leadOf(s), 'front')} css="width: 100%" alt={s.name} />
                  : <Framed ctx={ctx} photo={photoOf(leadOf(s), 'front')} frame="card" ratio={4 / 5} css="width: 100%; aspect-ratio: 4 / 5" alt={s.name} />}
              <div style={st('display: flex; align-items: baseline; gap: 10px; margin-top: 16px')}>
                <span className={c.sf} style={st(`font-size: ${head}px; color: ${TERRA_T}`)}>{s.num}</span><span className={c.sf} style={st(`font-size: ${head}px; line-height: 1.15`)}>{s.name}</span>
              </div>
              <Lb css={`color: ${MUTE}; margin: 8px 0 6px`}>{s.count} designs · p. {pageNo(s.page)}</Lb>
              {s.groups.map(g => line(g.name, g.page))}
            </div>
          ))}
        </div>
        <Footer section="Contents" page={i} />
      </>)
    }

    case 'index':
      return sheet(paper, <>
        <div style={st(`position: absolute; left: 56px; top: 56px; width: 1011px; display: flex; justify-content: space-between; color: ${MUTE}`)}><span className={c.lb}>Visual index</span><span className={c.lb}>{page.n} of {page.of}</span></div>
        <div style={st('position: absolute; left: 56px; top: 92px; width: 1011px; display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 16px 14px')}>
          {page.items.map(r => (
            <div key={r.id}>
              <Framed ctx={ctx} photo={photoOf(r, 'front')} frame="card" ratio={133 / 168} css="width: 100%; aspect-ratio: 133 / 168" alt={`${r.name} Chair`} />
              <div style={st(`display: flex; justify-content: space-between; font-size: 12px; color: ${MUTE}; margin-top: 6px`)}><span>{r.code}</span><span>p. {pageNo(plan.pageOf[r.id])}</span></div>
              <div className={c.sf} style={st('font-size: 16px; line-height: 22px')}>{r.name}</div>
            </div>
          ))}
        </div>
        <Footer section="Visual index" page={i} />
      </>)

    case 'opener': {
      const s = page.section, lead = leadOf(s)
      const photo = photoOf(lead, 'angle') ?? photoOf(lead, 'front')
      // a table photo is stored on the page colour, so the picture has the light half of the page and the words the dark half
      if (tables) return sheet(DARK, <>
        <div style={st(`position: absolute; left: 64px; top: 64px; width: 330px; color: ${IVORY}`)}>
          <div className={c.sf} style={st(`font-size: 150px; line-height: 150px; color: ${TERRA}; margin-left: -6px`)}>{s.num}</div>
          <h1 className={c.sf} style={st('margin: 124px 0 0; font-size: 50px; line-height: 56px')}>{s.name}</h1>
          <p style={st('margin: 20px 0 0; font-size: 14px; line-height: 24px; color: #BDB6AC')}>{s.intro}</p>
          <Lb css="margin-top: 30px; color: #A9A39A">{s.count} designs · pages {pageNo(s.page + 1)} to {pageNo(s.last)}</Lb>
        </div>
        <div style={st(`position: absolute; left: 456px; top: 0; width: 667px; height: 794px; background: ${PAGE_COLOUR}; display: flex; flex-direction: column; justify-content: center; align-items: center`)}>
          {s.photo_path
            ? <Fill src={ctx.url(s.photo_path, true)} css="width: 100%; height: 100%" alt={s.name} />
            : <><Wide ctx={ctx} photo={photoOf(lead, 'front')} big css="width: 560px" alt={lead.name} /><Lb css={`margin-top: 18px; text-align: center; color: ${MUTE}`}>{lead.name} · page {pageNo(plan.pageOf[lead.id])}</Lb></>}
        </div>
        <div style={st('position: absolute; left: 64px; bottom: 36px; color: #A9A39A')}><span className={c.lb}>Best of Exports</span></div>
        <div style={st(`position: absolute; right: 64px; bottom: 36px; color: ${MUTE}`)}><span className={c.lb}>Section {s.num}<span style={st(`display: inline-block; width: 24px; height: 1px; background: ${TERRA}; vertical-align: middle; margin: 0 14px`)} />{pageNo(i)}</span></div>
      </>)
      return sheet(paper, <>
        <div style={st(`position: absolute; left: 64px; top: 64px; width: 330px`)}>
          <div className={c.sf} style={st(`font-size: 150px; line-height: 150px; color: ${TERRA}; margin-left: -6px`)}>{s.num}</div>
          <h1 className={c.sf} style={st('margin: 124px 0 0; font-size: 50px; line-height: 56px')}>{s.name}</h1>
          <p style={st(`margin: 20px 0 0; font-size: 14px; line-height: 24px; color: ${MUTE}`)}>{s.intro}</p>
          <Lb css={`margin-top: 30px; color: ${MUTE}`}>{s.count} designs · pages {pageNo(s.page + 1)} to {pageNo(s.last)}</Lb>
        </div>
        <div style={st('position: absolute; right: 0; top: 0; width: 653px; height: 794px')}>
          {s.photo_path
            ? <Fill src={ctx.url(s.photo_path, true)} css="width: 100%; height: 100%" alt={s.name} />
            : <ChairPhoto ctx={ctx} photo={photo} crop={photo && inBox(photo, 653 / 794)} w={653} h={794} alt={lead.name} />}
        </div>
        <div style={st(`position: absolute; left: 64px; bottom: 36px; color: ${MUTE}`)}><span className={c.lb}>Best of Exports</span></div>
      </>)
    }

    case 'hero': {
      const { product: r, section: s, group } = page
      const d = dims(r), seat = Number(r.seat_height_in)
      const facts = ([
        ['Code', r.code], ['Size W × D × H', d ? `${d.join(' × ')} in` : ph('SIZE TO CONFIRM')], ['In cm', d ? `${d.map(cm).join(' × ')} cm` : ''],
        ['Seat height', seat ? `${seat} in · ${cm(seat)} cm` : ''], ['Frame', r.frame], [s.options === 'weave' ? 'Weave' : 'Material', r.material],
        ...extraSpecs(r.extra_spec), ['Stackable', r.stackable === null ? '' : r.stackable ? 'Yes' : 'No'], ['Colours', `Made to order · page ${pageNo(plan.orderPage)}`],
      ] as Pair[]).filter(([, v]) => v)
      const front = photoOf(r, 'front'), angle = photoOf(r, 'angle')
      // with one photo it fills both places, or as much of them as an upright photo can
      const alone = front && !angle ? Math.min(667, Math.round(549 * widest(cropOf(front, 'card'), front))) : 0
      return sheet(paper, <>
        <div style={st('position: absolute; left: 64px; top: 64px; width: 264px')}>
          <Lb css={`color: ${TERRA_T}`}>Section {s.num} · {s.name}</Lb>
          <h1 className={c.sf} style={st('margin: 14px 0 0; font-size: 60px; line-height: 66px')}>{r.name}</h1>
          <Rule css="width: 44px; margin-top: 10px" />
          <div style={st('font-size: 13px; line-height: 20px; margin-top: 16px')}>{group.name}</div>
          {r.description && <p style={st(`margin: 12px 0 0; font-size: 13px; line-height: 22px; color: ${MUTE}`)}>{r.description}</p>}
          <Facts pairs={facts} top={26} />
        </div>
        <div style={st('position: absolute; left: 392px; top: 64px; width: 667px; display: flex; justify-content: space-between')}>
          {alone > 0 && front
            ? <div><ChairPhoto ctx={ctx} photo={front} crop={inBox(front, alone / 549)} w={alone} h={549} tag={r.code} alt={r.name} /><Caption n={1} name="Front view" size={18} /></div>
            : <>
              <div><ChairPhoto ctx={ctx} photo={front} crop={front && cropOf(front, 'tall')} w={325} h={549} tag={r.code} alt={`${r.name}, front view`} /><Caption n={1} name="Front view" size={18} /></div>
              {angle && <div><ChairPhoto ctx={ctx} photo={angle} crop={cropOf(angle, 'tall')} w={325} h={549} alt={`${r.name}, three-quarter view`} /><Caption n={2} name="Three-quarter view" size={18} /></div>}
            </>}
        </div>
        <ChairFooter ctx={ctx} section={s.name} page={i} />
      </>)
    }

    case 'range': {
      const { section: s, group } = page
      const range = group.items.filter(r => !r.hero)
      const same = (k: 'frame' | 'material') => range.every(r => r[k] === range[0][k]) ? range[0][k] : ''
      const frame = same('frame'), material = same('material')
      // what the whole family shares is said once, at the top; a chair's own line is its description, or what sets it apart
      const note = (r: Product) => r.description || [!frame && r.frame, !material && r.material].filter(Boolean).join(' · ')
      const only = page.items.length === 1 ? page.items[0] : undefined
      const angle = only && photoOf(only, 'angle')
      const shots = [...page.items.map(r => photoOf(r, 'front')), ...(angle ? [angle] : [])]
      // one or two photos stand in wider boxes, so a short page is not left half empty (an upright photo cannot fill one)
      const w = shots.length < 3 && shots.every(p => p && widest(cropOf(p, 'card'), p) >= 487 / 420) ? 487 : FRAMES.card.w
      return sheet(paper, <>
        <div style={st('position: absolute; left: 64px; top: 56px; max-width: 600px')}>
          <Lb css={`color: ${TERRA_T}`}>Section {s.num} · {s.name}{page.of > 1 && ` · ${page.n} of ${page.of}`}</Lb>
          <h1 className={c.sf} style={st('margin: 12px 0 0; font-size: 44px; line-height: 50px; white-space: nowrap')}>{group.name}</h1>
          <Rule css="width: 44px; margin-top: 10px" />
        </div>
        <div style={st(`position: absolute; right: 64px; bottom: ${794 - 138}px; text-align: right; font-size: 12px; line-height: 19px; color: ${MUTE}`)}>
          {[frame && `${frame} frames`, material].filter(Boolean).join(' · ')}<br />Sizes are width × depth × height<br />{CHOICES[s.options]} on page {pageNo(plan.orderPage)}
        </div>
        <div style={st(`position: absolute; left: 64px; top: 172px; width: 995px; display: grid; grid-template-columns: repeat(${w === 487 ? 2 : 3}, ${w}px); justify-content: space-between`)}>
          {page.items.map((r, j) => {
            const d = dims(r), photo = shots[j]
            return (
              <div key={r.id}>
                <ChairPhoto ctx={ctx} photo={photo} crop={photo && inBox(photo, w / FRAMES.card.h)} w={w} h={FRAMES.card.h} tag={r.code} alt={r.name} />
                <Caption n={range.indexOf(r) + 1} name={r.name} right={d ? `${d.join(' × ')} in` : ph('SIZE TO CONFIRM')} note={note(r)} />
              </div>
            )
          })}
          {only && angle && (
            <div>
              <ChairPhoto ctx={ctx} photo={angle} crop={inBox(angle, w / FRAMES.card.h)} w={w} h={FRAMES.card.h} alt={`${only.name}, three-quarter view`} />
              <div style={st(`margin-top: 20px; font-size: 12px; line-height: 19px; color: ${MUTE}`)}>Three-quarter view</div>
            </div>
          )}
        </div>
        <ChairFooter ctx={ctx} section={s.name} page={i} />
      </>)
    }

    case 'design': {
      const { product: r, section: s, group } = page
      const tops = tableSizes(r), bench = benchOf(r)
      const cells = tops.length + (bench ? 1 : 0)
      // up to five sizes stand in one row; more make two rows of smaller pictures
      const small = cells > 5
      const [thumb, name, gap] = small ? [54, 16, 6] : [SIZE_PHOTO_WIDTH, 21, 16]
      const cell = (key: string, picture: ReactNode, a: string, b: ReactNode) => (
        <div key={key}>
          {picture}
          <div className={c.sf} style={st(`font-size: ${name}px; line-height: ${name + 5}px; margin-top: ${gap}px; white-space: nowrap`)}>{inches(a)}</div>
          <div style={st(`font-size: 12px; line-height: ${small ? 17 : 19}px; color: ${MUTE}`)}>{b}</div>
        </div>
      )
      const height = Number(r.height_in)
      return sheet(paper, <>
        <Column label={r.code} title={r.name} size={64} sub={group.name} text={r.description}>
          <Facts pairs={([
            ['Top', r.material], ['Base', r.frame], ['Height', height ? `${height} in · ${cm(height)} cm` : ph('00 in')], ...extraSpecs(r.extra_spec),
          ] as Pair[]).filter(([, v]) => v)} />
        </Column>
        <div style={st('position: absolute; left: 392px; top: 70px')}><Wide ctx={ctx} photo={photoOf(r, 'front')} big css="width: 667px" alt={r.name} /></div>
        <div style={st(`position: absolute; left: 64px; top: 512px; width: 995px; height: 1px; background: ${RULE_T}`)} />
        <div style={st('position: absolute; left: 64px; top: 538px; width: 272px')}>
          <div className={c.sf} style={st('font-size: 24px; line-height: 30px')}>{tops.length ? `${COUNT[tops.length] ?? `${tops.length} sizes`}${bench ? ' and a bench' : ''}` : ph('SIZES TO CONFIRM')}</div>
          <div style={st(`font-size: 12px; line-height: 19px; color: ${MUTE}; margin-top: 6px`)}>Order with the code and the size.{plan.finishesPage > 0 && <><br />Other tops are on page {pageNo(plan.finishesPage)}.</>}</div>
        </div>
        <div style={st(`position: absolute; left: 392px; top: 538px; width: 667px; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: ${small ? 8 : 0}px 14px`)}>
          {tops.map(z => cell(z.id, <Wide ctx={ctx} photo={sizePhoto(r, z)} css={`width: ${thumb}px`} alt={`${r.name}, ${topText(z)[0]}`} />, topText(z)[0],
            <>{topText(z)[1]}<br />{z.seats ? `Seats ${z.seats}` : ph('SEATS')}</>))}
          {bench && cell(bench.id, <div style={st(`width: ${thumb}px; height: ${Math.round((thumb * FRAMES.wide.h) / FRAMES.wide.w)}px; display: flex; align-items: flex-end`)}><span className={c.lb} style={{ color: TERRA_T }}>Bench</span></div>,
            topText(bench)[0], <>{topText(bench)[1]}<br />{[bench.seats && `Seats ${bench.seats}`, bench.h && `${bench.h} in high`].filter(Boolean).join(' · ')}</>)}
        </div>
        <PlainFooter section={s.name} page={i} />
      </>)
    }

    case 'tiles': {
      const { section: s, group } = page
      return sheet(paper, <>
        <Column label={`Section ${s.num}`} title={group.name} text={s.intro}>
          {page.of > 1 && <Lb css={`margin-top: 30px; color: ${MUTE}`}>{page.n} of {page.of}</Lb>}
        </Column>
        <div style={st('position: absolute; left: 392px; top: 64px; width: 667px; display: grid; grid-template-columns: repeat(3, 205px); justify-content: space-between; row-gap: 44px')}>
          {page.items.map(r => {
            const top = tableSizes(r)[0]
            return (
              <div key={r.id}>
                {/* the picture stands at the foot of its box, so every table of a row is on one floor line */}
                <div style={st('height: 176px; display: flex; align-items: flex-end')}><Wide ctx={ctx} photo={photoOf(r, 'front')} css="width: 205px" alt={r.name} /></div>
                <div className={c.sf} style={st('font-size: 22px; line-height: 28px; margin-top: 20px')}>{r.name}</div>
                <div style={st(`font-size: 12px; line-height: 19px; color: ${MUTE}`)}>{top ? `${topText(top).join(' · ')}${top.seats ? ` · Seats ${top.seats}` : ''}` : ph('SIZE TO CONFIRM')}</div>
                <div style={st(`font-size: 12px; line-height: 19px; color: ${TERRA_T}; letter-spacing: .06em`)}>{r.code}</div>
              </div>
            )
          })}
        </div>
        <PlainFooter section={s.name} page={i} />
      </>)
    }

    case 'guide':
      return sheet(paper, <>
        <Column label="Planning" title={<>Which size<br />seats how<br />many</>} text="Common sizes, drawn from above to one scale.">
          <Facts pairs={S.guide_rules} />
        </Column>
        <div style={st('position: absolute; left: 392px; top: 64px; width: 667px')}>
          {GUIDE.map(([shape, sizes], j) => (
            <div key={shape} style={st(`margin-top: ${j ? 40 : 0}px`)}>
              <Lb css={`color: ${TERRA_T}`}>{shape}</Lb>
              <div style={st('display: grid; grid-template-columns: 76px 84px 110px 150px 1fr; column-gap: 18px; align-items: end; justify-items: center; margin-top: 6px')}>
                {sizes.map(([sh, w, d, seats]) => (
                  <div key={w} style={st('display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 10px')}>
                    <SeatPlan shape={sh} w={w} d={d} seats={seats} scale={1.25} />
                    <div style={{ textAlign: 'center' }}>
                      <div className={c.sf} style={st('font-size: 18px; line-height: 22px')}>{seats} seats</div>
                      <div style={st(`font-size: 12px; line-height: 18px; color: ${MUTE}`)}>{sh === 'round' ? `Ø ${w} in` : `${w} × ${d} in`}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <PlainFooter section="Seating guide" page={i} />
      </>)

    case 'finishes':
      return sheet(paper, <>
        <Column label={page.of > 1 ? `${page.n} of ${page.of}` : 'Finishes'} title={<>Tops and<br />finishes</>} text="Any top can be made for any design. Add its name to the table code when you ask for a quote.">
          {page.n === 1 && S.frame_colours.length > 0 && <>
            <Lb css={`color: ${MUTE}; margin-top: 34px`}>Base colours</Lb>
            <div style={st(`margin-top: 10px; border-top: 1px solid ${INK}`)}>
              {S.frame_colours.map(([colour, name], j) => (
                <div key={j} style={st(`display: flex; align-items: center; gap: 12px; padding: 8px 0; border-bottom: 1px solid ${RULE_T}; font-size: 13px; line-height: 20px`)}><Dot colour={colour} size={18} />{name}</div>
              ))}
            </div>
          </>}
        </Column>
        <div style={st('position: absolute; left: 392px; top: 64px; width: 667px')}>
          {page.blocks.map((b, j) => (
            <div key={j} style={st(`margin-top: ${j ? 36 : 0}px`)}>
              <div style={st('display: flex; justify-content: space-between; align-items: baseline')}>
                <span className={c.sf} style={st('font-size: 24px; line-height: 30px')}>{b.title}{b.more && ', continued'}</span><span style={st(`font-size: 12px; color: ${MUTE}`)}>{b.note}</span>
              </div>
              <div style={st('display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px 14px; margin-top: 12px')}>
                {b.items.map(([name, path]) => (
                  <div key={path} style={st('display: flex; align-items: center; gap: 12px')}>
                    <Fill src={ctx.url(path)} css="width: 56px; height: 56px; flex: none" alt="" />
                    <span style={st('font-size: 12px; line-height: 18px')}>{name}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <PlainFooter section="Tops and finishes" page={i} />
      </>)

    case 'order': {
      const group = (n: string, title: string, sub: string, body: ReactNode) => (
        <div style={st('display: flex; gap: 24px; align-items: flex-start; border-top: 1px solid #c9c1b6; padding-top: 16px; margin-top: 20px')}>
          <div style={st('width: 116px; flex: none')}><Lb css={`color: ${TERRA_T}`}>{n}</Lb><div style={st('font-size: 15px; font-weight: 500; margin-top: 4px')}>{title}</div><div style={st(`font-size: 12px; color: ${MUTE}`)}>{sub}</div></div>{body}
        </div>
      )
      const cell = (key: number, mark: ReactNode, name: string) => <div key={key} style={st('width: 62px; display: flex; flex-direction: column; align-items: center; gap: 6px; font-size: 12px; line-height: 15px; text-align: center')}>{mark}<span>{name}</span></div>
      const named = (list: Pair[]) => <div style={st('display: flex; gap: 10px')}>{list.map(([colour, name], j) => cell(j, <Dot colour={colour} size={40} />, name))}</div>
      const empty = <span style={st(`width: 40px; height: 40px; box-sizing: border-box; border-radius: 50%; border: 1px dashed ${MUTE}; display: block`)} />
      const terms = S.terms.map(([k, v]): Pair => [k, v || ph('TO CONFIRM')]).filter(([k, v]) => k && v)
      return sheet(paper, <>
        <div style={st('flex: 1; box-sizing: border-box; padding: 56px 48px 0 56px')}>
          <Lb css={`color: ${MUTE}`}>Finishes &amp; customisation</Lb>
          <Rule css="width: 40px; margin-top: 12px" />
          <h1 className={c.sf} style={st('margin: 22px 0 0; font-size: 44px; line-height: 1.1')}>Made to order,<br />{tables ? 'in your sizes.' : 'in your colours.'}</h1>
          {tables ? <>
            <p style={st(`margin: 14px 0 0; font-size: 14px; line-height: 1.6; color: ${MUTE}; max-width: 480px`)}>Every table is built to order in our Jodhpur workshop. Choose the top, the base colour and the size to suit your space.</p>
            {group('01', 'Base', 'Colour finish', named(S.frame_colours))}
            {group('02', 'Top', 'Wood, stone, terrazzo', <div style={st('font-size: 13px; line-height: 1.6; max-width: 400px')}>{plan.finishesPage > 0 ? `Choose from the swatches on page ${pageNo(plan.finishesPage)}, and name the top with the table code.` : 'Tops to your own specification.'}</div>)}
            {group('03', 'Size', 'Project orders', <div style={st('font-size: 13px; line-height: 1.6; max-width: 400px')}>Custom sizes on request for project orders.</div>)}
          </> : <>
            <p style={st(`margin: 14px 0 0; font-size: 14px; line-height: 1.6; color: ${MUTE}; max-width: 480px`)}>Every chair is built to order in our Jodhpur workshop. Choose the frame colour, the weave and the cushion fabric to suit your space.</p>
            {group('01', 'Frame', 'Colour finish', named(S.frame_colours))}
            {group('02', 'Weave', 'Rope & wicker', named(S.weave_colours))}
            {group('03', 'Cushions', 'Fabric', (
              <div style={st('display: flex; gap: 10px')}>
                {S.draft && [1, 2, 3, 4].map(j => cell(j, empty, `[FABRIC ${j}]`))}
                <div style={st(`font-size: 12px; line-height: 1.5; color: ${MUTE}; width: 130px; margin-left: 8px`)}>{S.draft ? 'Or fabric' : 'Fabric'} to your own specification.</div>
              </div>
            ))}
            {group('04', 'Size', 'Project orders', <div style={st('font-size: 13px; line-height: 1.6; max-width: 400px')}>Custom sizes on request for project orders.</div>)}
          </>}
        </div>
        {!tables && <div style={st(`position: absolute; left: 683px; top: 56px; bottom: 92px; width: 1px; background: ${panel.rule}`)} />}
        <div style={st(`width: 440px; box-sizing: border-box; background: ${panel.background}; color: ${panel.ink}; padding: ${tables ? '56px 48px 48px' : '56px 56px 92px 40px'}; display: flex; flex-direction: column`)}>
          <Lb css={`color: ${panel.accent}`}>How to order</Lb>
          <h2 className={c.sf} style={st('margin: 14px 0 8px; font-size: 30px; line-height: 1.15')}>From shortlist to delivery.</h2>
          {S.order_steps.map(([title, text], j) => (
            <div key={j} style={st('display: flex; gap: 16px; align-items: baseline; margin-top: 12px')}>
              <span className={c.sf} style={st(`font-size: 22px; color: ${panel.accent}; width: 18px`)}>{j + 1}</span>
              <div style={st('font-size: 13px; line-height: 1.5')}><strong>{title}.</strong> <span style={{ color: panel.text }}>{text}</span></div>
            </div>
          ))}
          <table className={tables ? `${c.sp} ${c.dk}` : c.sp} style={st('width: 100%; margin-top: 26px')}><SpecRows pairs={terms} thWidth={46} label={panel.label} /></table>
          <div style={st('margin-top: auto; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px')}>
            <div style={st('font-size: 13px; line-height: 1.7')}><Lb css={`color: ${panel.label}; margin-bottom: 6px`}>Sales enquiries</Lb>{contacts}</div>
            <Qr ctx={ctx} />
          </div>
        </div>
        <Footer section="How to order" page={i} right={tables ? 496 : 56} />
      </>, true)
    }

    case 'codes': {
      // a table's code is long, and its top and base are on its own page: its index is code, model, sizes and page
      const heads: [string, number, boolean][] = tables
        ? [['Code', 36, false], ['Model', 26, false], ['Sizes', 28, false], ['Page', 10, true]]
        : [['Code', 20, false], ['Model', 14, false], ['W × D × H in', 22, false], ['Material', 36, false], ['Page', 8, true]]
      const half = Math.ceil(page.items.length / 2)
      const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase()
      const table = (rows: Product[]) => rows.length ? (
        <table className={`${c.sp} ${c.cx}`} style={st('flex: 1; min-width: 0')}>
          <thead><tr>{heads.map(([t, w, right]) => <th key={t} scope="col" style={{ width: `${w}%`, ...(right && { textAlign: 'right' }) }}>{t}</th>)}</tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id}>
                <th scope="row" style={{ fontWeight: 500 }}>{r.code}</th><td>{r.name}</td><td>{(tables ? sizesText(r) : dims(r)?.join(' × ')) || ph('TO CONFIRM')}</td>
                {!tables && <td>{sentence([r.frame, r.material].filter(Boolean).join(', '))}</td>}<td style={{ textAlign: 'right' }}>{pageNo(plan.pageOf[r.id])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <div style={{ flex: 1 }} />
      return sheet(paper, <>
        <div style={st(`position: absolute; left: 56px; top: 56px; width: 1011px; display: flex; justify-content: space-between; color: ${MUTE}`)}><span className={c.lb}>Code index</span><span className={c.lb}>{page.items[0].code} – {page.items.at(-1)!.code}</span></div>
        <div style={st('position: absolute; left: 56px; top: 96px; width: 1011px; display: flex; gap: 44px; align-items: flex-start')}>{table(page.items.slice(0, half))}{table(page.items.slice(half))}</div>
        <Footer section="Code index" page={i} />
      </>)
    }

    case 'back':
      return sheet('#DDD1C4', <>
        <div style={st('position: absolute; left: 0; right: 0; top: 190px; display: flex; flex-direction: column; align-items: center')}>
          <Img src="/catalog-manager/logo-stacked.svg" alt="Best of Exports" style={st('width: 190px; height: auto')} />
          <Rule css="width: 56px; margin: 30px 0 22px" />
          <Lb>Spaces people remember</Lb>
        </div>
        <div style={st('position: absolute; left: 56px; right: 56px; bottom: 48px; display: flex; justify-content: space-between; align-items: flex-end; border-top: 1px solid #b9ab9b; padding-top: 20px; font-size: 13px; line-height: 1.7')}>
          <div><Lb css={`color: ${TERRA_T}; margin-bottom: 6px`}>Visit us</Lb>{lines(S.address)}</div>
          <div><Lb css={`color: ${TERRA_T}; margin-bottom: 6px`}>Sales enquiries</Lb>{contacts}</div>
          <Qr ctx={ctx} />
        </div>
      </>)
  }
}
