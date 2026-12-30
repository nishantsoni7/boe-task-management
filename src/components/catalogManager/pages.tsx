// The pages of the printed catalogue, one component per kind of page. EVERY NUMBER HERE IS THE APPROVED ARTWORK
// (the Signature layout, owner, 30 Dec 2026): the style strings are copied from it as they were drawn. Do not tidy them.
// What goes on which page is decided in lib/catalogManager/catalog.ts (planBook); this file only draws.
//
// A tables catalogue has its own pages (design, tiles, guide, finishes and its opener), drawn to the version 3 mock-up
// the owner approved the same day ("Build it"): one grid on every page, a 272 px text column and a 667 px picture
// column, no bands, tabs or boxes. Their numbers are that artwork's too.

import type { CSSProperties, ReactNode } from 'react'
import {
  FRAMES, PAGE_COLOUR, SIZE_PHOTO_WIDTH, benchOf, cm, cropOf, cropStyle, dims, extraSpecs, fitCrop, pageNo, photoOf, sizePhoto, sizesText, tableSizes, topText,
  type FrameKey, type PagePlan, type Pair, type Photo, type Plan, type Product, type SectionPlan, type Settings, type Size,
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

const Tab = ({ text }: { text: string }) => (
  <div style={st(`position: absolute; right: 0; top: 96px; width: 28px; padding: 16px 0; background: ${TERRA}; color: #fff; writing-mode: vertical-rl; font-size: 12px; line-height: 28px; letter-spacing: .18em; text-transform: uppercase; font-weight: 500`)}>{text}</div>
)

const Dot = ({ colour, size = 24 }: { colour: string; size?: number }) =>
  <span style={st(`width: ${size}px; height: ${size}px; border-radius: 50%; background: ${colour}; box-shadow: inset 0 0 0 1px rgba(0,0,0,.2); display: block`)} />

const Swatches = ({ title, list, size = 24 }: { title: string; list: Pair[]; size?: number }) => (
  <div><Lb css={`color: ${MUTE}`}>{title}</Lb><div style={st('display: flex; gap: 8px; margin-top: 9px')}>{list.map(([colour], i) => <Dot key={i} colour={colour} size={size} />)}</div></div>
)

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

  switch (page.kind) {
    case 'cover': {
      const cover = plan.ordered.find(p => p.code === S.cover_code) ?? plan.ordered[0]
      const photo = cover && (photoOf(cover, 'angle') ?? photoOf(cover, 'front'))
      return sheet(DARK, <>
        <div style={st(`width: 517px; box-sizing: border-box; padding: 56px 48px 48px 56px; display: flex; flex-direction: column; color: ${IVORY}`)}>
          <Img src="/catalog-manager/logo-light.svg" alt="Best of Exports" style={st('width: 190px; height: auto')} />
          <div style={st('margin-top: auto')}>
            <Lb css="color: #E08A75">{S.year} Product Catalogue</Lb>
            <h1 className={c.sf} style={st('margin: 18px 0 0; font-size: 66px; line-height: 1.05')}>{S.title || ph('TITLE')}</h1>
            <Rule css="width: 56px; margin: 26px 0 22px" />
            <p style={st('margin: 0; font-size: 15px; line-height: 1.6; color: #D8D1C7; max-width: 350px')}>{S.tagline}</p>
          </div>
          <div style={st('margin-top: 52px; display: flex; justify-content: space-between; border-top: 1px solid #565b5e; padding-top: 18px')}>
            <div><Lb css="color: #B9B2A8">Range</Lb><div style={st('font-size: 14px; margin-top: 6px')}>{plan.ordered.length} designs · {plan.sections.length} collections</div></div>
            <div><Lb css="color: #B9B2A8">Made in</Lb><div style={st('font-size: 14px; margin-top: 6px')}>Jodhpur, India</div></div>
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
                <span className={c.sf} style={st(`font-size: 26px; color: ${TERRA_T}`)}>{s.num}</span><span className={c.sf} style={st('font-size: 26px; line-height: 1.15')}>{s.name}</span>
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
      const fact = (k: string, v: ReactNode) => <div><Lb css="color: #B9B2A8">{k}</Lb><div style={st('font-size: 14px; margin-top: 6px')}>{v}</div></div>
      return sheet(DARK, <>
        <div style={st(`width: 517px; box-sizing: border-box; padding: 56px 48px 48px 56px; display: flex; flex-direction: column; color: ${IVORY}`)}>
          <Lb css="color: #B9B2A8">Collection</Lb>
          <div style={st('margin-top: auto')}>
            <div className={c.sf} style={st('font-size: 96px; line-height: 1; color: #E08A75')}>{s.num}</div>
            <h1 className={c.sf} style={st('margin: 12px 0 0; font-size: 54px; line-height: 1.08')}>{s.name}</h1>
            <Rule css="width: 56px; margin: 22px 0 18px" />
            <p style={st('margin: 0 0 18px; font-size: 15px; line-height: 1.6; color: #D8D1C7; max-width: 350px')}>{s.intro}</p>
            {s.groups.map(g => (
              <div key={g.id} style={st('display: flex; justify-content: space-between; padding: 7px 0; border-bottom: 1px solid #565b5e; font-size: 14px; color: #D8D1C7')}><span>{g.name}</span><span>{pageNo(g.page)}</span></div>
            ))}
          </div>
          <div style={st('margin-top: 34px; display: flex; gap: 48px; white-space: nowrap')}>{fact('Designs', s.count)}{fact('Pages', `${pageNo(s.page + 1)} – ${pageNo(s.last)}`)}</div>
        </div>
        <div style={st('flex: 1; position: relative')}>
          {s.photo_path
            ? <Fill src={ctx.url(s.photo_path, true)} css="width: 100%; height: 100%" alt={s.name} />
            : <Framed ctx={ctx} photo={photo} frame="card" ratio={606 / 794} big css="width: 100%; height: 100%" alt={s.name} />}
        </div>
      </>, true)
    }

    case 'hero': {
      const { product: r, section: s, group } = page
      const d = dims(r)
      const spec: Pair[] = ([
        ['Size W × D × H', d ? `${d.join(' × ')} in` : ph('SIZE TO CONFIRM')], ['Metric', d ? `${d.map(cm).join(' × ')} cm` : ''],
        ['Seat height', r.seat_height_in ? `${Number(r.seat_height_in)} in` : ph('00 in')], ['Frame', r.frame], [s.options === 'weave' ? 'Weave' : 'Material', r.material],
        ...extraSpecs(r.extra_spec),
        ['Weight', r.weight_kg ? `${Number(r.weight_kg)} kg` : ph('00 kg')], ['Stacking', r.stackable === null ? ph('YES / NO') : r.stackable ? 'Yes' : 'No'],
      ] as Pair[]).filter(([, v]) => v)
      const angle = photoOf(r, 'angle')
      return sheet(paper, <>
        <Framed ctx={ctx} photo={photoOf(r, 'front')} frame="tall" ratio={470 / 794} big css="position: absolute; left: 0; top: 0; width: 470px; height: 794px" alt={`${r.name} Chair, front view`} />
        <div style={st('position: absolute; left: 526px; top: 56px; width: 513px; display: flex; flex-direction: column')}>
          <div style={st(`display: flex; justify-content: space-between; color: ${MUTE}`)}><span className={c.lb}>{s.num} · {s.name}</span><span className={c.lb}>{group.name}</span></div>
          <Lb css={`color: ${TERRA_T}; margin-top: 32px; font-size: 13px`}>{r.code}</Lb>
          <h1 className={c.sf} style={st('margin: 6px 0 0; font-size: 56px; line-height: 1.05')}>{r.name} Chair</h1>
          <p style={st(`margin: 10px 0 0; font-size: 14px; line-height: 1.6; color: ${MUTE}`)}>{r.description}</p>
          <div style={st('display: flex; gap: 28px; margin-top: 22px; align-items: flex-start')}>
            <table className={c.sp} style={st('width: 322px')}><SpecRows pairs={spec} /></table>
            {angle && (
              <div style={st('width: 163px')}>
                <Framed ctx={ctx} photo={angle} frame="card" ratio={163 / 207} css="width: 163px; height: 207px" alt={`${r.name} Chair, three-quarter view`} />
                <div style={st(`font-size: 12px; color: ${MUTE}; margin-top: 6px`)}>Three-quarter view</div>
              </div>
            )}
          </div>
          <div style={st('display: flex; gap: 36px; margin-top: 30px; align-items: flex-end')}>
            {s.options === 'weave'
              ? <><Swatches title="Frame colour" list={S.frame_colours.slice(0, 4)} /><Swatches title="Weave" list={S.weave_colours.slice(0, 4)} /></>
              : <Swatches title="Frame colour" list={S.frame_colours} />}
            <div style={st(`flex: 1; font-size: 12px; line-height: 1.5; color: ${MUTE}`)}>Made to order in your colours. See Finishes, p. {pageNo(plan.orderPage)}.</div>
          </div>
          <div style={st(`margin-top: 30px; background: ${DARK}; color: ${IVORY}; padding: 16px 20px; display: flex; justify-content: space-between; align-items: center; gap: 16px; font-size: 13px`)}>
            <span>To quote, send <strong>{r.code}</strong> + quantity</span><span style={st('font-weight: 500; white-space: nowrap')}>WhatsApp {S.whatsapp}</span>
          </div>
        </div>
        <Tab text={`${s.num} ${s.name}`} />
        <Footer section={s.name} page={i} left={526} />
      </>)
    }

    case 'range': {
      const { section: s, group } = page
      const size = (r: Product) => {
        const d = dims(r)
        if (!d) return <div style={{ color: MUTE }}>{ph('SIZE TO CONFIRM')}</div>
        return d.map((x, j) => <div key={j}><span style={st(`display: inline-block; width: 18px; color: ${MUTE}`)}>{'WDH'[j]}</span>{x} in · {cm(x)} cm</div>)
      }
      return sheet(paper, <>
        <div style={st('position: absolute; left: 56px; top: 44px; width: 983px; display: flex; justify-content: space-between; align-items: flex-end')}>
          <div><Lb css={`color: ${MUTE}`}>{s.num} · {s.name}</Lb><h1 className={c.sf} style={st('margin: 6px 0 0; font-size: 28px; line-height: 34px')}>{group.name}</h1></div>
          <span className={c.lb} style={st(`color: ${MUTE}; padding-bottom: 6px`)}>{page.of > 1 && `${page.n} of ${page.of} · `}Overall size · W × D × H</span>
        </div>
        <div style={st('position: absolute; left: 56px; top: 116px; width: 983px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 24px')}>
          {page.items.map(r => (
            <div key={r.id} style={st('display: flex; gap: 16px')}>
              <Framed ctx={ctx} photo={photoOf(r, 'front')} frame="card" ratio={180 / 229} css="width: 180px; height: 229px; flex: none" alt={`${r.name} Chair`} />
              <div>
                <Lb css={`color: ${TERRA_T}`}>{r.code}</Lb><div className={c.sf} style={st('font-size: 24px; line-height: 30px; margin-top: 4px')}>{r.name}</div>
                <div style={st('font-size: 12px; line-height: 19px; margin-top: 10px')}>{size(r)}</div>
                <div style={st(`font-size: 12px; line-height: 18px; color: ${MUTE}; margin-top: 10px`)}>{lines([r.frame && `${r.frame} frame`, r.material].filter(Boolean))}</div>
              </div>
            </div>
          ))}
        </div>
        <div style={st('position: absolute; left: 56px; top: 628px; width: 983px; box-sizing: border-box; background: #E0D7CB; padding: 16px 24px; display: flex; align-items: center; gap: 40px')}>
          <div style={st('width: 250px')}><div className={c.sf} style={st('font-size: 22px; line-height: 1.2')}>Options for this family</div><div style={st(`font-size: 12px; color: ${MUTE}; margin-top: 4px`)}>Made-to-order colours. See p. {pageNo(plan.orderPage)}.</div></div>
          <Swatches title="Frame colour" list={S.frame_colours} size={26} />
          {s.options === 'weave' && <Swatches title="Weave" list={S.weave_colours} size={26} />}
          {s.options === 'upholstery' && <div style={st('width: 190px')}><Lb css={`color: ${MUTE}`}>Upholstery</Lb><div style={st('font-size: 12px; line-height: 1.5; margin-top: 8px')}>Fabrics to your specification.</div></div>}
          <div style={st('margin-left: auto; text-align: right')}><Lb css={`color: ${TERRA_T}`}>Enquire</Lb><div style={st('font-size: 14px; font-weight: 500; margin-top: 6px; white-space: nowrap')}>{S.whatsapp}</div></div>
        </div>
        <Tab text={`${s.num} ${s.name}`} />
        <Footer section={s.name} page={i} />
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
        <div style={st(`width: 440px; box-sizing: border-box; background: ${DARK}; color: ${IVORY}; padding: 56px 48px 48px; display: flex; flex-direction: column`)}>
          <Lb css="color: #E08A75">How to order</Lb>
          <h2 className={c.sf} style={st('margin: 14px 0 8px; font-size: 30px; line-height: 1.15')}>From shortlist to delivery.</h2>
          {S.order_steps.map(([title, text], j) => (
            <div key={j} style={st('display: flex; gap: 16px; align-items: baseline; margin-top: 12px')}>
              <span className={c.sf} style={st('font-size: 22px; color: #E08A75; width: 18px')}>{j + 1}</span>
              <div style={st('font-size: 13px; line-height: 1.5')}><strong>{title}.</strong> <span style={{ color: '#D8D1C7' }}>{text}</span></div>
            </div>
          ))}
          <table className={`${c.sp} ${c.dk}`} style={st('width: 100%; margin-top: 26px')}><SpecRows pairs={terms} thWidth={46} label="#B9B2A8" /></table>
          <div style={st('margin-top: auto; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px')}>
            <div style={st('font-size: 13px; line-height: 1.7')}><Lb css="color: #B9B2A8; margin-bottom: 6px">Sales enquiries</Lb>{contacts}</div>
            <Qr ctx={ctx} />
          </div>
        </div>
        <Footer section="How to order" page={i} right={496} />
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
