// GitBook-style documentation guide for /docs.
// Layout: left sidebar (sections + topics, collapsible), centre article
// (Markdown from docs-content-*.js, rendered by the safe markdown.js
// renderer), right "On this page" table of contents with scroll-spy,
// plus prev/next navigation across the flattened topic order.
// The active topic is encoded in the URL hash (/docs#some-topic) so guide
// pages are deep-linkable and the browser back button works.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from './store.jsx'
import { renderMarkdown } from './markdown.js'
import { DOCS_A } from './docs-content-a.js'
import { DOCS_B } from './docs-content-b.js'
import { DOCS_C } from './docs-content-c.js'
import { DOCS_D } from './docs-content-d.js'
import { DOCS_E } from './docs-content-e.js'

export const DOC_SECTIONS = [...DOCS_A, ...DOCS_B, ...DOCS_C, ...DOCS_D, ...DOCS_E]
const FLAT = DOC_SECTIONS.flatMap(section =>
  section.topics.map(topic => ({ ...topic, sectionId: section.id, sectionTitle: section.title })))
const BY_SLUG = Object.fromEntries(FLAT.map(t => [t.slug, t]))
const EXTERNAL = [
  ['NVD', 'https://nvd.nist.gov'],
  ['OSV', 'https://osv.dev'],
  ['CISA KEV catalog', 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog'],
  ['CVSS (FIRST)', 'https://www.first.org/cvss/'],
  ['OWASP', 'https://owasp.org'],
  ['CVE.org', 'https://www.cve.org'],
]

const slugFromHash = () => {
  if (typeof window === 'undefined') return FLAT[0].slug
  const raw = decodeURIComponent(window.location.hash.replace(/^#\/?/, '').split('?')[0].split('&')[0])
  return BY_SLUG[raw] ? raw : FLAT[0].slug
}

const stripMd = (s) => String(s || '')
  .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/[*_`#>]/g, '')
  .trim()

export const slugifyHeading = (text) => stripMd(text).toLowerCase()
  .replace(/&/g, ' and ')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '') || 'section'

// Headings in document order (skipping fenced code), with unique ids.
const extractHeadings = (body) => {
  const out = []
  const seen = new Map()
  let inFence = false
  for (const line of String(body || '').split('\n')) {
    if (/^```/.test(line.trim())) { inFence = !inFence; continue }
    if (inFence) continue
    const m = line.match(/^(#{1,4})\s+(.+?)\s*$/)
    if (!m) continue
    const base = slugifyHeading(m[2])
    const n = (seen.get(base) || 0) + 1
    seen.set(base, n)
    out.push({ level: m[1].length, text: stripMd(m[2]), id: n === 1 ? base : `${base}-${n}` })
  }
  return out
}

// Inject ids into the rendered <h1>..<h4> tags, in the same order the
// headings were extracted from the Markdown source.
const htmlWithHeadingIds = (body, headings) => {
  let i = 0
  return renderMarkdown(body).replace(/<h([1-4])>/g, (_m, lvl) => {
    const h = headings[i++]
    return h ? `<h${lvl} id="${h.id}">` : `<h${lvl}>`
  })
}

const snippetFor = (body, q) => {
  const clean = stripMd(body).replace(/\s+/g, ' ')
  const idx = clean.toLowerCase().indexOf(q)
  if (idx < 0) return clean.slice(0, 150) + '…'
  const start = Math.max(0, idx - 55)
  return (start > 0 ? '…' : '') + clean.slice(start, idx + q.length + 95) + '…'
}

export function DocsGuide() {
  const ctx = useApp()
  // Start on the first topic for SSR/hydration parity; the mount effect
  // below then syncs the active topic from the URL hash (deep links).
  const [activeSlug, setActiveSlug] = useState(FLAT[0].slug)
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(() => ({ [FLAT[0].sectionId]: true }))
  const [mobileOpen, setMobileOpen] = useState(false)
  const [activeHeading, setActiveHeading] = useState('')
  const [copied, setCopied] = useState(false)
  const searchRef = useRef(null)
  const articleRef = useRef(null)

  const active = BY_SLUG[activeSlug] || FLAT[0]
  const flatIndex = FLAT.findIndex(t => t.slug === active.slug)
  const prev = FLAT[flatIndex - 1] || null
  const next = FLAT[flatIndex + 1] || null
  const headings = useMemo(() => extractHeadings(active.body), [active.body])
  const toc = useMemo(() => headings.filter(h => h.level >= 2), [headings])
  const html = useMemo(() => htmlWithHeadingIds(active.body, headings), [active.body, headings])
  const minutes = Math.max(1, Math.round(String(active.body).split(/\s+/).length / 200))

  const selectTopic = (slug) => {
    if (!BY_SLUG[slug]) return
    setMobileOpen(false)
    setCopied(false)
    setActiveSlug(slug)
    setExpanded(prevExp => ({ ...prevExp, [BY_SLUG[slug].sectionId]: true }))
    if (typeof window !== 'undefined' && window.location.hash !== '#' + slug) {
      window.location.hash = slug
    }
  }

  // Keep the open topic in sync with the URL hash (deep links, back button).
  useEffect(() => {
    const onHash = () => {
      const slug = slugFromHash()
      setActiveSlug(slug)
      setExpanded(prevExp => ({ ...prevExp, [BY_SLUG[slug].sectionId]: true }))
    }
    onHash()
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // New topic: jump back to the top of the article and reset scroll-spy.
  useEffect(() => {
    setActiveHeading('')
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'auto' })
  }, [activeSlug])

  // ⌘K / Ctrl+K focuses guide search (GitBook-style shortcut).
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Scroll-spy for the "On this page" rail.
  useEffect(() => {
    const onScroll = () => {
      const root = articleRef.current
      if (!root) return
      const els = root.querySelectorAll('.guide-md h2[id], .guide-md h3[id]')
      let current = ''
      els.forEach(el => { if (el.getBoundingClientRect().top <= 150) current = el.id })
      if (current) setActiveHeading(current)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [activeSlug, html])

  const scrollToHeading = (id) => {
    setActiveHeading(id)
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const copyLink = async () => {
    const url = `${window.location.origin}/docs#${active.slug}`
    try { await navigator.clipboard.writeText(url); setCopied(true) } catch { setCopied(false) }
  }

  const q = query.trim().toLowerCase()
  const results = useMemo(() => {
    if (!q) return []
    const scored = []
    for (const t of FLAT) {
      const titleHit = t.title.toLowerCase().includes(q)
      const sectionHit = t.sectionTitle.toLowerCase().includes(q)
      const bodyHit = t.body.toLowerCase().includes(q)
      if (titleHit || sectionHit || bodyHit) {
        scored.push({ t, score: (titleHit ? 3 : 0) + (sectionHit ? 2 : 0) + (bodyHit ? 1 : 0) })
      }
    }
    return scored.sort((a, b) => b.score - a.score || a.t.title.localeCompare(b.t.title)).slice(0, 40)
  }, [q])

  const siblings = DOC_SECTIONS.find(s => s.id === active.sectionId)?.topics || []

  return (
    <div className="guide">
      <div className="guide-top">
        <span className="logo" onClick={() => ctx.nav('landing')} style={{ fontSize: 16 }}>Mitigo</span>
        <span className="guide-top-title">Guide</span>
        <span className="p guide-count">{FLAT.length} topics · {DOC_SECTIONS.length} sections</span>
        <span className="guide-top-right row">
          <a href="/terms">Terms</a>
          <a href="/privacy">Privacy</a>
          {ctx.user
            ? <a className="btnlink pri" href="/dashboard">Open the app</a>
            : <><a className="btnlink" href="/login">Sign in</a><a className="btnlink pri" href="/login">Create account</a></>}
        </span>
      </div>

      <div className="guide-layout">
        <aside className={'guide-side' + (mobileOpen ? ' open' : '')} aria-label="Guide navigation">
          <div className="guide-search">
            <input ref={searchRef} value={query} aria-label="Search the guide"
              placeholder="Search the guide…  ⌘K"
              onChange={e => setQuery(e.target.value)} />
            {query
              ? <button type="button" onClick={() => setQuery('')} aria-label="Clear search">Clear</button>
              : <kbd>⌘K</kbd>}
          </div>

          {q ? (
            <div className="guide-results">
              <p className="m" style={{ fontSize: 12.5, margin: '2px 2px 10px' }}>
                {results.length ? `${results.length}${results.length === 40 ? '+' : ''} result${results.length === 1 ? '' : 's'} for “${query.trim()}”` : `No topics match “${query.trim()}”`}
              </p>
              {results.map(({ t }) => (
                <button key={t.slug} type="button"
                  className={'guide-result' + (t.slug === active.slug ? ' on' : '')}
                  onClick={() => selectTopic(t.slug)}>
                  <span className="guide-result-sec">{t.sectionTitle}</span>
                  <span className="guide-result-title">{t.title}</span>
                  <span className="guide-result-snip">{snippetFor(t.body, q)}</span>
                </button>
              ))}
              {!results.length && (
                <p className="m" style={{ fontSize: 12.5 }}>
                  Try “CVSS”, “backup”, “export”, “invite” or “webhook” - or browse
                  Troubleshooting in the sidebar.
                </p>
              )}
            </div>
          ) : (
            <nav className="guide-tree" aria-label="Guide sections">
              <button type="button"
                className={'guide-home' + (active.slug === FLAT[0].slug ? ' on' : '')}
                onClick={() => selectTopic(FLAT[0].slug)}>
                ⌂ Guide home
              </button>
              {DOC_SECTIONS.map(section => {
                const open = !!expanded[section.id] || section.id === active.sectionId
                return (
                  <div className="guide-sec" key={section.id}>
                    <button type="button" className="guide-sec-head" aria-expanded={open}
                      onClick={() => setExpanded(prevExp => ({ ...prevExp, [section.id]: !open }))}>
                      <span className="guide-sec-caret">{open ? '▾' : '▸'}</span>
                      <span>{section.title}</span>
                      <span className="pillnum">{section.topics.length}</span>
                    </button>
                    {open && section.topics.map(topic => (
                      <button key={topic.slug} type="button"
                        className={'guide-topic' + (topic.slug === active.slug ? ' on' : '')}
                        aria-current={topic.slug === active.slug ? 'page' : undefined}
                        onClick={() => selectTopic(topic.slug)}>
                        {topic.title}
                      </button>
                    ))}
                  </div>
                )
              })}
            </nav>
          )}

          <div className="guide-side-foot">
            <div className="guide-ext-title">External references</div>
            {EXTERNAL.map(([name, url]) => (
              <a key={url} href={url} target="_blank" rel="noopener noreferrer">{name} ↗</a>
            ))}
            <button type="button" className="guide-ext-more" onClick={() => selectTopic('external-resources')}>
              All external resources in the guide →
            </button>
            <div className="guide-ext-title" style={{ marginTop: 14 }}>Contribute & support</div>
            <a href="https://github.com/alham-rizvi/swift-shield-launchpad/fork" target="_blank" rel="noopener noreferrer">Contribute: fork on GitHub ↗</a>
            <a href="https://github.com/alham-rizvi/swift-shield-launchpad/issues/new" target="_blank" rel="noopener noreferrer">Report an issue ↗</a>
            <a href="https://github.com/alham-rizvi/swift-shield-launchpad/issues" target="_blank" rel="noopener noreferrer">Browse open issues ↗</a>
            <p className="m" style={{ fontSize: 12, marginTop: 10 }}>
              {FLAT.length} topics across {DOC_SECTIONS.length} sections - including
              troubleshooting for the errors you are most likely to meet.
            </p>
          </div>
        </aside>

        <main className="guide-main">
          <div className="guide-mobilebar">
            <button type="button" onClick={() => setMobileOpen(o => !o)} aria-expanded={mobileOpen}>
              {mobileOpen ? '✕ Close topics' : '☰ Topics & search'}
            </button>
            <span className="m" style={{ fontSize: 12.5 }}>{active.sectionTitle} · {flatIndex + 1} of {FLAT.length}</span>
          </div>

          <article className="guide-article" ref={articleRef}>
            <p className="guide-crumb m">
              <button type="button" className="guide-crumb-link" onClick={() => selectTopic(FLAT[0].slug)}>Guide</button>
              {' / '}
              <span>{active.sectionTitle}</span>
              {' / '}
              <span style={{ color: 'var(--txt)' }}>{active.title}</span>
            </p>
            <h1 className="guide-h1">{active.title}</h1>
            <div className="guide-meta row">
              <span className="p">{active.sectionTitle}</span>
              <span className="m" style={{ fontSize: 12.5 }}>≈ {minutes} min read</span>
              <span className="m" style={{ fontSize: 12.5 }}>Topic {flatIndex + 1} of {FLAT.length}</span>
              <button type="button" className="guide-copy" onClick={copyLink}>
                {copied ? 'Link copied ✓' : 'Copy link'}
              </button>
            </div>

            {toc.length > 0 && (
              <details className="guide-toc-mobile">
                <summary>On this page</summary>
                <nav aria-label="On this page">
                  {toc.map(h => (
                    <button key={h.id} type="button"
                      className={'guide-toc-link lvl' + h.level + (activeHeading === h.id ? ' on' : '')}
                      onClick={() => scrollToHeading(h.id)}>
                      {h.text}
                    </button>
                  ))}
                </nav>
              </details>
            )}

            <div className="md guide-md" dangerouslySetInnerHTML={{ __html: html }} />

            {active.slug === 'welcome' && (
              <div className="guide-index">
                <h2>Browse all {FLAT.length} topics</h2>
                <div className="guide-index-grid">
                  {DOC_SECTIONS.map(section => (
                    <div className="guide-index-card" key={section.id}>
                      <h3>{section.title}</h3>
                      {section.topics.map(topic => (
                        <button key={topic.slug} type="button" onClick={() => selectTopic(topic.slug)}>
                          {topic.title}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <nav className="guide-pn" aria-label="Previous and next topics">
              {prev ? (
                <button type="button" className="guide-pn-card" onClick={() => selectTopic(prev.slug)}>
                  <span className="m">← Previous</span>
                  <b>{prev.title}</b>
                  <span className="m">{prev.sectionTitle}</span>
                </button>
              ) : <span />}
              {next ? (
                <button type="button" className="guide-pn-card next" onClick={() => selectTopic(next.slug)}>
                  <span className="m">Next →</span>
                  <b>{next.title}</b>
                  <span className="m">{next.sectionTitle}</span>
                </button>
              ) : <span />}
            </nav>
            {!next && (
              <p className="m" style={{ fontSize: 13, marginTop: 12 }}>
                That is the end of the guide - back to{' '}
                <button type="button" className="guide-crumb-link" onClick={() => selectTopic(FLAT[0].slug)}>the beginning</button>{' '}
                or into the app.</p>
            )}
          </article>

          <footer className="appfoot">
            <a href="/">Home</a><a href="/docs">Guide</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a>
            <span>Mitigo vulnerability tracker</span>
          </footer>
        </main>

        <aside className="guide-toc" aria-label="On this page">
          <div className="guide-toc-sticky">
            <div className="guide-toc-title">On this page</div>
            {toc.length ? (
              <nav>
                {toc.map(h => (
                  <button key={h.id} type="button"
                    className={'guide-toc-link lvl' + h.level + (activeHeading === h.id ? ' on' : '')}
                    onClick={() => scrollToHeading(h.id)}>
                    {h.text}
                  </button>
                ))}
              </nav>
            ) : (
              <nav>
                {siblings.map(topic => (
                  <button key={topic.slug} type="button"
                    className={'guide-toc-link' + (topic.slug === active.slug ? ' on' : '')}
                    onClick={() => selectTopic(topic.slug)}>
                    {topic.title}
                  </button>
                ))}
              </nav>
            )}
            <div className="guide-toc-box">
              <b>Stuck?</b>
              <p>Error pages decoded, field-by-field:</p>
              <button type="button" onClick={() => selectTopic('err-sign-in')}>“Sign in required”</button>
              <button type="button" onClick={() => selectTopic('err-required-fields')}>Report won’t submit</button>
              <button type="button" onClick={() => selectTopic('err-files')}>Files too large</button>
              <button type="button" onClick={() => selectTopic('err-cve-lookup')}>CVE lookup failing</button>
              <button type="button" onClick={() => selectTopic('external-resources')}>External resources →</button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}
