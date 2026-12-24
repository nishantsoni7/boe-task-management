'use client'

// A private page made of blocks (src/lib/incentive/senior/blocks.ts), drawn in the look of the structure page: header
// and headline cards, then its sections. It decides nothing and holds no figure or name: all of it is the stored page.

import type { Block, BlockCard, BlocksPage } from '@/lib/incentive/senior/blocks'
import { HeroArt, SectionArt } from './StructureArt'
import { useInView } from './StructureBody'
import p from './ownerPage.module.css'

const Cards = ({ cards }: { cards: BlockCard[] }) => (
  <div className={`${p.stats} ${p.blockGap}`}>
    {cards.map(c => (
      <div key={c.label} className={`${p.stat} ${c.gold ? p.statGoal : ''}`}>
        <div className={p.statK}>{c.label}</div>
        <div className={p.statV}>{c.value}</div>
        {c.sub && <p className={p.statSub}>{c.sub}</p>}
      </div>
    ))}
  </div>
)

function BlockView({ b }: { b: Block }) {
  switch (b.type) {
    case 'cards': return <Cards cards={b.cards} />
    case 'rows': return (
      <div className={p.blockGap}>
        {b.title && <h3 className={p.blockTitle}>{b.title}</h3>}
        <div className={`${p.panel} ${p.exp}`}>
          {b.rows.map(r => [<div key={`${r.k}-k`} className={p.expK}>{r.k}</div>, <div key={`${r.k}-t`}>{r.text}</div>])}
        </div>
      </div>
    )
    case 'steps': return (
      <ol className={`${p.flow} ${p.blockGap} ${p.blockList}`}>
        {b.steps.map((s, i) => (
          <li key={s.title} className={p.step}><div className={p.stepN} aria-hidden>{i + 1}</div><h3>{s.title}</h3><p>{s.text}</p></li>
        ))}
      </ol>
    )
    case 'box': return (
      <div className={`${p.highlight} ${p.blockGap}`}>
        <b>{b.title}</b><p>{b.text}</p>
        {b.points.length > 0 && <ul>{b.points.map(t => <li key={t}>{t}</li>)}</ul>}
      </div>
    )
    case 'timeline': return (
      <ol className={`${p.timeline} ${p.blockGap} ${p.blockList}`}>{b.parts.map(x => <li key={x.label}><b>{x.label}</b><span>{x.text}</span></li>)}</ol>
    )
    case 'table': return (
      <div className={`${p.panel} ${p.blockGap}`}>
        <div className={p.ph}><h3>{b.title}</h3>{b.note && <p>{b.note}</p>}</div>
        <div className={p.xs} tabIndex={0} role="region" aria-label={b.title}>
          <table className={`${p.g} ${p.blockTable}`}>
            <thead><tr>{b.heads.map((h, i) => <th key={h} scope="col" className={`${i > 0 ? p.gr : ''} ${i === b.mark ? p.tdMark : ''}`}>{h}</th>)}</tr></thead>
            <tbody>{b.rows.map((r, n) => <tr key={n}>{r.map((c, i) => <td key={i} className={`${i > 0 ? p.gr : ''} ${i === b.mark ? p.tdMark : ''}`}>{i === 0 ? <b>{c}</b> : c}</td>)}</tr>)}</tbody>
            {b.foot && <tfoot><tr>{b.foot.map((c, i) => <td key={i} className={i > 0 ? p.gr : ''}><b>{c}</b></td>)}</tr></tfoot>}
          </table>
        </div>
      </div>
    )
  }
}

export function BlocksBody({ page: m }: { page: BlocksPage }) {
  const tabs = [{ id: 'top', label: 'Overview' }, ...m.sections]
  const on = useInView(tabs.map(x => x.id))
  const go = (id: string) => document.getElementById(`sp-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  return (
    <div className={p.wrap}>
      <nav className={p.nav} aria-label="On this page">
        <div className={p.navIn}>
          {tabs.map(x => <button key={x.id} type="button" className={`${p.navLink} ${on === x.id ? p.navOn : ''}`} aria-current={on === x.id ? 'true' : undefined} onClick={() => go(x.id)}>{x.label}</button>)}
        </div>
      </nav>

      <header id="sp-top" className={`${p.hero} ${p.sec}`} style={{ marginTop: 18 }}>
        <div className={p.heroBar} />
        <div className={p.heroBody}>
          <div className={p.heroTop}>
            <div>
              <div className={p.eyebrow}>{m.header.eyebrow}<span className={p.lock}>Private to you</span></div>
              <h1 className={p.title}>{m.header.title}</h1>
              {m.header.lead && <blockquote className={p.welcome}><p>{m.header.lead}</p>{m.header.sign && <footer>{m.header.sign}</footer>}</blockquote>}
            </div>
            <HeroArt className={p.heroArt} />
          </div>
          <Cards cards={m.cards} />
        </div>
      </header>

      {m.sections.map((x, i) => (
        <section key={x.id} id={`sp-${x.id}`} className={p.sec}>
          <div className={p.sh}><span className={p.no}>{i + 1}</span><h2>{x.title}</h2></div>
          {x.heart && <div className={p.heart}><p>{x.heart}</p>{x.art && <SectionArt id={x.art} />}</div>}
          {x.blocks.map((b, n) => <BlockView key={n} b={b} />)}
        </section>
      ))}

      {m.footer && <p className={p.foot}>{m.footer}</p>}
      {m.invite && (
        <section id="offer-invite" className={p.invite} aria-labelledby="offer-invite-title">
          <h2 id="offer-invite-title">{m.invite.title}</h2>
          {m.invite.paras.map(t => <p key={t}>{t}</p>)}
          {m.invite.sign && <p className={p.inviteSign}>{m.invite.sign}</p>}
        </section>
      )}
    </div>
  )
}
