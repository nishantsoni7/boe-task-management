// "Make staff" (Hiring piece 4b): the candidate page hands the person's name, phone and email to Control Center's
// Add member dialog through this tab's sessionStorage, not the address bar, so no personal detail sits in a URL or
// a server log. The dialog takes it once and it is gone.

const KEY = 'boe:hiring:make-staff'

export type StaffPrefill = { full_name: string; phone: string; email: string }

export function giveStaffPrefill(p: StaffPrefill): void {
  try { window.sessionStorage.setItem(KEY, JSON.stringify(p)) } catch { /* private mode: the form just opens empty */ }
}

export function takeStaffPrefill(): StaffPrefill | null {
  try {
    const raw = window.sessionStorage.getItem(KEY)
    window.sessionStorage.removeItem(KEY)
    if (!raw) return null
    const p = JSON.parse(raw) as Partial<StaffPrefill>
    return { full_name: String(p.full_name ?? ''), phone: String(p.phone ?? ''), email: String(p.email ?? '') }
  } catch {
    return null
  }
}
