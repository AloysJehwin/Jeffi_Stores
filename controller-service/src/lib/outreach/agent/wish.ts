// A change wish as the agent words it can open with its own remark ("The owner approved the preview and asked for more
// photos"); the builder took every word as the wish. Only a bare approval at the start is moved out as a note for the
// team; everything else goes to the builder as written. When in doubt the sentence is left whole: a wrong cut can turn
// a wish around ("should not be shown").

const WHO = String.raw`(?:the\s+)?(?:owner|customer|client|caller|shopkeeper|they|he|she)`
const LIKED = String.raw`(?:has\s+|have\s+)?(?:approved|liked|loved|likes|loves|is\s+happy\s+with|was\s+happy\s+with|are\s+happy\s+with|is\s+fine\s+with|agreed\s+to|said\s+yes\s+to)`
const WHAT = String.raw`(?:the\s+(?:preview|site|website|design|page|draft)|it|everything)(?:\s+so\s+far)?`
const LEAD = new RegExp(String.raw`^${WHO}\s+${LIKED}\s+${WHAT}\s*(?:,\s*(?:and|but)?|\s+(?:and|but))\s+`, 'i')
const ONLY = new RegExp(String.raw`^${WHO}\s+${LIKED}\s+${WHAT}\s*[.!]?$`, 'i')
// Words that change what a sentence asks: such a sentence is never cut.
const CAREFUL = /\b(?:not|no|never|none|nothing|without|except|unless|only\s+if|instead|rather|should|shouldn't|don't|doesn't|didn't|won't|can't|isn't|aren't|but\s+not|with\s+the\s+change)\b|n't\b/i

function sentence(raw: string): { wish: string; note: string } {
  const s = raw.trim()
  if (!s) return { wish: '', note: '' }
  if (ONLY.test(s)) return { wish: '', note: s.replace(/[.!]$/, '') }
  const lead = LEAD.exec(s)
  if (!lead || CAREFUL.test(s)) return { wish: s, note: '' }
  const rest = s.slice(lead[0].length).trim()
  return rest ? { wish: rest, note: lead[0].replace(/\s*(?:,\s*(?:and|but)?|\s+(?:and|but))\s+$/i, '').trim() } : { wish: s, note: '' }
}

/** The wish for the builder and, apart, a bare approval the agent put before it (for the team only). */
export function wishOnly(text: string): { wish: string; note: string } {
  const t = (typeof text === 'string' ? text : '').replace(/\s+/g, ' ').trim()
  const parts = t.split(/(?<=[.!?])\s+/).map(sentence)
  return { wish: parts.map(p => p.wish).filter(Boolean).join(' '), note: parts.map(p => p.note).filter(Boolean).join('. ') }
}
