// CVSS base score from the picked options (3.1 and 4.0).
import { CVSS31, CVSS40 } from '@pandatix/js-cvss'

const levels = { N: 'None', L: 'Low', H: 'High' }
const impact = { H: 'High', L: 'Low', N: 'None' }
const AV = ['AV', 'Attack vector', { N: 'Network', A: 'Adjacent', L: 'Local', P: 'Physical' }]
const AC = ['AC', 'Attack complexity', { L: 'Low', H: 'High' }]
const PR = ['PR', 'Privileges required', levels]

export const METRICS = {
  '3.1': [AV, AC, PR,
    ['UI', 'User interaction', { N: 'None', R: 'Required' }], ['S', 'Scope', { U: 'Unchanged', C: 'Changed' }],
    ['C', 'Confidentiality', impact], ['I', 'Integrity', impact], ['A', 'Availability', impact]],
  '4.0': [AV, AC, ['AT', 'Attack requirements', { N: 'None', P: 'Present' }], PR,
    ['UI', 'User interaction', { N: 'None', P: 'Passive', A: 'Active' }],
    ['VC', 'Confidentiality', impact], ['VI', 'Integrity', impact], ['VA', 'Availability', impact],
    ['SC', 'Other systems: confidentiality', impact], ['SI', 'Other systems: integrity', impact], ['SA', 'Other systems: availability', impact]]
}

export function parseVector(version, vector = '') {
  const given = Object.fromEntries(vector.split('/').map(part => part.split(':')))
  return Object.fromEntries(METRICS[version].map(([key, , options]) => [key, given[key] in options ? given[key] : '']))
}

export const severityOf = (score) => score === 0 ? 'Info' : score < 4 ? 'Low' : score < 7 ? 'Medium' : score < 9 ? 'High' : 'Critical'

// Returns { vector } while options are missing, and { vector, score, severity } once all are picked.
export function scoreCvss(version, picked) {
  const set = METRICS[version].filter(([key]) => picked[key])
  const vector = [`CVSS:${version}`, ...set.map(([key]) => `${key}:${picked[key]}`)].join('/')
  if (set.length < METRICS[version].length) return { vector }
  const score = version === '3.1' ? new CVSS31(vector).BaseScore() : new CVSS40(vector).Score()
  return { vector, score, severity: severityOf(score) }
}
