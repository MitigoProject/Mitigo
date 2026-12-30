import { initializeApp } from 'firebase/app'
import { getAnalytics, isSupported } from 'firebase/analytics'
import { getAuth, connectAuthEmulator } from 'firebase/auth'
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore'

// Web config comes from (in order):
//   1. VITE_FIREBASE_* build env vars (see .env.example) - explicit override
//   2. /__/firebase/init.json - a URL reserved by Firebase Hosting that
//      auto-serves the config for whichever project the site is deployed to.
//      This means a deploy to Hosting needs NO pasted config at all.
// These are public client identifiers by design; Firestore rules are the
// security boundary.

const env = import.meta.env
const envConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: env.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: env.VITE_FIREBASE_APP_ID || '',
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID || '',
}

const isComplete = (c) => !!(c && c.apiKey && c.projectId && c.appId)

async function reservedConfig() {
  if (typeof fetch !== 'function') return null
  // Never let a slow/blocked request stall the app on a blank screen.
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 5000) : null
  try {
    const res = await fetch('/__/firebase/init.json', {
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined,
    })
    if (!res.ok) return null
    const json = await res.json()
    return isComplete(json) ? json : null
  } catch {
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

let firebaseConfig = isComplete(envConfig) ? envConfig : null
if (!firebaseConfig) firebaseConfig = await reservedConfig()

// `configured` is false only when neither source worked (e.g. local dev with
// no .env and not served by Hosting). App.jsx shows setup instructions in that
// case, so we never call getAuth()/getFirestore() with an empty config.
export const configured = !!firebaseConfig

const app = configured ? initializeApp(firebaseConfig) : null

export const auth = configured ? getAuth(app) : null
export const db = configured ? getFirestore(app) : null

if (configured && env.VITE_FIREBASE_EMULATORS === 'true') {
  try {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
    connectFirestoreEmulator(db, '127.0.0.1', 8080)
  } catch {
  }
}

if (configured && typeof window !== 'undefined' && firebaseConfig.measurementId) {
  isSupported().then((supported) => {
    if (supported) {
      try { getAnalytics(app) } catch { }
    }
  }).catch(() => {})
}
