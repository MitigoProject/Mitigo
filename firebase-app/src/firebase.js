import { initializeApp } from 'firebase/app'
import { getAnalytics, isSupported } from 'firebase/analytics'
import { getAuth, connectAuthEmulator } from 'firebase/auth'
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore'

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyCwa2JpLgewtK_Is4gzzrtcM5CqZaOxtbs',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'mitigo-1bba9.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'mitigo-1bba9',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'mitigo-1bba9.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '656709999644',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:656709999644:web:0e21e6b2837d39bc6053d9',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-16L2595JGZ',
}

export const app = initializeApp(firebaseConfig)
export const auth = getAuth(app)
export const db = getFirestore(app)

if (import.meta.env.VITE_FIREBASE_EMULATORS === 'true') {
  try {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
    connectFirestoreEmulator(db, '127.0.0.1', 8080)
  } catch {
  }
}

if (typeof window !== 'undefined' && firebaseConfig.measurementId) {
  isSupported().then((supported) => {
    if (supported) {
      try { getAnalytics(app) } catch { }
    }
  }).catch(() => {})
}
