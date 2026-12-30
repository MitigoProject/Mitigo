import React, { useEffect, useState } from 'react'
import { Outlet, useRouter, useRouterState } from '@tanstack/react-router'
import { useApp } from './store.jsx'
import { Toast, Btn, Avatar } from './comps.jsx'
import { Skeleton, Retry } from './auth-ui.jsx'

function KebabBtn({ open, onToggle, label }) {
  return (
    <button type="button" className="kebab-btn" onClick={onToggle} aria-haspopup="menu" aria-expanded={open} aria-label={label} title="All sections">
      <i /><i /><i />
    </button>
  )
}

function Header() {
  const ctx = useApp()
  const { user, unread, nav, route } = ctx
  const [open, setOpen] = useState(false)
  const [kebab, setKebab] = useState(false)
  useEffect(() => { setOpen(false); setKebab(false) }, [route.page])
  useEffect(() => {
    if (!kebab) return
    const onDown = (e) => { if (!e.target.closest('[data-kebab]')) setKebab(false) }
    const onKey = (e) => { if (e.key === 'Escape') setKebab(false) }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey) }
  }, [kebab])
  if (['login', 'auth'].includes(route.page)) return null
  const on = (p) => route.page === p ? 'on' : ''
  if (!user) {
    if (!['landing', 'docs', 'terms', 'privacy', 'status', 'share'].includes(route.page)) return null
    return (
      <header className="top">
        <span className="logo" onClick={() => nav('landing')}>Mitigo</span>
        <nav>
          <a className={'btnlink ' + on('docs')} href="/docs">Guide</a>
          <a className={'btnlink ' + on('terms')} href="/terms">Terms</a>
          <a className={'btnlink ' + on('privacy')} href="/privacy">Privacy</a>
          <a className={'btnlink ' + on('status')} href="/status">Status</a>
        </nav>
        <div className="right">
          <a className="btnlink" href="/login">Sign in</a>
          <a className="btnlink cta" href="/login">Create account</a>
          <div className="kebab-wrap" data-kebab>
            <KebabBtn open={kebab} onToggle={() => setKebab(o => !o)} label="All sections menu" />
            {kebab && (
              <div className="menu wide" role="menu" aria-label="All sections">
                <a className="btnlink" href="/">Home</a>
                <a className="btnlink" href="/docs">Guide</a>
                <a className="btnlink" href="/terms">Terms</a>
                <a className="btnlink" href="/privacy">Privacy</a>
                <a className="btnlink" href="/status">Status</a>
                <div className="sep" />
                <a className="btnlink" href="/login">Sign in</a>
                <a className="btnlink cta" href="/login">Create account</a>
              </div>
            )}
          </div>
        </div>
      </header>
    )
  }
  if (!ctx.data) return null
  return (
    <header className="top">
      <span className="logo" onClick={() => nav('dashboard')}>Mitigo</span>
      <nav>
        <Btn go="dashboard" kind={on('dashboard')}>Dashboard</Btn>
        <Btn go="analytics" kind={on('analytics')}>Analytics</Btn>
        <Btn go="reports" kind={on('reports')}>Reports</Btn>
        <Btn go="projects" kind={on('projects')}>Projects</Btn>
        <Btn go="settings" kind={on('settings')}>Settings</Btn>
        <Btn go="docs" kind={on('docs')}>Docs</Btn>
      </nav>
      <div className="right">
        <input className="head-search" placeholder="Search" aria-label="Search"
          onKeyDown={e => { if (e.key === 'Enter' && e.target.value.trim()) { ctx.searchQ = e.target.value.trim(); nav('search') } }} />
        <Btn go="notifications" title="Inbox">Inbox{unread > 0 ? <span className="pillnum">{unread}</span> : ''}</Btn>
        <div className="kebab-wrap" data-kebab>
          <KebabBtn open={kebab} onToggle={() => setKebab(o => !o)} label="All sections menu" />
          {kebab && (
            <div className="menu wide" role="menu" aria-label="All sections">
              <Btn go="dashboard" kind={on('dashboard')}>Dashboard</Btn>
              <Btn go="analytics" kind={on('analytics')}>Analytics</Btn>
              <Btn go="reports" kind={on('reports')}>Reports</Btn>
              <Btn go="projects" kind={on('projects')}>Projects</Btn>
              <Btn go="assets" kind={on('assets')}>Assets</Btn>
              <Btn go="members" kind={on('members')}>People</Btn>
              <Btn go="notifications" kind={on('notifications')}>Notifications{unread > 0 ? <span className="pillnum">{unread}</span> : ''}</Btn>
              <Btn go="search" kind={on('search')}>Search</Btn>
              <Btn go="settings" kind={on('settings')}>Settings</Btn>
              <Btn go="profile" kind={on('profile')}>Profile</Btn>
              <Btn go="api-center" kind={on('api-center')}>API &amp; health</Btn>
              <div className="sep" />
              <Btn go="docs" kind={on('docs')}>Guide</Btn>
              <a className="btnlink" href="/terms">Terms</a>
              <a className="btnlink" href="/privacy">Privacy</a>
              <div className="sep" />
              <Btn onClick={() => ctx.signOut()}>Sign out</Btn>
            </div>
          )}
        </div>
        <button style={{ padding: '4px 8px' }} onClick={() => setOpen(o => !o)} aria-expanded={open} aria-label="Account menu">
          <Avatar u={user} />
        </button>
        {open && (
          <div className="menu">
            <Btn go="profile">Profile</Btn>
            <Btn onClick={() => ctx.signOut()}>Sign out</Btn>
          </div>
        )}
      </div>
    </header>
  )
}

