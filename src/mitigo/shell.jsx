import React, { useEffect, useState } from 'react'
import { Outlet, useRouter, useRouterState } from '@tanstack/react-router'
import { useApp } from './store.jsx'
import { Toast, Btn, Avatar } from './comps.jsx'
import { Skeleton, Retry } from './auth-ui.jsx'

function Header() {
  const ctx = useApp()
  const { user, unread, nav, route } = ctx
  const [open, setOpen] = useState(false)
  useEffect(() => setOpen(false), [route.page])
  if (['login', 'auth'].includes(route.page)) return null
  const on = (p) => route.page === p ? 'on' : ''
  // Signed out on public pages: always show Sign in / Create account up top.
  // (Previously these pages had no header at all - Terms and Privacy had no
  // sign-in path anywhere on the page.)
  if (!user) {
    if (!['landing', 'docs', 'terms', 'privacy', 'public'].includes(route.page)) return null
    return (
      <header className="top">
        <span className="logo" onClick={() => nav('landing')}>Mitigo</span>
        <nav>
          <a className={'btnlink ' + on('docs')} href="/docs">Guide</a>
          <a className={'btnlink ' + on('public')} href="/public">Public projects</a>
          <a className={'btnlink ' + on('terms')} href="/terms">Terms</a>
          <a className={'btnlink ' + on('privacy')} href="/privacy">Privacy</a>
        </nav>
        <div className="right">
          <a className="btnlink" href="/login">Sign in</a>
          <a className="btnlink pri" href="/login">Create account</a>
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

export function Shell() {
  const ctx = useApp()
  useEffect(() => { document.body.dataset.theme = ctx.theme === 'Light' ? 'light' : 'dark' }, [ctx.theme])
  return (
    <div id="root">
      <Header />
      <main><Outlet /></main>
      <Toast />
    </div>
  )
}

// Everything under this gate needs a session. Waits for the session check before deciding.
export function AppGate() {
  const ctx = useApp()
  const router = useRouter()
  const pathname = useRouterState({ select: s => s.location.pathname })
  const { ready, user, bootError } = ctx
  useEffect(() => {
    if (!ready || bootError || pathname === '/login') return
    if (!user) router.navigate({ to: '/login', search: { next: pathname }, replace: true })
    else if (user.onboarded && pathname === '/' && user.prefs?.defaultPage && user.prefs.defaultPage !== 'dashboard') {
      // The user's chosen home page (Settings → Appearance and defaults), once per session.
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
