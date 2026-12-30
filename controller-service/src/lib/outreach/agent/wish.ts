// A change wish as the agent words it can carry its own remark ("The owner approved the preview and asked for more
// photos to be added"); the builder takes every word as the wish, so the remark ended up on the site. Split here: the
// wish goes to the builder as an order, the remark is kept as a note for the team and never reaches the site.

const WHO = String.raw`(?:the\s+)?(?:owner|customer|client|caller|shopkeeper|they|he|she)`
const LIKED = String.raw`(?:has\s+|have\s+)?(?:approved|liked|loved|likes|loves|is\s+happy\s+with|was\s+happy\s+with|are\s+happy\s+with|agreed\s+to|said\s+yes\s+to|confirmed)`
const LEAD = new RegExp(String.raw`^${WHO}\s+${LIKED}\b[^,.;]*?(?:,\s*(?:and\s+|but\s+)?|\s+and\s+|\s+but\s+)`, 'i')
const ONLY_LIKED = new RegExp(String.raw`^${WHO}\s+${LIKED}\b[^,;]*$`, 'i')
const ASKED = new RegExp(String.raw`^(?:${WHO}\s+)?(?:has\s+|have\s+)?(?:asked|asks|want|wants|wanted|would\s+like|requested|requests|said)\s+(?:for\s+)?(?:us\s+)?(?:to\s+|that\s+)?`, 'i')
const PASSIVE = /^(.+?)\s+(?:to\s+be|be)\s+(added|shown|removed|changed|replaced|updated|put)\b(.*)$/i
const VERB: Record<string, string> = { added: 'Add', shown: 'Show', removed: 'Remove', changed: 'Change', replaced: 'Replace', updated: 'Update', put: 'Put' }

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)
const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s,;:-]+|[\s,;:]+$/g, '').trim()

/** One sentence: the remark before the wish moved out, reported speech turned into the order itself. */
function sentence(raw: string): { wish: string; note: string } {
  let s = tidy(raw.replace(/\.$/, ''))
  let note = ''
  const lead = LEAD.exec(s)
  if (!lead && ONLY_LIKED.test(s)) return { wish: '', note: s }
  if (lead) {
    note = tidy(lead[0].replace(/\s+(?:and|but)\s*$|,\s*(?:and|but)?\s*$/i, ''))
    s = s.slice(lead[0].length)
  }
  s = s.replace(ASKED, '')
  const p = PASSIVE.exec(s)
  if (p) s = `${VERB[p[2].toLowerCase()]} ${p[1].replace(/^(?:the\s+site\s+)?(?:for\s+)?/i, '')}${p[3]}`
  return { wish: cap(tidy(s)), note }
}

/** The order for the builder and, apart, any remark (for the team only). Words in quotes are left as they are. */
export function wishOnly(text: string): { wish: string; note: string } {
  const t = (typeof text === 'string' ? text : '').replace(/\s+/g, ' ').trim()
  if (/["“”]/.test(t)) return { wish: t, note: '' }
  const parts = t.split(/(?<=[.!?])\s+/).map(sentence)
  return { wish: parts.map(p => p.wish).filter(Boolean).join('. '), note: parts.map(p => p.note).filter(Boolean).join('. ') }
}
