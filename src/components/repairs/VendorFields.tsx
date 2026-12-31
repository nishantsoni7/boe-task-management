'use client'

import { SKILLS, showPhone, type Vendor } from '@/lib/repairs/repairs'
import styles from './repairs.module.css'

/** One vendor's fields, on the Vendors page and inside a repair plan (there the city is the issue's own). */
export function VendorFields({ vendor, cities }: { vendor?: Vendor; cities?: string[] }) {
  return (
    <>
      <div className={styles.pair}>
        <label className={styles.field}>Name<input className="boe-input" name="name" maxLength={120} defaultValue={vendor?.name} /></label>
        <label className={styles.field}>Phone<input className="boe-input" name="phone" type="tel" inputMode="tel" defaultValue={vendor && showPhone(vendor.phone)} /></label>
      </div>
      {cities && (
        <label className={styles.field}>
          City
          <input className="boe-input" name="city" maxLength={80} list="repair-cities" defaultValue={vendor?.city} />
          <datalist id="repair-cities">{cities.map(c => <option key={c} value={c} />)}</datalist>
        </label>
      )}
      <fieldset className={styles.skills}>
        <legend>Good at</legend>
        {SKILLS.map(s => <label key={s}><input type="checkbox" name="skills" value={s} defaultChecked={vendor?.skills.includes(s)} />{s}</label>)}
      </fieldset>
      <label className={styles.field}>
        Short brief (optional)
        <textarea className="boe-input" name="brief" rows={2} maxLength={1000} defaultValue={vendor?.brief ?? ''} placeholder="What they are good at, how fast, what they need from us" />
      </label>
    </>
  )
}
