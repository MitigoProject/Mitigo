import React, { useEffect, useState } from 'react'
import { db } from './firebase.js'
import {
  collection, doc, query, orderBy, onSnapshot,
  addDoc, updateDoc, deleteDoc, serverTimestamp,
} from 'firebase/firestore'
import { SEVERITIES, STATUSES, SevPill, StatusPill, Field, TextArea, SelectField, Loading, fmtDate, fmtDateTime } from './ui.jsx'
import { roleOf } from './ProjectView.jsx'

export function ReportDetail({ user, projectId, reportId, onBack, onOpenProject }) {
  const [report, setReport] = useState(null)
  const [project, setProject] = useState(null)
  const [comments, setComments] = useState([])
  const [err, setErr] = useState('')
  const [draft, setDraft] = useState(null)
  const [statusDraft, setStatusDraft] = useState('')
  const [commentText, setCommentText] = useState('')
  const [posting, setPosting] = useState(false)
  const [savedMsg, setSavedMsg] = useState('')

  useEffect(() => onSnapshot(doc(db, 'reports', reportId), (s) => {
    if (!s.exists()) { setErr('Report not found (it may have been deleted).'); setReport(null); return }
    const data = { id: s.id, ...s.data() }
    setReport(data)
    setDraft({ title: data.title || '', severity: data.severity || 'Medium', type: data.type || '', assetName: data.assetName || '', cve: data.cve || '', assigneeId: data.assigneeId || '', description: data.description || '' })
    setStatusDraft(data.status || 'Reported')
  }, (e) => setErr(e.message)), [reportId])

  useEffect(() => onSnapshot(doc(db, 'projects', projectId), (s) => {
    if (s.exists()) setProject({ id: s.id, ...s.data() })
  }, () => {}), [projectId])

  useEffect(() => {
    const q = query(collection(db, 'reports', reportId, 'comments'), orderBy('createdAt', 'asc'))
    return onSnapshot(q, (snap) => setComments(snap.docs.map(d => ({ id: d.id, ...d.data() }))), (e) => setErr(e.message))
  }, [reportId])

  const set = (k) => (v) => setDraft(d => ({ ...d, [k]: v }))
  const members = project?.members || []
  const myRole = roleOf(project, user.uid)
  const canDelete = report && (report.reporterId === user.uid || myRole === 'Owner' || myRole === 'Manager')

  const saveDetails = async () => {
    setSavedMsg('')
    setErr('')
    try {
      const assignee = members.find(m => m.id === draft.assigneeId)
      await updateDoc(doc(db, 'reports', reportId), {
        title: draft.title.trim().slice(0, 160),
        severity: draft.severity,
        type: draft.type.trim().slice(0, 80),
        assetName: draft.assetName.trim().slice(0, 120),
        cve: draft.cve.trim().slice(0, 40),
        description: draft.description.slice(0, 20000),
        assigneeId: assignee?.id || '',
        assigneeEmail: assignee?.email || '',
        updatedAt: serverTimestamp(),
      })
      setSavedMsg('Saved.')
    } catch (e) { setErr(e.message) }
  }

  const applyStatus = async () => {
    setSavedMsg('')
    setErr('')
    if (!report || statusDraft === report.status) return
    try {
      const patch = { status: statusDraft, updatedAt: serverTimestamp() }
      if (statusDraft === 'Closed' || statusDraft === 'Risk Accepted') patch.closedAt = serverTimestamp()
      if (report.closedAt && statusDraft !== 'Closed' && statusDraft !== 'Risk Accepted') patch.closedAt = null
      await updateDoc(doc(db, 'reports', reportId), patch)
      setSavedMsg(`Status changed to ${statusDraft}.`)
    } catch (e) { setErr(e.message) }
  }

  const postComment = async () => {
    const text = commentText.trim()
    if (!text || posting) return
    setPosting(true)
    setErr('')
    try {
      await addDoc(collection(db, 'reports', reportId, 'comments'), {
        authorId: user.uid,
        authorEmail: user.email || '',
        text: text.slice(0, 5000),
        createdAt: serverTimestamp(),
      })
      setCommentText('')
    } catch (e) { setErr(e.message) }
    setPosting(false)
  }

  const deleteReport = async () => {
    if (!window.confirm('Delete this report? Its comments become unreachable and this cannot be undone.')) return
    try {
      await deleteDoc(doc(db, 'reports', reportId))
      onOpenProject(projectId)
    } catch (e) { setErr(e.message) }
  }

  if (err && !report) return <><p className="err" role="alert">{err}</p><button onClick={() => onOpenProject(projectId)}>Back to project</button></>
  if (!report || !draft) return <Loading label="Loading report…" />

  return (
    <>
      <div className="head">
        <h1 style={{ fontSize: 22 }}><span className="mono m">{report.refId}</span> {report.title}</h1>
        <div className="row">
          <SevPill sev={report.severity} />
          <StatusPill status={report.status} />
          <button onClick={() => onOpenProject(projectId)}>Project</button>
          <button onClick={onBack}>Dashboard</button>
        </div>
      </div>
      <p className="m" style={{ marginBottom: 14 }}>
        Reported by {report.reporterEmail || 'unknown'} · {fmtDateTime(report.createdAt)}
        {report.assetName ? ` · Asset: ${report.assetName}` : ''}
        {report.type ? ` · Type: ${report.type}` : ''}
        {report.cve ? ` · ${report.cve}` : ''}
        {report.closedAt ? ` · Closed ${fmtDate(report.closedAt)}` : ''}
      </p>
      {err && <p className="err" role="alert">{err}</p>}
      {savedMsg && <p className="ok">{savedMsg}</p>}

      <div className="grid">
        <section className="card">
          <h2>Details</h2>
          <Field label="Title" value={draft.title} onChange={(e) => set('title')(e.target.value)} />
          <div className="fieldset-grid">
            <SelectField label="Severity" value={draft.severity} onChange={set('severity')} options={SEVERITIES} />
            <Field label="Type" value={draft.type} onChange={(e) => set('type')(e.target.value)} />
            <Field label="Asset" value={draft.assetName} onChange={(e) => set('assetName')(e.target.value)} />
            <Field label="CVE" value={draft.cve} onChange={(e) => set('cve')(e.target.value)} />
            <SelectField label="Assignee" value={draft.assigneeId} onChange={set('assigneeId')} options={['|Unassigned', ...members.map(m => `${m.id}|${m.email} (${m.role})`)]} />
          </div>
          <TextArea label="Description" value={draft.description} onChange={(e) => set('description')(e.target.value)} />
          <div className="row">
            <button className="pri" onClick={saveDetails} disabled={!draft.title.trim()}>Save changes</button>
            {canDelete && <button className="danger" onClick={deleteReport}>Delete report</button>}
          </div>
        </section>

        <section className="card">
          <h2>Workflow</h2>
          <SelectField label="Status" value={statusDraft} onChange={setStatusDraft} options={STATUSES} />
          <button className="pri" onClick={applyStatus} disabled={statusDraft === report.status}>Apply status</button>
          <p className="m" style={{ fontSize: 13, marginTop: 12 }}>
            Current status: <b style={{ color: 'var(--txt)' }}>{report.status}</b>
            {report.assigneeEmail ? <> · Assignee: {report.assigneeEmail}</> : ' · Unassigned'}
          </p>
          {report.description && (
            <>
              <h3 style={{ margin: '18px 0 8px' }}>Description</h3>
              <p style={{ whiteSpace: 'pre-wrap' }}>{report.description}</p>
            </>
          )}
        </section>
      </div>

      <section className="card wide" style={{ marginTop: 12 }}>
        <h2>Comments<span className="sub">live via onSnapshot</span></h2>
        {comments.length === 0
          ? <p className="m">No comments yet. Start the discussion below.</p>
          : comments.map(c => (
            <div className="comment" key={c.id}>
              <div><span className="who">{c.authorEmail || 'Unknown'}</span>{' '}
                <span className="when">{fmtDateTime(c.createdAt)}</span></div>
              <p style={{ whiteSpace: 'pre-wrap', marginTop: 4 }}>{c.text}</p>
            </div>
          ))}
        <TextArea label="Add a comment" value={commentText} onChange={(e) => setCommentText(e.target.value)} placeholder="Evidence, fix notes, retest results…" />
        <button className="pri" onClick={postComment} disabled={!commentText.trim() || posting}>
          {posting ? 'Posting…' : 'Post comment'}
        </button>
      </section>
    </>
  )
}
