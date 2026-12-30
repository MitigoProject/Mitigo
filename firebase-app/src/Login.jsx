import React, { useState } from 'react'
import { auth } from './firebase.js'
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithPopup,
  GoogleAuthProvider,
} from 'firebase/auth'

function friendlyError(e) {
  const code = e?.code || ''
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) return 'Email or password is incorrect.'
  if (code.includes('email-already-in-use')) return 'That email already has an account. Sign in instead.'
  if (code.includes('weak-password')) return 'Password should be at least 6 characters.'
  if (code.includes('popup-closed') || code.includes('cancelled')) return 'Sign-in was cancelled. You can try again.'
  if (code.includes('popup-blocked')) return 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.'
  if (code.includes('operation-not-allowed') || code.includes('unauthorized-domain') || code.includes('admin-restricted')) return 'This sign-in method is not enabled yet. Enable it in Firebase console > Authentication > Sign-in method (Google and Email/Password), then retry.'
  if (code.includes('network-request-failed')) return 'Could not reach Firebase. Check your connection and try again.'
  if (code.includes('too-many-requests')) return 'Too many attempts. Wait a few minutes and try again.'
  return e?.message || 'Sign-in failed. Please try again.'
}

export function Login() {
  const [mode, setMode] = useState('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  const submit = async (ev) => {
    ev?.preventDefault()
    if (busy) return
    setErr('')
    setBusy(true)
    try {
      if (mode === 'reset') {
        await sendPasswordResetEmail(auth, email.trim())
        setNotice(`If ${email.trim()} has an account, a password reset link is on its way. Check the spam folder too.`)
        setMode('signin')
        setBusy(false)
        return
      }
      if (mode === 'signin') await signInWithEmailAndPassword(auth, email.trim(), password)
      else await createUserWithEmailAndPassword(auth, email.trim(), password)
    } catch (e) {
      setErr(friendlyError(e))
      setBusy(false)
    }
  }

  const google = async () => {
    if (busy) return
    setErr('')
    setBusy(true)
    try {
      await signInWithPopup(auth, new GoogleAuthProvider())
    } catch (e) {
      setErr(friendlyError(e))
      setBusy(false)
    }
  }

  return (
    <div className="center">
      <div style={{ textAlign: 'center', marginBottom: 16 }}>
        <span className="logo" style={{ justifyContent: 'center' }}>Mitigo</span>
        <p className="m" style={{ marginTop: 8 }}>Vulnerability tracker on Firebase</p>
      </div>
      <section className="card">
        <h2>{mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Reset password'}</h2>
        <div style={{ display: 'grid', gap: 8, marginBottom: 16 }}>
          <button type="button" className="provider" onClick={google} disabled={busy}>
            <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 0 5.867 0 12s5.867 12 12.48 12c6.016 0 11.52-4.373 11.52-12 0-.963-.105-1.893-.303-2.8H12.48z" /></svg>
            Continue with Google
          </button>
        </div>
        <div className="row" style={{ marginBottom: 14 }}>
          <span className="m" style={{ flex: 1, borderTop: '1px solid var(--line)' }} />
          <span className="m" style={{ fontSize: 12 }}>or with email</span>
          <span className="m" style={{ flex: 1, borderTop: '1px solid var(--line)' }} />
        </div>
        <form onSubmit={submit}>
          <label>
            Email
            <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
          </label>
          {mode !== 'reset' && (
            <label>
              Password
              <input type="password" required autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
            </label>
          )}
          <button className="pri" type="submit" disabled={busy} style={{ width: '100%' }}>
            {busy ? 'Working…' : mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
          </button>
        </form>
        {err && <p className="err" role="alert">{err}</p>}
        {notice && <p className="m" role="status" style={{ marginTop: 12 }}>{notice}</p>}
        <p className="m" style={{ fontSize: 13, marginTop: 14 }}>
          {mode === 'reset'
            ? 'Remembered it? '
            : mode === 'signin' ? 'No account yet? ' : 'Already have an account? '}
          <button type="button" onClick={() => { setMode(mode === 'signup' ? 'signin' : mode === 'reset' ? 'signin' : 'signup'); setErr(''); setNotice('') }} style={{ background: 'none', border: 'none', color: 'var(--lil)', padding: 0 }}>
            {mode === 'signup' ? 'Sign in' : mode === 'reset' ? 'Back to sign in' : 'Create one'}
          </button>
        </p>
        {mode === 'signin' && (
          <p className="m" style={{ fontSize: 13, marginTop: 6, textAlign: 'center' }}>
            <button type="button" onClick={() => { setMode('reset'); setErr(''); setNotice('') }} style={{ background: 'none', border: 'none', color: 'var(--lil)', padding: 0 }}>
              Forgot password?
            </button>
          </p>
        )}
      </section>
    </div>
  )
}
