'use client'

import { useQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { guideFilesHref, guidePdfHref } from '@/lib/guides/guides'
import type { Guide, GuideBlock, GuidePicture, GuideSection } from '@/lib/guides/types'
import s from './guideView.module.css'

// THE WORKING GUIDE, drawn as a page (Sales: Lead Management, Orders: Order Management).
//
// The words come from src/lib/guides/*Guide.ts. The pictures are private files: /api/guides/<key> answers once with
// short-lived storage links (after the module-entry check), and each picture loads from its link. While the links are on
// their way a picture's frame is already the right size, so nothing jumps; if they never arrive the words still read on
// their own and a small notice says the pictures are missing.
//
// ON A PHONE a screenshot is small, so each one is a link to the full-size file in a new tab, where it can be zoomed.

type Files = Record<string, string>

function useGuideFiles(guide: Guide) {
  return useQuery({
    queryKey: ['guide-files', guide.key],
    queryFn: async (): Promise<Files> => {
      const res = await fetch(guideFilesHref(guide.key), { credentials: 'same-origin' })
      if (!res.ok) throw new Error(`guide files ${res.status}`)
      return ((await res.json()) as { files?: Files }).files ?? {}
    },
    // The links last two hours; reuse them for one.
    staleTime: 60 * 60 * 1000,
    retry: 1,
  })
}

function Picture({ pic, files, waiting }: { pic: GuidePicture; files: Files | undefined; waiting: boolean }) {
  const url = files?.[pic.file]
  return (
    <figure className={s.shot}>
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer" title="Open the picture full size">
          {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed storage link, not a build-time asset */}
          <img src={url} alt={pic.alt} width={pic.w} height={pic.h} loading="lazy" decoding="async" />
        </a>
      ) : (
        <div className={s.shotWait} style={{ aspectRatio: `${pic.w} / ${pic.h}` }} role="img" aria-label={pic.alt}>
          {waiting ? '' : 'Picture not available'}
        </div>
      )}
    </figure>
  )
}

function Blocks({ blocks, files, waiting }: { blocks: GuideBlock[]; files: Files | undefined; waiting: boolean }) {
  return (
    <>
      {blocks.map((block, i) => {
        switch (block.kind) {
          case 'points':
            return (
              <div key={i} className={s.col}>
                {block.heading && <h3 className={s.headingSmall}>{block.heading}</h3>}
                <ol className={s.points}>
                  {block.items.map((item, n) => (
                    <li key={n} className={s.point}>
                      {block.numbered && <span className={s.num} aria-hidden="true">{n + 1}</span>}
                      <p className={s.pointText}>{item.lead && <b>{item.lead}</b>}{item.lead && item.text ? ' ' : ''}{item.text}</p>
                    </li>
                  ))}
                </ol>
              </div>
            )
          case 'cards':
            return (
              <div key={i} className={s.cards}>
                {block.items.map((card, n) => (
                  <div key={n} className={`${s.card}${card.highlight ? ` ${s.cardHot}` : ''}`}>
                    {block.numbered && <span className={s.num} aria-hidden="true">{n + 1}</span>}
                    {card.tone
                      ? <span className={`${s.pill} ${s[`tone_${card.tone}`]}`}>{card.title}</span>
                      : <h3 className={s.cardTitle}>{card.title}</h3>}
                    <p className={s.cardText}>{card.text}</p>
                    {card.tag && <span className={s.tag}>{card.tag}</span>}
                  </div>
                ))}
              </div>
            )
          case 'table':
            return (
              <div key={i} className={s.tableWrap}>
                <table className={s.table}>
                  <thead><tr>{block.head.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
                  <tbody>{block.rows.map((row, n) => <tr key={n}>{row.map((cell, c) => <td key={c}>{cell}</td>)}</tr>)}</tbody>
                </table>
              </div>
            )
          case 'compare':
            return (
              <div key={i} className={s.compare}>
                {[block.old, block.now].map(side => (
                  <div key={side.label} className={s.side}>
                    <span className={s.pill}>{side.label}</span>
                    <Picture pic={side.picture} files={files} waiting={waiting} />
                    {side.lines.map(line => <p key={line} className={s.sideLine}>{line}</p>)}
                  </div>
                ))}
              </div>
            )
          case 'example':
            return (
              <div key={i} className={s.example}>
                <p className={s.good}><span className={s.exampleLabel}>Good update</span>{block.good}</p>
                <p className={s.poor}><span className={s.exampleLabel}>Poor update</span>{block.poor}</p>
              </div>
            )
          case 'text':
            return <p key={i} className={s.text}>{block.text}</p>
          case 'callout':
            return <p key={i} className={s.callout}>{block.text}</p>
          case 'statement':
            return (
              <div key={i} className={s.col}>
                <p className={s.statement}>{block.text}</p>
                <p className={s.text}>{block.sub}</p>
              </div>
            )
          case 'bignum':
            return <p key={i} className={s.bignum}>{block.value}</p>
        }
      })}
    </>
  )
}

function Section({ section, files, waiting }: { section: GuideSection; files: Files | undefined; waiting: boolean }) {
  const pic = section.picture
  const body = <Blocks blocks={section.blocks} files={files} waiting={waiting} />
  return (
    <section id={`guide-${section.id}`} className={s.section} aria-labelledby={`guide-${section.id}-title`}>
      <div>
        <p className={s.eyebrow}>{section.eyebrow}</p>
        <h2 id={`guide-${section.id}-title`} className={s.title}>{section.title}</h2>
      </div>
      {pic && !pic.top ? (
        <div className={s.split}>
          <div className={s.col}>
            <Picture pic={pic} files={files} waiting={waiting} />
            {pic.note && <p className={s.callout}>{pic.note}</p>}
          </div>
          <div className={s.col}>{body}</div>
        </div>
      ) : (
        <>
          {pic && <Picture pic={pic} files={files} waiting={waiting} />}
          {body}
        </>
      )}
    </section>
  )
}

function DownloadButton({ guide }: { guide: Guide }) {
  return (
    <a className="boe-btn boe-btn-primary" href={guidePdfHref(guide.key)}>
      <Download size={15} strokeWidth={2.2} aria-hidden="true" />
      Download PDF
    </a>
  )
}

export function GuideView({ guide }: { guide: Guide }) {
  const files = useGuideFiles(guide)
  const waiting = files.isPending

  return (
    <div className={s.guide}>
      <div className={`${s.top} ${s.intro}`}>
        <div>
          <p className={s.tagline}>{guide.tagline}</p>
          <p className={s.audience}>{guide.audience}</p>
        </div>
        <div className={s.download}>
          <DownloadButton guide={guide} />
          <span className={s.downloadHint}>Saves to your Downloads folder as “{guide.pdfName}”.</span>
        </div>
        <nav aria-label="In this guide">
          <p className={s.tocTitle}>In this guide</p>
          <ol className={s.toc}>
            {guide.sections.map(section => (
              <li key={section.id}><a href={`#guide-${section.id}`}>{section.title}</a></li>
            ))}
          </ol>
        </nav>
        {files.isError && <p className={s.notice} role="status">The pictures could not be loaded right now. The words below are complete; reload the page to try the pictures again.</p>}
      </div>

      {guide.sections.map(section => (
        <Section key={section.id} section={section} files={files.data} waiting={waiting} />
      ))}

      <div className={s.closing}>
        <p className={s.closingText}>{guide.closing}</p>
        <DownloadButton guide={guide} />
      </div>
    </div>
  )
}
