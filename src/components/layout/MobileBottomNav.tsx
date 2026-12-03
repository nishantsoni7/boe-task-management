'use client'

import { useState } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import {
  Home, ClipboardList, Bell, MoreHorizontal,
  CheckSquare, Briefcase, LogOut, UserCog,
} from 'lucide-react'

type NavCounts = { myActive: number; assignedByMeActive: number }

// `profile` is deliberately NOT a prop any more. It existed for the two
// role-derived entries this bar used to carry — Team Performance and the admin
// Settings link — and both have gone: Performance is reached from its own
// launcher card, and administration lives in the Control Center. What is left
// is the same for everybody, so the bar has no reason to know who is looking.
type Props = {
  /** Opt-in: renders the "Notifs" tab. Defaults to false so a module with no
   *  notification system of its own (e.g. Assets & Access, which reuses this
   *  bottom nav) never shows a Task Management notifications tab. */
  showNotifications?: boolean
  /** Where the "Notifs" tab navigates. Only meaningful when
   *  `showNotifications` is true. Defaults to Task Management's own page. */
  notificationsHref?: string
  unreadNotifs?: number
  navCounts?:   NavCounts
  onSignOut:    () => void
  /** task_management.use_follow_ups: adds Follow-ups under More. */
  showFollowUps?: boolean
}

// ─── Nav item ─────────────────────────────────────────────────────────────────

