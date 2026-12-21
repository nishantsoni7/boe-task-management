'use client'

// The one answer for a refused caller and for a page that does not exist: the owner's tools never say which.
import s from './incentive.module.css'

export function NotAvailable() {
  return (
    <div className={s.panel}>
      <div className={s.stateBox}>
        <h2>This page is not available.</h2>
        <p>There is nothing here for you.</p>
      </div>
    </div>
  )
}