function AnnouncementBar() {
  const ctx = useApp()
  const [dismissed, setDismissed] = useState(() => { try { return JSON.parse(localStorage.getItem('mitigo-ann-dismissed') || '[]') } catch { return [] } })
  if (!ctx.user) return null
  const items = (ctx.announcements || []).filter(a => !dismissed.includes(a.id))
  if (!items.length) return null
  const a = items[0]
  const dismiss = () => {
    const next = [...dismissed, a.id]
    setDismissed(next)
    try { localStorage.setItem('mitigo-ann-dismissed', JSON.stringify(next)) } catch {}
  }
  return (
    <div role="status" style={{ background: a.kind === 'warn' ? 'var(--red)' : a.kind === 'ok' ? 'var(--lime)' : 'var(--pur)', color: '#fff', padding: '8px 16px', display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between', fontSize: 13.5 }}>
      <span>{a.text}{a.projectId ? ` · ${ctx.projectOf(a.projectId)?.name || ''}` : ''}</span>
      <button type="button" onClick={dismiss} aria-label="Dismiss announcement" style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: 16, lineHeight: 1 }}>×</button>
    </div>
  )
}

export function Shell() {
  const ctx = useApp()
  useEffect(() => { document.body.dataset.theme = ctx.theme === 'Light' ? 'light' : 'dark' }, [ctx.theme])
  return (
    <div id="root">
      <Header />
      <AnnouncementBar />
      <main><Outlet /></main>
      <Toast />
    </div>
  )
}


export function AppGate() {
  const ctx = useApp()
  const router = useRouter()
  const pathname = useRouterState({ select: s => s.location.pathname })
  const { ready, user, bootError } = ctx
  useEffect(() => {
    if (!ready || bootError || pathname === '/login') return
    if (!user) router.navigate({ to: '/login', search: { next: pathname }, replace: true })
    else if (user.onboarded && pathname === '/' && user.prefs?.defaultPage && user.prefs.defaultPage !== 'dashboard') {
      
      try {
        if (!sessionStorage.getItem('mitigo-defaulted')) {
          sessionStorage.setItem('mitigo-defaulted', '1')
          router.navigate({ to: '/' + user.prefs.defaultPage, replace: true })
          return
        }
      } catch {}
    } else if (!user.onboarded && pathname !== '/onboarding') router.navigate({ to: '/onboarding', replace: true })
    else if (user.onboarded && pathname === '/onboarding') router.navigate({ to: '/dashboard', replace: true })
  }, [ready, user, bootError, pathname])
  if (bootError) return <Retry note={bootError} onRetry={ctx.retry} />
  if (!ready || !user || (!user.onboarded && pathname !== '/onboarding')) return <Skeleton />
  return <Outlet />
}
