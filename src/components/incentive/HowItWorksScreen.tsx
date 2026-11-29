'use client'

// How the incentive works, in plain words, and the words used on the screens explained once. No figures of the real
// scheme are on this page (the repository is public): every number a person needs is on their own My Incentive page.

import { useRouter } from 'next/navigation'
import { IncentivesLayout } from '@/components/layout/IncentivesLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useIncentiveSession } from '@/hooks/useIncentiveSession'
import { GLOSSARY } from '@/lib/incentive/glossary'
import s from './incentive.module.css'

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
