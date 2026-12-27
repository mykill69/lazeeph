import { useCallback, useEffect, useRef, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { api, auth } from '../../lib/api'
import { useConfig } from '../../lib/config'
import { usePoll } from '../../lib/hooks'
import { ago } from '../../lib/format'
import { unlinkPush, useAppManifest, usePush, useServiceWorkerMessages } from '../../lib/push'
import { DemoBadge, Modal, PushStatus, Spinner } from '../../components/ui'
import LogoLoader from '../../components/LogoLoader'
import * as I from '../../components/icons'
import { BrandLockup, LazeeLogo, Sloth } from '../../components/Brand'
import ThemeToggle from '../../components/ThemeToggle'
import { NAV, ROLE_LABEL } from './nav'
import { StaffCtx, can, useStaff, type Staff } from './aui'
import Dashboard from './Dashboard'
import LiveMap from './LiveMap'
import SosConsole from './SosConsole'
import { Applications, Drivers } from './Drivers'
import Bookings from './Bookings'
import Reports from './Reports'
import { Audit, Moderation, PassengerReviews, Settings } from './Settings'
import Team from './Team'
import { BusinessOverview, FoodOrders, Merchants } from './Business'
import { Ads } from './Ads'
import { Riders } from './Riders'
import { DeliveryAnalytics } from './DeliveryAnalytics'
import { Billing, GroupBilling } from './Billing'
import { GroupIncome } from './GroupIncome'
import Platform from './Platform'
import { Income } from './Income'
import ChargeRates from './ChargeRates'
import { TwoFactorGate, TwoFactorPanel } from './TwoFactor'
import { GroupPromos, Promos } from './Promos'
import Announcements from './Announcements'

export default function AdminApp() {
  const [staff, setStaff] = useState<Staff | null>(null)
  const [checking, setChecking] = useState(!!auth.get('admin'))
  useAppManifest('admin')
  useEffect(() => {
    if (!auth.get('admin')) return
    api<Staff>('/me', { scope: 'admin' }).then(setStaff).catch(() => auth.clear('admin')).finally(() => setChecking(false))
    const h = (e: Event) => (e as CustomEvent).detail === 'admin' && setStaff(null)
    window.addEventListener('trisakay:logout', h)
    return () => window.removeEventListener('trisakay:logout', h)
  }, [])
  if (checking) return <LogoLoader tone="console" label="Opening the console" />
  if (!staff) return <Login onDone={setStaff} />
  return <StaffCtx.Provider value={staff}><Shell onLogout={async () => { await unlinkPush('admin'); api('/auth/logout', { method: 'POST', scope: 'admin' }).catch(() => {}); auth.clear('admin'); setStaff(null); window.history.replaceState(null, '', window.location.pathname.replace(/\/admin\/.*$/, '/admin')) }} /></StaffCtx.Provider>
}

function Login({ onDone }: { onDone: (s: Staff) => void }) {
  const { city, platform } = useConfig()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  // Two-step sign-in: the password step returns a short-lived ticket; the authenticator code finishes it.
  const [ticket, setTicket] = useState<string | null>(null)
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setBusy(true); setErr(null)
    const f = new FormData(e.currentTarget)
    try {
      const r = ticket
        ? await api<{ token: string; user: Staff }>('/auth/staff/two-factor', { body: { ticket, code: f.get('code') } })
        : await api<{ token?: string; user?: Staff; two_factor?: boolean; ticket?: string }>('/auth/staff/login', { body: { email: f.get('email'), password: f.get('password') } })
      if ('two_factor' in r && r.two_factor && r.ticket) { setTicket(r.ticket); return }
      auth.set('admin', r.token!); onDone(r.user!)
    } catch (e: any) {
      setErr(e.message)
      if (ticket && /expired|again/i.test(e.message)) setTicket(null)
    } finally { setBusy(false) }
  }
  return (
    <main className="grid min-h-full place-items-center bg-console-bg px-5 py-10 text-console-text">
      <div className="w-full max-w-sm">
        <BrandLockup tone="night" size={44} title={city.app_name} />
        <p className="mt-4 text-[11px] font-semibold uppercase tracking-eyebrow text-console-mute">{city.name}</p>
        <h1 className="mt-2 text-[26px] font-semibold leading-tight text-white">Admin console</h1>
        <p className="mt-2 text-sm text-console-mute">For platform administrators, {city.office.short_name} staff, business admins and rider group owners.</p>
        <form onSubmit={submit} className="mt-8 space-y-4">
          {ticket ? (
            <div><label htmlFor="otp" className="mb-1.5 block text-sm text-console-mute">Code from your authenticator app</label>
              <input id="otp" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required autoFocus className="c-field min-h-[44px] font-mono tracking-widest" />
              <button type="button" className="mt-2 text-xs text-console-link hover:underline" onClick={() => { setTicket(null); setErr(null) }}>Use a different account</button></div>
          ) : <>
          <div><label htmlFor="em" className="mb-1.5 block text-sm text-console-mute">Email</label><input id="em" name="email" type="email" autoComplete="username" required className="c-field min-h-[44px]" /></div>
          <div><label htmlFor="pw" className="mb-1.5 block text-sm text-console-mute">Password</label><input id="pw" name="password" type="password" autoComplete="current-password" required className="c-field min-h-[44px]" /></div>
          </>}
          {err && <p role="alert" className="text-sm text-red-300">{err}</p>}
          <button className="c-btn-primary min-h-[44px] w-full" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : ticket ? 'Verify' : 'Sign in'}</button>
          {busy && <LogoLoader tone="console" />}
          <p className="text-xs text-console-mute">Authorized personnel only. All access is logged.</p>
        </form>
        {import.meta.env.DEV && platform.env !== 'production' && <p className="mt-6 border-t border-console-line pt-4 text-xs leading-relaxed text-console-mute">Demo accounts: city.admin@demo.local, ctramo@demo.local, responder@demo.local, business@demo.local (Kaon and ads), pasugo@demo.local (Pasugo rider group owner). Password <span className="font-mono text-console-text">Demo!Pass2026</span></p>}
      </div>
    </main>
  )
}


