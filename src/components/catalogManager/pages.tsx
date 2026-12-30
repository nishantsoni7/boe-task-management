// The pages of the printed catalogue, one component per kind of page. EVERY NUMBER HERE IS THE APPROVED ARTWORK
// (the Signature layout, owner, 30 Dec 2026): the style strings are copied from it as they were drawn. Do not tidy them.
// What goes on which page is decided in lib/catalogManager/catalog.ts (planBook); this file only draws.

import type { CSSProperties, ReactNode } from 'react'
import {
  cm, cropOf, cropStyle, dims, extraSpecs, fitCrop, pageNo, photoOf,
  type FrameKey, type PagePlan, type Pair, type Photo, type Plan, type Product, type SectionPlan, type Settings,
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
        <div style={st('flex: 1; position: relative')}>
          <Framed ctx={ctx} photo={photo} frame="card" ratio={606 / 794} big css="width: 100%; height: 100%" alt={cover ? `${cover.name} Chair` : ''} />
          {cover && (
            <div style={st(`position: absolute; right: 28px; bottom: 28px; background: ${IVORY}; padding: 12px 16px; color: ${INK}`)}>
              <Lb css={`color: ${TERRA_T}`}>On the cover</Lb>
              <div style={st('font-size: 13px; margin-top: 4px')}>{cover.name} Chair · {cover.code}</div>
            </div>
          )}
        </div>
      </>, true)
    }

    case 'about': {
      const a = S.about
      return sheet(BEIGE, <>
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
      return sheet(BEIGE, <>
        <div style={st('position: absolute; left: 56px; top: 56px; width: 250px')}>
          <Lb css={`color: ${MUTE}`}>Contents</Lb>
          <Rule css="width: 40px; margin-top: 12px" />
          <h1 className={c.sf} style={st('margin: 24px 0 0; font-size: 40px; line-height: 1.12')}>The range at a glance</h1>
          <p style={st(`margin: 16px 0 22px; font-size: 13px; line-height: 1.6; color: ${MUTE}`)}>Chairs are grouped by how they are made, so similar designs sit together. Every design carries a code: quote it when you enquire and we will know exactly which chair you mean.</p>
          {line('About Best of Exports', 2)}{line('Visual index', plan.indexPage)}{line('Finishes & how to order', plan.orderPage)}{line('Code index', plan.codesPage)}
        </div>
        <div style={st(`position: absolute; left: 356px; top: 56px; width: 711px; display: grid; grid-template-columns: repeat(${Math.max(plan.sections.length, 3)}, minmax(0, 1fr)); gap: 24px`)}>
          {plan.sections.map(s => (
            <div key={s.id}>
              {s.photo_path
                ? <Fill src={ctx.url(s.photo_path)} css="width: 100%; aspect-ratio: 4 / 5" alt={s.name} />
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
      return sheet(BEIGE, <>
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
      return sheet(BEIGE, <>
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
      return sheet(BEIGE, <>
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
      return sheet(BEIGE, <>
        <div style={st('flex: 1; box-sizing: border-box; padding: 56px 48px 0 56px')}>
          <Lb css={`color: ${MUTE}`}>Finishes &amp; customisation</Lb>
          <Rule css="width: 40px; margin-top: 12px" />
          <h1 className={c.sf} style={st('margin: 22px 0 0; font-size: 44px; line-height: 1.1')}>Made to order,<br />in your colours.</h1>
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
      const heads: [string, number, boolean][] = [['Code', 20, false], ['Model', 14, false], ['W × D × H in', 22, false], ['Material', 36, false], ['Page', 8, true]]
      const half = Math.ceil(page.items.length / 2)
      const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase()
      const table = (rows: Product[]) => rows.length ? (
        <table className={`${c.sp} ${c.cx}`} style={st('flex: 1; min-width: 0')}>
          <thead><tr>{heads.map(([t, w, right]) => <th key={t} scope="col" style={{ width: `${w}%`, ...(right && { textAlign: 'right' }) }}>{t}</th>)}</tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id}>
                <th scope="row" style={{ fontWeight: 500 }}>{r.code}</th><td>{r.name}</td><td>{dims(r)?.join(' × ') ?? ph('TO CONFIRM')}</td>
                <td>{sentence([r.frame, r.material].filter(Boolean).join(', '))}</td><td style={{ textAlign: 'right' }}>{pageNo(plan.pageOf[r.id])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <div style={{ flex: 1 }} />
      return sheet(BEIGE, <>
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
