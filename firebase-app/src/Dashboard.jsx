import React, { useEffect, useMemo, useState } from 'react'
import { db } from './firebase.js'
import {
  collection, query, where, orderBy, limit, onSnapshot,
  addDoc, serverTimestamp,
} from 'firebase/firestore'
import { SEVERITIES, SevPill, StatusPill, Loading, fmtDate } from './ui.jsx'
import { CLOSED_STATUSES } from './ui.jsx'

export function Dashboard({ user, onOpenProject, onOpenReport }) {
  const [projects, setProjects] = useState(null)
  const [reports, setReports] = useState([])
  const [projErr, setProjErr] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    const q = query(collection(db, 'projects'), where('memberIds', 'array-contains', user.uid), orderBy('createdAt', 'desc'))
    const unsub = onSnapshot(q, (snap) => {
      setProjects(snap.docs.map(d => ({ id: d.id, ...d.data() })))
      setProjErr('')
    }, (e) => setProjErr(e.message))
    return unsub
  }, [user.uid])

  const projectIds = useMemo(() => (projects || []).map(p => p.id).slice(0, 20), [projects])

  // One equality-constrained listener per project instead of a single `in`
  // query over all project ids. The security rule resolves membership with
  // get(projects/<pid>), and Firestore allows at most 10 document-access calls
  // per query, so batching more than 10 ids into one query is rejected with
  // permission-denied; each `==` query costs exactly one get().
  useEffect(() => {
    if (!projectIds.length) { setReports([]); return }
    const perProject = new Map()
    const emit = () => {
      const all = []
      for (const list of perProject.values()) all.push(...list)
      setReports(all)
    }
    const unsubs = projectIds.map((pid) => onSnapshot(
      query(collection(db, 'reports'), where('projectId', '==', pid)),
      (snap) => {
        perProject.set(pid, snap.docs.map(d => ({ id: d.id, ...d.data() })))
        emit()
      },
      () => {},
    ))
    return () => { unsubs.forEach(u => u()) }
  }, [projectIds.join(',')])

  const open = reports.filter(r => !CLOSED_STATUSES.includes(r.status))
  const openCritHigh = open.filter(r => ['Critical', 'High'].includes(r.severity)).length
  const recent = [...reports].sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)).slice(0, 8)

  const createProject = async () => {
    if (!name.trim() || creating) return
    setCreating(true)
    try {
      const ref = await addDoc(collection(db, 'projects'), {
        name: name.trim().slice(0, 80),
        description: description.trim().slice(0, 400),
        prefix: 'MTG',
        ownerId: user.uid,
        memberIds: [user.uid],
        managers: [user.uid],
        members: [{ id: user.uid, email: user.email || '', role: 'Owner' }],
        nextRef: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
      setName('')
      setDescription('')
      onOpenProject(ref.id)
    } catch (e) {
      setProjErr(e.message)
    }
    setCreating(false)
  }

  if (!projects) return <Loading label="Loading your projects…" />

  return (
    <>
      <div className="head">
        <h1>Dashboard</h1>
      </div>
      {projErr && <p className="err" role="alert">{projErr}</p>}

      <div className="grid three" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))' }}>
        <div className="kpi"><div className="lbl">Projects</div><div className="val">{projects.length}</div><div className="note">you are a member of</div></div>
        <div className="kpi"><div className="lbl">Open findings</div><div className="val">{open.length}</div><div className="note">not closed or dismissed</div></div>
        <div className="kpi"><div className="lbl">Open Critical / High</div><div className="val" style={{ color: openCritHigh ? 'var(--red)' : undefined }}>{openCritHigh}</div><div className="note">needs attention first</div></div>
        <div className="kpi"><div className="lbl">Closed</div><div className="val">{reports.length - open.length}</div><div className="note">verified, risk accepted or dismissed</div></div>
      </div>

      <div className="grid">
        <section className="card wide">
          <h2>Severity mix<span className="sub">open findings</span></h2>
          <div className="hbars">
            {SEVERITIES.map(sev => {
              const n = open.filter(r => r.severity === sev).length
              const max = Math.max(1, ...SEVERITIES.map(s => open.filter(r => r.severity === s).length))
              return (
                <div className="hbar" key={sev}>
                  <span>{sev}</span>
                  <div className="track"><div className="fill" style={{ width: Math.round((n / max) * 100) + '%', background: 'var(--pur)' }} /></div>
                  <span className="num">{n}</span>
                </div>
              )
            })}
          </div>
        </section>
      </div>

      <div className="grid">
        <section className="card">
          <h2>Recent vulnerabilities</h2>
          {recent.length === 0
            ? <p className="m">No findings yet. Open a project and file the first report.</p>
            : (
              <table>
                <thead><tr><th>ID</th><th>Title</th><th>Severity</th><th>Status</th></tr></thead>
                <tbody>
                  {recent.map(r => (
                    <tr key={r.id} data-go onClick={() => onOpenReport(r.projectId, r.id)}>
                      <td className="mono">{r.refId}</td><td style={{ whiteSpace: 'normal' }}>{r.title}</td>
                      <td><SevPill sev={r.severity} /></td><td><StatusPill status={r.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
        </section>

        <section className="card">
          <h2>Create a project</h2>
          <label>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme web app assessment" />
          </label>
          <label>
            Description
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="External pentest, Q3" />
          </label>
          <button className="pri" onClick={createProject} disabled={!name.trim() || creating}>
            {creating ? 'Creating…' : 'Create project'}
          </button>
          <p className="m" style={{ fontSize: 12, marginTop: 10 }}>You become the Owner. Invite teammates from the project page by email.</p>
        </section>
      </div>

      <div className="grid">
        <section className="card wide">
          <h2>Your projects</h2>
          {projects.length === 0
            ? <p className="m">No projects yet. Create your first one above.</p>
            : (
              <table>
                <thead><tr><th>Name</th><th>Your role</th><th>Members</th><th>Open</th><th>Created</th><th /></tr></thead>
                <tbody>
                  {projects.map(p => {
                    const role = p.ownerId === user.uid ? 'Owner' : (p.managers || []).includes(user.uid) ? 'Manager' : 'Member'
                    const openCount = reports.filter(r => r.projectId === p.id && !CLOSED_STATUSES.includes(r.status)).length
                    return (
                      <tr key={p.id} data-go onClick={() => onOpenProject(p.id)}>
                        <td><b>{p.name}</b>{p.description ? <><br /><span className="m">{p.description}</span></> : null}</td>
                        <td>{role}</td>
                        <td>{(p.memberIds || []).length}</td>
                        <td>{openCount}</td>
                        <td>{fmtDate(p.createdAt)}</td>
                        <td><button type="button" onClick={(e) => { e.stopPropagation(); onOpenProject(p.id) }}>Open</button></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
        </section>
      </div>
    </>
  )
}
