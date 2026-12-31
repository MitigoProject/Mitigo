import React, { useEffect, useMemo, useState } from 'react'
import { db } from './firebase.js'
import {
  collection, doc, query, where, onSnapshot,
  addDoc, updateDoc, deleteDoc, runTransaction, serverTimestamp, getDoc,
} from 'firebase/firestore'
import { SEVERITIES, STATUSES, SevPill, StatusPill, Field, TextArea, SelectField, Loading, fmtDate } from './ui.jsx'

export function roleOf(project, uid) {
  if (!project) return ''
  if (project.ownerId === uid) return 'Owner'
  if ((project.managers || []).includes(uid)) return 'Manager'
  return 'Member'
}

export function ProjectView({ user, projectId, onBack, onOpenReport }) {
  const [project, setProject] = useState(null)
  const [reports, setReports] = useState(null)
  const [err, setErr] = useState('')
  const [sevFilter, setSevFilter] = useState('All')
  const [statusFilter, setStatusFilter] = useState('All')
  const [showNew, setShowNew] = useState(false)
  const [form, setForm] = useState({ title: '', severity: 'High', type: '', assetName: '', assigneeId: '', cve: '', description: '' })
  const [creating, setCreating] = useState(false)
  const [memberEmail, setMemberEmail] = useState('')
  const [memberMsg, setMemberMsg] = useState('')
  const set = (k) => (v) => setForm(f => ({ ...f, [k]: v }))

  useEffect(() => onSnapshot(doc(db, 'projects', projectId), (s) => {
    if (!s.exists()) { setErr('Project not found (it may have been deleted).'); setProject(null); return }
    setProject({ id: s.id, ...s.data() })
  }, (e) => setErr(e.message)), [projectId])

  useEffect(() => {
    const q = query(collection(db, 'reports'), where('projectId', '==', projectId))
    return onSnapshot(q, (snap) => {
      const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      rows.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
      setReports(rows)
    }, (e) => setErr(e.message))
  }, [projectId])

  const myRole = roleOf(project, user.uid)
  const canManage = myRole === 'Owner' || myRole === 'Manager'
  const members = project?.members || []

  const filtered = useMemo(() => (reports || []).filter(r =>
    (sevFilter === 'All' || r.severity === sevFilter) &&
    (statusFilter === 'All' || r.status === statusFilter)), [reports, sevFilter, statusFilter])

  const createReport = async () => {
    if (!form.title.trim() || creating) return
    setCreating(true)
    setErr('')
    try {
      const assignee = members.find(m => m.id === form.assigneeId)
      const projectRef = doc(db, 'projects', projectId)
      const reportRef = doc(collection(db, 'reports'))
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(projectRef)
        if (!snap.exists()) throw new Error('Project not found')
        const p = snap.data()
        const n = p.nextRef || 1
        tx.update(projectRef, { nextRef: n + 1, updatedAt: serverTimestamp() })
        tx.set(reportRef, {
          projectId,
          refId: `${p.prefix || 'MTG'}-${String(n).padStart(4, '0')}`,
          title: form.title.trim().slice(0, 160),
          severity: form.severity,
          status: 'Reported',
          type: form.type.trim().slice(0, 80),
          description: form.description.slice(0, 20000),
          assetName: form.assetName.trim().slice(0, 120),
          assigneeId: assignee?.id || '',
          assigneeEmail: assignee?.email || '',
          cve: form.cve.trim().slice(0, 40),
          reporterId: user.uid,
          reporterEmail: user.email || '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          closedAt: null,
        })
      })
      setForm({ title: '', severity: 'High', type: '', assetName: '', assigneeId: '', cve: '', description: '' })
      setShowNew(false)
    } catch (e) {
      setErr(e.message)
    }
    setCreating(false)
  }

  const addMember = async () => {
    const email = memberEmail.trim().toLowerCase()
    if (!email || !project) return
    setMemberMsg('')
    setErr('')
    try {
      // Exact-match lookup through the email directory (the rules refuse a scan
      // of the users collection, which would expose every account's email).
      const dirSnap = await getDoc(doc(db, 'emailDirectory', email))
      if (!dirSnap.exists()) { setMemberMsg(`No Mitigo account with email ${email} yet. They must sign up first, then you can add them.`); return }
      const target = { id: dirSnap.data().uid }
      if ((project.memberIds || []).includes(target.id)) { setMemberMsg('That user is already a member of this project.'); return }
      const newMembers = [...members, { id: target.id, email, role: 'Member' }]
      await updateDoc(doc(db, 'projects', projectId), {
        memberIds: [...(project.memberIds || []), target.id],
        members: newMembers,
        updatedAt: serverTimestamp(),
      })
      setMemberEmail('')
      setMemberMsg(`${email} added to the project.`)
    } catch (e) {
      setErr(e.message)
    }
  }

  const setMemberRole = async (member, role) => {
    if (!project) return
    const managers = role === 'Manager'
      ? [...new Set([...(project.managers || []), member.id])]
      : (project.managers || []).filter(id => id !== member.id)
    const newMembers = members.map(m => m.id === member.id ? { ...m, role: m.id === project.ownerId ? 'Owner' : role } : m)
    await updateDoc(doc(db, 'projects', projectId), { managers, members: newMembers, updatedAt: serverTimestamp() })
  }

  const removeMember = async (member) => {
    if (!project || member.id === project.ownerId) return
    if (!window.confirm(`Remove ${member.email} from this project? They will lose access to its reports and comments.`)) return
    try {
      await updateDoc(doc(db, 'projects', projectId), {
        memberIds: (project.memberIds || []).filter(id => id !== member.id),
        managers: (project.managers || []).filter(id => id !== member.id),
        members: members.filter(m => m.id !== member.id),
        updatedAt: serverTimestamp(),
      })
    } catch (e) { setErr(e.message) }
  }

  const deleteProject = async () => {
    if (!window.confirm('Delete this project? The project record is removed and members lose access. Existing report documents are not deleted by this action.')) return
    try {
      await deleteDoc(doc(db, 'projects', projectId))
      onBack()
    } catch (e) { setErr(e.message) }
  }

  if (err && !project) return <><p className="err" role="alert">{err}</p><button onClick={onBack}>Back to dashboard</button></>
  if (!project || !reports) return <Loading label="Loading project…" />

  return (
    <>
      <div className="head">
        <h1>{project.name}</h1>
        <div className="row">
          <span className="p">{myRole}</span>
          <button onClick={() => setShowNew(s => !s)}>{showNew ? 'Cancel' : 'New report'}</button>
          <button onClick={onBack}>Dashboard</button>
        </div>
      </div>
      {project.description && <p className="m" style={{ marginBottom: 14 }}>{project.description}</p>}
      {err && <p className="err" role="alert">{err}</p>}

      {showNew && (
        <section className="card" style={{ marginBottom: 12 }}>
          <h2>File a finding</h2>
          <Field label="Title" value={form.title} onChange={(e) => set('title')(e.target.value)} placeholder="SQL injection in search" />
          <div className="fieldset-grid">
            <SelectField label="Severity" value={form.severity} onChange={set('severity')} options={SEVERITIES} />
            <Field label="Type (e.g. Injection, XSS, Broken access control)" value={form.type} onChange={(e) => set('type')(e.target.value)} placeholder="Injection" />
            <Field label="Asset" value={form.assetName} onChange={(e) => set('assetName')(e.target.value)} placeholder="Public API" />
            <SelectField label="Assignee" value={form.assigneeId} onChange={set('assigneeId')} options={['|Unassigned', ...members.map(m => `${m.id}|${m.email} (${m.role})`)]} />
            <Field label="CVE (optional)" value={form.cve} onChange={(e) => set('cve')(e.target.value)} placeholder="CVE-2024-3094" />
          </div>
          <TextArea label="Description (Markdown supported in the full Mitigo app)" value={form.description} onChange={(e) => set('description')(e.target.value)} placeholder="Summary, impact, steps to reproduce, proof of concept, remediation…" />
          <button className="pri" onClick={createReport} disabled={!form.title.trim() || creating}>
            {creating ? 'Filing…' : 'File report'}
          </button>
        </section>
      )}

      <section className="card wide" style={{ marginBottom: 12 }}>
        <h2>Reports<span className="sub">{filtered.length} shown</span></h2>
        <div className="row" style={{ marginBottom: 12 }}>
          <SelectField label="Severity" value={sevFilter} onChange={setSevFilter} options={['All', ...SEVERITIES]} />
          <SelectField label="Status" value={statusFilter} onChange={setStatusFilter} options={['All', ...STATUSES]} />
        </div>
        {filtered.length === 0
          ? <p className="m">No reports match. File the first finding with New report.</p>
          : (
            <table>
              <thead><tr><th>ID</th><th>Title</th><th>Severity</th><th>Status</th><th>Assignee</th><th>Created</th></tr></thead>
              <tbody>
                {filtered.map(r => (
                  <tr key={r.id} data-go onClick={() => onOpenReport(r.id)}>
                    <td className="mono">{r.refId}</td>
                    <td style={{ whiteSpace: 'normal' }}>{r.title}</td>
                    <td><SevPill sev={r.severity} /></td>
                    <td><StatusPill status={r.status} /></td>
                    <td>{r.assigneeEmail || 'Unassigned'}</td>
                    <td>{fmtDate(r.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </section>

      <div className="grid">
        <section className="card">
          <h2>Members</h2>
          <table>
            <thead><tr><th>Email</th><th>Role</th><th /></tr></thead>
            <tbody>
              {members.map(m => (
                <tr key={m.id}>
                  <td style={{ whiteSpace: 'normal' }}>{m.email || m.id}</td>
                  <td>{m.role}</td>
                  <td>
                    {canManage && m.id !== project.ownerId && (
                      <span className="row">
                        {m.role === 'Manager'
                          ? <button type="button" onClick={() => setMemberRole(m, 'Member')}>Make member</button>
                          : <button type="button" onClick={() => setMemberRole(m, 'Manager')}>Make manager</button>}
                        <button type="button" className="danger" onClick={() => removeMember(m)}>Remove</button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {canManage && (
            <div style={{ marginTop: 14 }}>
              <Field label="Add member by email (they must already have a Mitigo account)" value={memberEmail} onChange={(e) => setMemberEmail(e.target.value)} placeholder="teammate@company.com" />
              <button onClick={addMember} disabled={!memberEmail.trim()}>Add member</button>
              {memberMsg && <p className="m" style={{ fontSize: 13, marginTop: 8 }}>{memberMsg}</p>}
            </div>
          )}
          {myRole === 'Owner' && (
            <div style={{ marginTop: 16 }}>
              <button className="danger" onClick={deleteProject}>Delete project</button>
            </div>
          )}
        </section>

        <section className="card">
          <h2>Workflow</h2>
          <p className="m" style={{ fontSize: 13 }}>
            Findings move through Reported, Triaged, Assigned, In Progress, Fixed and Closed, with
            revalidation and closure requests, risk acceptance and duplicate/false-positive exits.
            Open any report to change its status, assign it, and discuss it in the comment thread.
            Every member of the project can read and update reports; only the reporter, managers and
            the owner can delete them (enforced by Firestore Security Rules).
          </p>
        </section>
      </div>
    </>
  )
}
