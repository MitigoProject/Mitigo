import React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {},
  })) as any
}
;(globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} }

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      signOut: async () => ({}),
      signInWithOAuth: async () => ({ error: null }),
    },
    channel: () => ({ on() { return this }, subscribe() { return this } }),
    removeChannel: async () => {},
  },
}))
vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({ navigate: vi.fn() }),
  useRouterState: ({ select }: any) => select({ location: { pathname: '/login', href: '/login' } }),
  Outlet: () => null,
}))

import StoreProvider from '../mitigo/store.jsx'
import { LoginPage } from '../mitigo/auth-ui.jsx'

const renderLogin = () => render(<StoreProvider><LoginPage next="" /></StoreProvider>)

const stubProviders = (body: unknown) => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (String(url).includes('/api/auth/providers')) {
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
    return new Response(JSON.stringify({ error: 'not mocked' }), { status: 404 })
  }))
}

describe('login page only offers sign-in methods the project enables', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear() })
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

  it('shows no OAuth buttons when the project has only email enabled', async () => {
    stubProviders({ email: true, google: false, microsoft: false, passkeys: false, codeFlow: true })
    renderLogin()
    await waitFor(() => expect(screen.queryByRole('button', { name: /Continue with Google/ })).toBeNull())
    expect(screen.queryByRole('button', { name: /Continue with Microsoft/ })).toBeNull()
    // the email path is still there
    expect(screen.getByRole('button', { name: /Email me a code/i })).toBeTruthy()
  })

  it('offers only the magic link when the project cannot email codes', async () => {
    stubProviders({ email: true, google: false, microsoft: false, passkeys: false, codeFlow: false })
    renderLogin()
    // wait for the provider probe to land before asserting on the email buttons
    await waitFor(() => expect(screen.getByRole('button', { name: /Email me a sign-in link/i })).toBeTruthy())
    expect(screen.queryByRole('button', { name: /Email me a code/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /sign-in link instead/i })).toBeNull()
  })

  it('falls back to the magic link alone when the provider probe is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })))
    renderLogin()
    await waitFor(() => expect(screen.getByRole('button', { name: /Email me a sign-in link/i })).toBeTruthy())
    expect(screen.queryByRole('button', { name: /Email me a code/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Continue with Google/ })).toBeNull()
  })

  it('shows Google when the project enables it, and hides Microsoft', async () => {
    stubProviders({ email: true, google: true, microsoft: false, passkeys: false })
    renderLogin()
    await waitFor(() => expect(screen.getByRole('button', { name: /Continue with Google/ })).toBeTruthy())
    expect(screen.queryByRole('button', { name: /Continue with Microsoft/ })).toBeNull()
  })

  it('shows both when both are enabled', async () => {
    stubProviders({ email: true, google: true, microsoft: true, passkeys: false })
    renderLogin()
    await waitFor(() => expect(screen.getByRole('button', { name: /Continue with Google/ })).toBeTruthy())
    expect(screen.getByRole('button', { name: /Continue with Microsoft/ })).toBeTruthy()
  })

  it('renders any provider the project enables, from the oauth list', async () => {
    stubProviders({ email: true, oauth: ['google', 'github', 'gitlab', 'apple', 'linkedin'], passkeys: false, codeFlow: true })
    renderLogin()
    await waitFor(() => expect(screen.getByRole('button', { name: /Continue with GitHub/ })).toBeTruthy())
    expect(screen.getByRole('button', { name: /Continue with GitLab/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Continue with Apple/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Continue with LinkedIn/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Continue with Google/ })).toBeTruthy()
    // providers the project did not enable stay hidden
    expect(screen.queryByRole('button', { name: /Continue with Microsoft/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Continue with Discord/ })).toBeNull()
  })

  it('falls back to the per-provider booleans when oauth is absent', async () => {
    stubProviders({ email: true, google: true, github: true, passkeys: false })
    renderLogin()
    await waitFor(() => expect(screen.getByRole('button', { name: /Continue with GitHub/ })).toBeTruthy())
    expect(screen.getByRole('button', { name: /Continue with Google/ })).toBeTruthy()
  })
})