/**
 * A console page this account may open; any other page sends it to its own home page.
 * This only keeps the screen honest: the API checks the same permission (and the city, group or store) on every request.
 */
function Allowed({ page, home, children }: { page: string; home: string; children: React.ReactNode }) {
  const staff = useStaff()
  const item = NAV.find((n) => n.to === page)
  const ok = item ? can(staff, item.perm) && (page !== 'group' || staff.role === 'group_admin') : false
  return ok ? <>{children}</> : <Navigate to={home} replace />
}

function Shell({ onLogout }: { onLogout: () => void }) {
  const staff = useStaff()
  const { city, platform } = useConfig()
  const nav = useNavigate()
  const push = usePush('admin')
  const [open, setOpen] = useState(false)
  const [bell, setBell] = useState(false)
  const [security, setSecurity] = useState(false)
  const [onDuty, setOnDuty] = useState(!!staff.on_duty)
  const toggleDuty = () => {
    const next = !onDuty
    setOnDuty(next)
    api('/admin/me/duty', { scope: 'admin', body: { on_duty: next } }).catch(() => setOnDuty(!next))
  }
  // The "My group" pages belong to a rider group owner only.
  const items = NAV.filter((n) => can(staff, n.perm) && (n.to !== 'group' || staff.role === 'group_admin'))
  // Each role lands on its own first page, and can open only the pages in its own menu.
  const home = `/admin/${items[0]?.to ?? 'dashboard'}`
  // A business-only account (Kaon + ads) has no SOS or duty duties.
  const business = !can(staff, 'sos.view') && (can(staff, 'commerce.manage') || can(staff, 'group.dashboard'))
  const groupName = staff.rider_group?.name
  // Which desk this console is for: the tricycle office only for its own staff.
  const place = groupName ? `${groupName} · Rider group` : staff.role === 'super_admin' ? 'Platform admin' : business ? `${city.app_name} Business` : staff.role === 'city_admin' ? 'City admin' : city.office.short_name
  const sos = usePoll<{ total: number; data: any[] }>(can(staff, 'sos.view') ? '/admin/sos?status=open' : null, 5000, 'admin')
  const notes = usePoll<{ notifications: any[]; unread: number }>('/notifications', 15000, 'admin')

  // Notification tapped while the console was open: go to the incident.
  useServiceWorkerMessages(useCallback((m) => {
    if (m.type === 'open' && m.url) { const i = m.url.indexOf('/admin/'); if (i >= 0) nav(m.url.slice(i)) }
    if (m.type === 'push') { sos.reload(); notes.reload() }
  }, [nav])) // eslint-disable-line react-hooks/exhaustive-deps

  // Audible cue when a new SOS arrives.
  const seen = useRef<number | null>(null)
  useEffect(() => {
    const top = sos.data?.data?.[0]?.id ?? 0
    if (seen.current !== null && top > seen.current) {
      try { const c = new AudioContext(), o = c.createOscillator(); o.connect(c.destination); o.frequency.value = 960; o.start(); o.stop(c.currentTime + 0.5) } catch { /* ignore */ }
    }
    if (sos.data) seen.current = top
  }, [sos.data])

  return (
    <div className="flex h-full bg-console-bg text-console-text">
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-console-line bg-console-bg px-3 py-4 transition-transform lg:static lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="mb-5 flex items-center justify-between gap-2 px-1.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <Sloth size={38} className="shadow-card" />
            <div className="min-w-0"><LazeeLogo tone="night" className="h-6" title={city.app_name} /><p className="mt-0.5 truncate text-xs text-console-mute">{place}</p></div>
          </div>
          <button className="rounded-lg p-1.5 text-console-mute hover:bg-console-panel hover:text-white lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><I.IconX size={18} /></button>
        </div>
        <nav className="-mx-1 flex-1 overflow-y-auto px-1" aria-label="Console">
          {items.map((n, i) => {
            const Icon = n.icon
            return (
              <div key={n.to}>
                {(i === 0 || items[i - 1].group !== n.group) && items.length > 4 && <p className={`mb-1 px-2.5 text-[10.5px] font-semibold uppercase tracking-eyebrow text-console-mute/80 ${i ? 'mt-5' : ''}`}>{n.group}</p>}
                <NavLink to={`/admin/${n.to}`} onClick={() => setOpen(false)}
                  className={({ isActive }) => `group relative mb-0.5 flex items-center gap-2.5 rounded-[10px] px-2.5 py-[7px] text-sm transition-colors ${isActive ? 'bg-console-panel2 font-semibold text-white before:absolute before:inset-y-2 before:-left-1 before:w-[3px] before:rounded-full before:bg-emerald-400' : 'text-console-mute hover:bg-console-panel hover:text-white'}`}>
                  <Icon size={17} />
                  <span className="flex-1 truncate">{n.label}</span>
                  {n.to === 'sos' && !!sos.data?.total && <span className="rounded-full bg-sos px-1.5 text-xs font-semibold leading-5 text-white tabular-nums">{sos.data.total}</span>}
                </NavLink>
              </div>
            )
          })}
        </nav>
        <div className="mt-3 space-y-3 border-t border-console-line px-1.5 pt-3 text-xs">
          <PushStatus push={push} dark />
          <ThemeToggle compact tone="console" />
          <div className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-console-panel2 text-[11px] font-bold text-white" aria-hidden>{staff.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold text-console-text">{staff.name}</p>
              <p className="truncate text-console-mute">{ROLE_LABEL[staff.role] ?? staff.role}</p>
            </div>
            <button onClick={() => setSecurity(true)} className="rounded-lg p-1.5 text-console-mute hover:bg-console-panel hover:text-white" aria-label="Sign-in security" title="Sign-in security"><I.IconShield size={17} /></button>
            <button onClick={onLogout} className="rounded-lg p-1.5 text-console-mute hover:bg-console-panel hover:text-white" aria-label="Sign out" title="Sign out"><I.IconLogout size={17} /></button>
          </div>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setOpen(false)} />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-console-line bg-console-bg/80 px-4 py-2.5 backdrop-blur lg:px-6">
          <button className="rounded-lg p-1.5 text-console-mute hover:bg-console-panel hover:text-white lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><I.IconMenu size={20} /></button>
          <p className="min-w-0 flex-1 truncate text-sm text-console-mute"><span className="font-semibold text-white">{place}</span> · {city.name}</p>
          <DemoBadge env={platform.env} dark />
          {!business && <button onClick={toggleDuty} role="switch" aria-checked={onDuty} title="Shown to your team on the deployment map"
            className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${onDuty ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300' : 'border-console-line text-console-mute hover:text-white'}`}>
            <span className={`h-2 w-2 rounded-full ${onDuty ? 'bg-emerald-400' : 'bg-console-mute'}`} aria-hidden />{onDuty ? 'On duty' : 'Off duty'}
          </button>}
          <div className="relative">
            <button onClick={() => { setBell((b) => !b); if (notes.data?.unread) api('/notifications/read', { method: 'POST', scope: 'admin' }).then(() => notes.reload()) }}
              className="relative rounded-lg p-2 text-console-mute hover:bg-console-panel hover:text-white" aria-expanded={bell} aria-label={`Notifications${notes.data?.unread ? `, ${notes.data.unread} unread` : ''}`}>
              <I.IconBell size={19} />
              {!!notes.data?.unread && <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-emerald-400 px-1 text-center text-[10.5px] font-bold leading-[18px] text-emerald-950 tabular-nums">{notes.data.unread}</span>}
            </button>
            {bell && (
              <div className="absolute right-0 z-50 mt-2 w-80 rounded-2xl border border-console-line bg-console-panel p-1.5 shadow-2xl">
                {notes.data?.notifications.length ? notes.data.notifications.slice(0, 8).map((n) => (
                  <button key={n.id} onClick={() => { const u = n.data?.url; setBell(false); if (typeof u === 'string' && u.startsWith('/admin/')) nav(u) }} className="block w-full rounded-[10px] px-2.5 py-2 text-left text-sm hover:bg-console-panel2"><p className="font-medium text-white">{n.title}</p><p className="text-xs text-console-mute">{n.body} · {ago(n.created_at)}</p></button>
                )) : <p className="p-3 text-sm text-console-mute">No notifications.</p>}
              </div>
            )}
          </div>
        </header>
        {!!sos.data?.total && (
          <button onClick={() => nav('/admin/sos')} className="flex items-center justify-center gap-2.5 bg-sos px-4 py-2 text-sm font-semibold text-white hover:bg-sos-dark" role="alert">
            <span className="relative flex h-2 w-2" aria-hidden><span className="sos-ping absolute inset-0 rounded-full bg-white" /><span className="relative h-2 w-2 rounded-full bg-white" /></span>
            {sos.data.total} active SOS incident{sos.data.total > 1 ? 's' : ''}. Open the SOS console.
          </button>
        )}
        {push.state === 'off' && !push.dismissed && can(staff, 'sos.view') && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-console-line bg-console-panel px-4 py-2 text-sm lg:px-6">
            <span className="text-console-mute">Get SOS alerts on this device even when the console is closed.</span>
            <span className="flex gap-2"><button className="c-btn-primary" onClick={push.enable} disabled={push.busy}>Turn on notifications</button><button className="c-btn-ghost" onClick={push.dismiss}>Not now</button></span>
          </div>
        )}
        <main className="min-h-0 flex-1 overflow-y-auto p-4 lg:p-8">
          <div className="mx-auto w-full max-w-[1440px]">
          <Modal open={security} onClose={() => setSecurity(false)} title="Two-step sign-in" dark><TwoFactorPanel /></Modal>
          <TwoFactorGate>
          <Routes>
            {/* Absolute paths: inside this /admin/* route, relative ones resolve against the current URL and can loop. */}
            <Route index element={<Navigate to={home} replace />} />
            <Route path="platform" element={<Allowed page="platform" home={home}><Platform /></Allowed>} />
            <Route path="income" element={<Allowed page="income" home={home}><Income /></Allowed>} />
            <Route path="dashboard" element={<Allowed page="dashboard" home={home}><Dashboard /></Allowed>} />
            <Route path="live" element={<Allowed page="live" home={home}><LiveMap /></Allowed>} />
            <Route path="sos" element={<Allowed page="sos" home={home}><SosConsole /></Allowed>} />
            <Route path="sos/:id" element={<Allowed page="sos" home={home}><SosConsole /></Allowed>} />
            <Route path="applications" element={<Allowed page="applications" home={home}><Applications /></Allowed>} />
            <Route path="drivers" element={<Allowed page="drivers" home={home}><Drivers /></Allowed>} />
            <Route path="bookings" element={<Allowed page="bookings" home={home}><Bookings /></Allowed>} />
            <Route path="reports" element={<Allowed page="reports" home={home}><Reports /></Allowed>} />
            <Route path="passenger-reviews" element={<Allowed page="passenger-reviews" home={home}><PassengerReviews /></Allowed>} />
            <Route path="moderation" element={<Allowed page="moderation" home={home}><Moderation /></Allowed>} />
            <Route path="team" element={<Allowed page="team" home={home}><Team /></Allowed>} />
            <Route path="users" element={<Navigate to="/admin/team" replace />} />
            <Route path="settings" element={<Allowed page="settings" home={home}><Settings /></Allowed>} />
            <Route path="audit" element={<Allowed page="audit" home={home}><Audit /></Allowed>} />
            <Route path="business" element={<Allowed page="business" home={home}><BusinessOverview /></Allowed>} />
            <Route path="riders" element={<Allowed page="riders" home={home}><Riders /></Allowed>} />
            <Route path="delivery" element={<Allowed page="delivery" home={home}><DeliveryAnalytics /></Allowed>} />
            <Route path="group" element={<Allowed page="group" home={home}><DeliveryAnalytics /></Allowed>} />
            <Route path="my-riders" element={<Allowed page="my-riders" home={home}><Riders mode="owner" /></Allowed>} />
            <Route path="merchants" element={<Allowed page="merchants" home={home}><Merchants /></Allowed>} />
            <Route path="food-orders" element={<Allowed page="food-orders" home={home}><FoodOrders /></Allowed>} />
            <Route path="ads" element={<Allowed page="ads" home={home}><Ads /></Allowed>} />
            <Route path="promos" element={<Allowed page="promos" home={home}><Promos /></Allowed>} />
            <Route path="billing" element={<Allowed page="billing" home={home}><Billing /></Allowed>} />
            <Route path="charge-rates" element={<Allowed page="charge-rates" home={home}><ChargeRates /></Allowed>} />
            <Route path="group-income" element={<Allowed page="group-income" home={home}><GroupIncome /></Allowed>} />
            <Route path="group-billing" element={<Allowed page="group-billing" home={home}><GroupBilling /></Allowed>} />
            <Route path="group-promos" element={<Allowed page="group-promos" home={home}><GroupPromos /></Allowed>} />
            <Route path="inbox-news" element={<Allowed page="inbox-news" home={home}><Announcements /></Allowed>} />
            <Route path="*" element={<Navigate to={home} replace />} />
          </Routes>
          </TwoFactorGate>
          </div>
        </main>
      </div>
    </div>
  )
}
