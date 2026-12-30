// A small, safe Markdown renderer for report text. Everything is HTML-escaped
// first; the only tags that can appear are the ones this file creates, and
// links/images are restricted to http(s) (mailto for links). Supports:
// headings, paragraphs, bold/italic, inline code, fenced code blocks, lists,
// blockquotes, horizontal rules, tables and images.
// Pure string -> string, so it is unit-testable (src/test/markdown.test.ts).

const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const SAFE_URL = /^(https?|mailto):/i

function inline(escaped) {
  const codes = []
  let s = escaped.replace(/`([^`\n]+)`/g, (_m, code) => {
    codes.push(code)
    return `\u0000${codes.length - 1}\u0000`
  })
  s = s.replace(/!\[([^\]]*)\]\((https?:[^)\s]+)\)/g, '<img alt="$1" src="$2" loading="lazy">')
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text, url) =>
    SAFE_URL.test(url) ? `<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>` : text)
  s = s.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>')
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  s = s.replace(/(^|[^\w*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
  s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>')
  return s.replace(/\u0000(\d+)\u0000/g, (_m, i) => `<code>${codes[Number(i)]}</code>`)
}

const isTableSep = (line) => /^\s*\|?[\s|:-]+\|?\s*$/.test(line) && line.includes('-')
const splitRow = (line) => {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|')) s = s.slice(0, -1)
  return s.split('|').map(c => c.trim())
}

export function renderMarkdown(text) {
  const lines = esc(String(text ?? '')).replace(/\r\n?/g, '\n').split('\n')
  const out = []
  let i = 0
  const isBlockStart = (line) =>
    /^```/.test(line) || /^#{1,6}\s/.test(line) || /^\s*([-*]|>|&gt;|\d+\.)\s/.test(line) ||
    /^\s*(---+|\*\*\*+|___+)\s*$/.test(line) || (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1]))

  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }

    // Fenced code
    if (/^```/.test(line)) {
      const buf = []
      i++
      while (i < lines.length && !/^```/.test(lines[i])) { buf.push(lines[i]); i++ }
      i++
      out.push(`<pre><code>${buf.join('\n')}</code></pre>`)
      continue
    }
    // Table: header row followed by a separator row
    if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = splitRow(line)
      i += 2
      const rows = []
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) { rows.push(splitRow(lines[i])); i++ }
      out.push('<table><thead><tr>' + head.map(h => `<th>${inline(h)}</th>`).join('') + '</tr></thead><tbody>' +
        rows.map(r => '<tr>' + head.map((_h, c) => `<td>${inline(r[c] || '')}</td>`).join('') + '</tr>').join('') +
        '</tbody></table>')
      continue
    }
    // Heading
    const h = line.match(/^(#{1,6})\s+(.*)$/)
    if (h) { out.push(`<h${h[1].length}>${inline(h[2].trim())}</h${h[1].length}>`); i++; continue }
    // Horizontal rule
    if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(line)) { out.push('<hr>'); i++; continue }
    // Blockquote (the source was HTML-escaped first, so `>` arrives as &gt;)
    if (/^\s*(>|&gt;)\s?/.test(line)) {
      const buf = []
      while (i < lines.length && /^\s*(>|&gt;)\s?/.test(lines[i])) { buf.push(lines[i].replace(/^\s*(>|&gt;)\s?/, '')); i++ }
      out.push(`<blockquote><p>${inline(buf.join(' '))}</p></blockquote>`)
      continue
    }
    // Lists
    if (/^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line)
      const items = []
      while (i < lines.length && (/^\s*[-*]\s+/.test(lines[i]) || /^\s*\d+\.\s+/.test(lines[i]))) {
        items.push(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, '')); i++
      }
      const tag = ordered ? 'ol' : 'ul'
      out.push(`<${tag}>` + items.map(x => `<li>${inline(x)}</li>`).join('') + `</${tag}>`)
      continue
    }
    // Paragraph: consume until a blank line or another block starts
    const buf = [line]; i++
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) { buf.push(lines[i]); i++ }
    out.push(`<p>${inline(buf.join(' '))}</p>`)
  }
  return out.join('\n')
}
