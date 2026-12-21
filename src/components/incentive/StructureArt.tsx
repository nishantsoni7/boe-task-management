// Small line drawings for the structure page, in the page's own colours. Decoration only: every one is aria-hidden
// and holds no word or figure. One per section (drawn beside that section's line in the owner's voice) and one for
// the top of the page.

import type { ReactNode } from 'react'
import type { SectionId } from '@/lib/incentive/senior/page'

const RED = '#B9472E'
const GOLD = '#C99A2E'
const BLUE = '#2F5A8A'
const GREEN = '#3E8A63'
const SOFT = '#F8EAE4'
const CREAM = '#FAF0DA'

const Svg = ({ w = 120, h = 90, children, className }: { w?: number; h?: number; children: ReactNode; className?: string }) => (
  <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} className={className} aria-hidden="true" focusable="false" fill="none" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
)

/** The top of the page: a path that climbs past milestones to a flag, under a rising sun. */
export function HeroArt({ className }: { className?: string }) {
  return (
    <Svg w={260} h={190} className={className}>
      <circle cx="196" cy="58" r="30" fill={CREAM} />
      <circle cx="196" cy="58" r="18" fill={GOLD} opacity=".85" />
      <path d="M10 176 L92 92 L130 128 L190 62 L250 176 Z" fill={SOFT} />
      <path d="M70 176 L130 128 L170 150 L210 118 L250 176 Z" fill="#F1D5CB" />
      <path d="M24 170 C60 160 66 138 98 134 S140 120 150 100 S176 80 190 66" stroke={RED} strokeWidth="3" strokeDasharray="2 7" />
      <circle cx="98" cy="134" r="6" fill="#fff" stroke={BLUE} strokeWidth="3" />
      <circle cx="150" cy="100" r="6" fill="#fff" stroke={BLUE} strokeWidth="3" />
      <path d="M190 66 V24" stroke="#303536" strokeWidth="3" />
      <path d="M190 26 L220 34 L190 44 Z" fill={RED} />
      <circle cx="24" cy="170" r="5" fill={RED} />
    </Svg>
  )
}