function BottomNavItem({
  label, icon: Icon, active, badge, onClick,
}: {
  label:    string
  icon:     React.ElementType
  active:   boolean
  badge?:   number
  onClick:  () => void
}) {
  const accent = '#B9472E'
  const muted  = '#686D6C'

  return (
    <button
      onClick={onClick}
      style={{
        flex: 1,
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        gap: 3,
        padding: '6px 0',
        border: 'none', background: 'transparent',
        cursor: 'pointer', position: 'relative',
        minHeight: 52,
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      <span style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Icon size={22} strokeWidth={active ? 2.2 : 1.8} color={active ? accent : muted} />
        {(badge ?? 0) > 0 && (
          <span style={{
            position: 'absolute', top: -5, right: -8,
            minWidth: 16, height: 16,
            background: '#B9472E', color: '#fff',
            fontSize: 12, fontWeight: 700,
            borderRadius: 999, display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '0 3px', lineHeight: 1,
          }}>
            {(badge ?? 0) > 99 ? '99+' : badge}
          </span>
        )}
      </span>
      <span style={{
        fontSize: 12, fontWeight: active ? 700 : 500,
        color: active ? accent : muted,
        letterSpacing: '0.01em',
      }}>
        {label}
      </span>
      {active && (
        <span style={{
          position: 'absolute', top: 0, left: '50%', transform: 'translateX(-50%)',
          width: 32, height: 2.5, borderRadius: '0 0 6px 6px',
          background: accent,
        }} />
      )}
    </button>
  )
}

// ─── More sheet item ──────────────────────────────────────────────────────────

function MoreItem({
  label, icon: Icon, accent = '#B9472E', onClick,
}: {
  label:   string
  icon:    React.ElementType
  accent?: string
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      style={{
        width: '100%', display: 'flex', alignItems: 'center', gap: 14,
        padding: '13px 20px',
        border: 'none', background: 'transparent',
        cursor: 'pointer', textAlign: 'left',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      <span style={{
        width: 34, height: 34, borderRadius: 8,
        background: accent + '18',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        flexShrink: 0,
      }}>
        <Icon size={16} strokeWidth={1.8} color={accent} />
      </span>
      <span style={{ fontSize: 14, fontWeight: 500, color: '#303536' }}>{label}</span>
    </button>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

export function MobileBottomNav({
  showNotifications = false, notificationsHref = '/notifications',
  unreadNotifs = 0, navCounts, onSignOut, showFollowUps = false,
}: Props) {
  const [moreOpen, setMoreOpen] = useState(false)

  const router   = useRouter()
  const pathname = usePathname()

  const go = (path: string) => {
    setMoreOpen(false)
    router.push(path)
  }

  const handleSignOut = () => {
    setMoreOpen(false)
    onSignOut()
  }

  const myTasksActive   = pathname.startsWith('/tasks/my') || pathname.startsWith('/tasks/cancelled')
  const notifsActive    = showNotifications && pathname.startsWith(notificationsHref)
  const homeActive      = pathname === '/dashboard'
  const moreActive      = !homeActive && !myTasksActive && !notifsActive

  const myBadge   = navCounts?.myActive   || 0
  const notifBadge = unreadNotifs

  // ── Nav bar height constant (matches CSS) ─────────────────────────────────
  const NAV_H = 56

  return (
    <>
      {/* Overlay — closes "More" sheet */}
      {moreOpen && (
        <div
          onClick={() => setMoreOpen(false)}
          style={{
            position: 'fixed', inset: 0, zIndex: 1001,
            background: 'rgba(0,0,0,0.30)',
          }}
        />
      )}

      {/* "More" sheet — slides up from above the nav bar */}
      <div
        className="boe-mobile-bottom-nav"
        style={{
          position: 'fixed', left: 0, right: 0,
          bottom: NAV_H,
          zIndex: 1002,
          background: '#fff',
          borderRadius: '12px 12px 0 0',
          boxShadow: '0 -4px 28px rgba(0,0,0,0.14)',
          borderTop: '1px solid #F1EEE9',
          transform: moreOpen ? 'translateY(0)' : 'translateY(105%)',
          transition: 'transform 0.25s cubic-bezier(0.32,0.72,0,1)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        {/* Handle */}
        <div style={{ display: 'flex', justifyContent: 'center', padding: '10px 0 4px' }}>
          <div style={{ width: 36, height: 4, borderRadius: 2, background: '#E4DED7' }} />
        </div>

        <div style={{ padding: '6px 0 12px' }}>
          <MoreItem label="Assigned By Me"  icon={CheckSquare} accent="#276247" onClick={() => go('/tasks/assigned-by-me')} />
          {showFollowUps && <MoreItem label="Follow-ups" icon={CheckSquare} accent="#B9472E" onClick={() => go('/tasks/follow-ups')} />}
          <MoreItem label="Assets & Access" icon={Briefcase}   accent="#C48A1A" onClick={() => go('/assets-access')} />

          {/* Account Settings, for everybody — the mobile counterpart of the
              user menu at the foot of the sidebar. It replaces the admin-only
              Settings entry that used to sit here: that one led to the app's
              administration screens, which belong to the Control Center, and
              its only universally useful control was changing your own
              password — which is what /account is.

              TEAM PERFORMANCE IS GONE FROM HERE TOO, and so is the Performance
              tab in the bar below. Performance is its own BOE module with its
              own launcher card and its own access rules; Task Management is no
              longer a second way in. Nothing about that module changed. */}
          <MoreItem label="Account Settings" icon={UserCog} accent="#686D6C" onClick={() => go('/account')} />

          {/* Divider */}
          <div style={{ height: 1, background: '#F1EEE9', margin: '8px 20px' }} />

          <MoreItem label="Sign Out" icon={LogOut} accent="#B42332" onClick={handleSignOut} />
        </div>
      </div>

      {/* Bottom nav bar */}
      <nav
        className="boe-mobile-bottom-nav"
        style={{
          position: 'fixed', bottom: 0, left: 0, right: 0,
          zIndex: 1003,
          background: '#fff',
          borderTop: '1px solid #F1EEE9',
          alignItems: 'stretch',
          height: NAV_H,
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          boxShadow: '0 -1px 8px rgba(0,0,0,0.06)',
        }}
      >
        <BottomNavItem label="Home"        icon={Home}          active={homeActive}    onClick={() => go('/dashboard')} />
        <BottomNavItem label="My Tasks"    icon={ClipboardList} active={myTasksActive} badge={myBadge}    onClick={() => go('/tasks/my')} />
        {showNotifications && (
          <BottomNavItem label="Notifs"    icon={Bell}          active={notifsActive}  badge={notifBadge} onClick={() => go(notificationsHref)} />
        )}
        <BottomNavItem
          label="More"
          icon={MoreHorizontal}
          active={moreActive || moreOpen}
          onClick={() => setMoreOpen(o => !o)}
        />
      </nav>
    </>
  )
}
