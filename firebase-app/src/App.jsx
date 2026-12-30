import React, { useEffect, useState } from 'react'
import { auth, db } from './firebase.js'
import { onAuthStateChanged, signOut } from 'firebase/auth'
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore'
import { Login } from './Login.jsx'
import { Dashboard } from './Dashboard.jsx'
import { ProjectView } from './ProjectView.jsx'
import { ReportDetail } from './ReportDetail.jsx'
import { Loading, initials } from './ui.jsx'

export function App() {
  const [user, setUser] = useState(undefined)
  const [view, setView] = useState({ name: 'dashboard' })

  useEffect(() => onAuthStateChanged(auth, async (u) => {
    setUser(u || null)
    if (u) {
      try {
        const ref = doc(db, 'users', u.uid)
        const snap = await getDoc(ref)
        if (!snap.exists()) {
          await setDoc(ref, {
            email: u.email || '',
            displayName: u.displayName || '',
            photoURL: u.photoURL || '',
            createdAt: serverTimestamp(),
          })
        }
      } catch {
      }
    }
  }), [])

  if (user === undefined) return <Loading label="Checking your session…" />
  if (!user) return <Login />

  const goDashboard = () => setView({ name: 'dashboard' })
  const openProject = (pid) => setView({ name: 'project', pid })
  const openReport = (pid, rid) => setView({ name: 'report', pid, rid })

  return (
    <>
      <header className="top">
        <span className="logo" onClick={goDashboard}>Mitigo</span>
        <nav>
          <button type="button" onClick={goDashboard} style={view.name === 'dashboard' ? { borderColor: 'var(--pur)' } : undefined}>Dashboard</button>
          {view.name !== 'dashboard' && <button type="button" onClick={() => openProject(view.pid)}>Project</button>}
        </nav>
        <div className="row">
          <span className="m" style={{ fontSize: 13 }}>{user.email}</span>
          <span className="avatar" title={user.displayName || user.email || ''}>{initials(user.displayName || user.email || '?')}</span>
          <button type="button" onClick={() => signOut(auth)}>Sign out</button>
        </div>
      </header>

      {view.name === 'dashboard' && (
        <Dashboard user={user} onOpenProject={openProject} onOpenReport={openReport} />
      )}
      {view.name === 'project' && (
        <ProjectView user={user} projectId={view.pid} onBack={goDashboard} onOpenReport={(rid) => openReport(view.pid, rid)} />
      )}
      {view.name === 'report' && (
        <ReportDetail user={user} projectId={view.pid} reportId={view.rid} onBack={goDashboard} onOpenProject={openProject} />
      )}
    </>
  )
}