const art: Partial<Record<SectionId, () => ReactNode>> = {
  // what changes: a small bar becomes a tall one
  changes: () => (
    <Svg>
      <rect x="18" y="52" width="24" height="28" rx="4" fill="#E4DED7" />
      <rect x="74" y="18" width="24" height="62" rx="4" fill={BLUE} />
      <path d="M46 48 C56 30 62 26 70 24" stroke={RED} strokeWidth="3" />
      <path d="M62 20 L71 24 L64 31" stroke={RED} strokeWidth="3" />
      <path d="M10 82 H110" stroke="#CFC8BF" strokeWidth="2" />
    </Svg>
  ),
  // how it works: steps joined in order
  works: () => (
    <Svg>
      <path d="M20 66 C40 66 40 30 60 30 S80 66 100 66" stroke="#CFC8BF" strokeWidth="3" strokeDasharray="3 6" />
      <circle cx="20" cy="66" r="11" fill={SOFT} stroke={RED} strokeWidth="3" />
      <circle cx="60" cy="30" r="11" fill={CREAM} stroke={GOLD} strokeWidth="3" />
      <circle cx="100" cy="66" r="11" fill="#E3ECF5" stroke={BLUE} strokeWidth="3" />
      <path d="M95 66 L99 70 L106 61" stroke={BLUE} strokeWidth="3" />
    </Svg>
  ),
  // what you can earn: coins stacking higher
  earn: () => (
    <Svg>
      {[0, 1].map(i => <ellipse key={`a${i}`} cx="30" cy={72 - i * 9} rx="16" ry="6" fill={CREAM} stroke={GOLD} strokeWidth="2.5" />)}
      {[0, 1, 2, 3].map(i => <ellipse key={`b${i}`} cx="62" cy={72 - i * 9} rx="16" ry="6" fill={CREAM} stroke={GOLD} strokeWidth="2.5" />)}
      {[0, 1, 2, 3, 4, 5].map(i => <ellipse key={`c${i}`} cx="94" cy={72 - i * 9} rx="16" ry="6" fill={CREAM} stroke={GOLD} strokeWidth="2.5" />)}
      <path d="M86 12 L94 4 L102 12" stroke={RED} strokeWidth="3" />
    </Svg>
  ),
  // the pod bonus: a cup
  bonus: () => (
    <Svg>
      <path d="M40 14 H80 V38 C80 54 70 62 60 62 C50 62 40 54 40 38 Z" fill={CREAM} stroke={GOLD} strokeWidth="3" />
      <path d="M40 22 H28 C28 36 34 42 42 44 M80 22 H92 C92 36 86 42 78 44" stroke={GOLD} strokeWidth="3" />
      <path d="M60 62 V72 M46 80 H74" stroke={GOLD} strokeWidth="3" />
      <path d="M60 26 L63 33 L70 33 L64 38 L66 45 L60 41 L54 45 L56 38 L50 33 L57 33 Z" fill={RED} />
    </Svg>
  ),
  // your role, as one of the owners: a key
  owner: () => (
    <Svg>
      <circle cx="40" cy="45" r="18" fill={SOFT} stroke={RED} strokeWidth="3" />
      <circle cx="40" cy="45" r="6" fill="#fff" stroke={RED} strokeWidth="3" />
      <path d="M58 45 H100 M88 45 V58 M98 45 V54" stroke={RED} strokeWidth="3" />
    </Svg>
  ),
  // what we expect: a target, hit
  expect: () => (
    <Svg>
      <circle cx="56" cy="46" r="32" fill={SOFT} />
      <circle cx="56" cy="46" r="22" fill="#fff" stroke={RED} strokeWidth="3" />
      <circle cx="56" cy="46" r="10" fill={RED} />
      <path d="M100 10 L60 44" stroke="#303536" strokeWidth="3" />
      <path d="M96 6 L106 4 L104 14" stroke="#303536" strokeWidth="3" />
    </Svg>
  ),
  // working together: one senior joined to the juniors
  pods: () => (
    <Svg>
      <path d="M60 34 L28 62 M60 34 L60 64 M60 34 L92 62" stroke="#CFC8BF" strokeWidth="3" />
      <circle cx="60" cy="20" r="9" fill={RED} />
      <path d="M46 44 C46 34 74 34 74 44" fill={RED} />
      {[28, 60, 92].map((x, i) => (
        <g key={x}>
          <circle cx={x} cy="62" r="7" fill={[BLUE, GOLD, GREEN][i]} />
          <path d={`M${x - 11} 82 C${x - 11} 72 ${x + 11} 72 ${x + 11} 82`} fill={[BLUE, GOLD, GREEN][i]} />
        </g>
      ))}
    </Svg>
  ),
  // your growth: steps up to a flag
  growth: () => (
    <Svg>
      <path d="M10 80 H34 V62 H58 V44 H82 V26 H106" stroke={GREEN} strokeWidth="3" />
      <path d="M10 80 H34 V62 H58 V44 H82 V26 H106 V84 H10 Z" fill="#E8F2EC" />
      <path d="M100 26 V4" stroke="#303536" strokeWidth="3" />
      <path d="M100 6 L114 10 L100 15 Z" fill={RED} />
      <circle cx="70" cy="36" r="5" fill={GOLD} />
    </Svg>
  ),
  // a note from us: a letter with a heart seal
  note: () => (
    <Svg>
      <rect x="18" y="20" width="84" height="56" rx="6" fill="#fff" stroke={RED} strokeWidth="3" />
      <path d="M20 24 L60 54 L100 24" stroke={RED} strokeWidth="3" />
      <path d="M60 46 C55 40 47 44 50 50 C52 54 60 59 60 59 C60 59 68 54 70 50 C73 44 65 40 60 46 Z" fill={RED} />
    </Svg>
  ),
}

/** The drawing for a section, or nothing. */
export function SectionArt({ id }: { id: SectionId }) {
  const a = art[id]
  return a ? <>{a()}</> : null
}
