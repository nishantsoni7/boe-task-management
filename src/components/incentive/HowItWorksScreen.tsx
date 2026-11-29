'use client'

// How the incentive works, in plain words, and the words used on the screens explained once. No figures of the real
// scheme are on this page (the repository is public): every number a person needs is on their own My Incentive page.

import { useRouter } from 'next/navigation'
import { IncentivesLayout } from '@/components/layout/IncentivesLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useIncentiveSession } from '@/hooks/useIncentiveSession'
import s from './incentive.module.css'

export const GLOSSARY: { term: string; meaning: string }[] = [
  { term: 'Order value', meaning: 'What your incentive is worked out on: the order’s Product Value, less any middleman commission and any short payment. Fabric, packing, transport and GST never count.' },
  { term: 'Target', meaning: 'The first part of each month’s sales earns no incentive. It is a fixed amount for you each month. Orders are used against it in the order their first advance was paid; the orders after that start to earn.' },
  { term: 'Band', meaning: 'A level, set by how much you sell in the month. The higher your sales, the higher your band. Your band can still change until the month closes, for example when an order is cancelled.' },
  { term: 'Cap', meaning: 'The most one order can earn. Your band sets it, so a higher band lifts the cap on every order of the month, not only on the new ones.' },
  { term: 'Client kind, new or repeat', meaning: 'What kind of client bought, and whether we had sold to them before. Each combination pays a different share of the order value. Your approver checks your choice against the order.' },
  { term: 'Senior help and credit', meaning: 'When a senior in your pod helped you win an order, you earn a reduced share of it and the senior’s sales get a credit for it. A credit counts towards the senior’s target and band. It is not money paid to the senior.' },
  { term: 'Details needed', meaning: 'The order has no client kind yet. It still counts towards your target and band, but it earns nothing until you add its details and the approver approves them.' },
  { term: 'Coming, not final', meaning: 'A figure worked out from details that the approver has not approved yet. It is for planning and can change.' },
  { term: 'Coming', meaning: 'Approved details, but the order has not shipped yet. It is paid once the order has shipped.' },
  { term: 'Ready to be paid', meaning: 'Approved details and the order has shipped. There is no fixed pay day: ask for it when you want it and it is paid.' },
  { term: 'Advance', meaning: 'The first payment the client made for the order, confirmed by Finance. It decides which month the order counts in. It has nothing to do with an advance on your own pay.' },
]

export default function HowItWorksScreen() {
  const { profile, loading, signOut } = useIncentiveSession()
  const router = useRouter()
  if (loading) return <LoadingScreen />
  return (
    <IncentivesLayout profile={profile} title="How it works" subtitle="The words used on these screens" onSignOut={signOut}>
      <div className={s.page}>
        <section className={s.panel} aria-label="The idea">
          <div className={s.formSection}>
            <h2>The idea in four steps</h2>
            <ol style={{ margin: 0, paddingLeft: 20, color: '#4C5352', lineHeight: 1.6 }}>
              <li>When Finance confirms the first payment of an order, it counts in that month for you.</li>
              <li>You add its details: the client kind, new or repeat, and whether a senior helped. Your approver checks them.</li>
              <li>The first part of your month’s sales (your target) earns nothing. The rest earns a share of the order value, up to the cap for your band.</li>
              <li>Once the order has shipped and the details are approved, the incentive is ready: ask for it when you want it.</li>
            </ol>
            <div className={s.small}>Your own figures, step by step for each order, are on My Incentive.</div>
            <button className={s.lnk} type="button" onClick={() => router.push('/my-incentive')} style={{ textAlign: 'left' }}>Back to My Incentive</button>
          </div>
        </section>
        <section className={s.panel} aria-label="Words used here">
          <div className={s.sectionHead}><h2>Words used here, explained</h2></div>
          <dl className={s.glossary}>
            {GLOSSARY.map(g => (
              <div key={g.term}>
                <dt>{g.term}</dt>
                <dd>{g.meaning}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </IncentivesLayout>
  )
}
