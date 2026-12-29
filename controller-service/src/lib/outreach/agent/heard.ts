import type { TranscriptTurn } from '../turns'

// What the person really said, for what the agent passes on as theirs: a question for the team is in their own words,
// and a promise to ask the team that was not kept sends their words after the call.

const words = (s: string): string[] => s.normalize('NFC').toLowerCase().replace(/[\p{P}\p{S}]+/gu, ' ').split(/\s+/).filter(Boolean)

/** The caller's side of a transcript, a turn each, oldest first. */
export const callerWords = (turns: readonly TranscriptTurn[]): string => turns.filter(t => t.role === 'caller').map(t => t.text).join(' | ')

/**
 * Whether these words were said: two in three of them (all of one or two words) stand in what was heard, as the
 * recogniser wrote them. Made-up words are what it keeps out, not a slip of the recogniser.
 */
export function heardIt(said: string, heard: string): boolean {
  const want = words(said)
  if (!want.length) return false
  const have = new Map<string, number>()
  for (const w of words(heard)) have.set(w, (have.get(w) ?? 0) + 1)
  let found = 0
  for (const w of want) {
    const n = have.get(w) ?? 0
    if (n > 0) {
      found++
      have.set(w, n - 1)
    }
  }
  return found >= (want.length <= 2 ? want.length : Math.ceil((want.length * 2) / 3))
}

// "Team" as the agent writes it (in English letters on every call, by the prompt) or in the call's own script.
const TEAM = /\bteam\b|டீம்|टीम|టీమ్|ಟೀಮ್|ടീം|টিম|ટીમ/iu
// Asking, checking or coming back with an answer, as a stem: the Indian languages join them to the word before.
const ASK_EN = /\b(ask|asking|check|checking|confirm|find out|get back|let you know|tell you|update you|come back to you)\b/i
const ASK = /पूछ|बता|चेक|कन्फर्म|विचार|सांग|कळव|கேட்டு|கேக்க|கேட்க|சொல்ற|சொல்லுவ|செக்|అడిగి|అడుగు|చెప్త|చెబుత|చెక్|ಕೇಳಿ|ಕೇಳ್ತ|ಹೇಳ್ತ|ಹೇಳುತ್ತ|ಚೆಕ್|ചോദിച്ച|ചോദിക്ക|പറയാം|ചെക്ക്|জিজ্ঞেস|জিজ্ঞাসা|জানা|চেক|પૂછ|જણાવ|ચેક/u

/** Whether an agent line promises to ask the team or to come back with the team's answer. */
export const promisesToAsk = (line: string): boolean => TEAM.test(line) && (ASK_EN.test(line) || ASK.test(line))

/**
 * The person's words before each promise to ask the team: their turns since the agent last spoke, else their last one.
 * `fixed`: lines from code (a failed change, the hand-over), which are no promise of the agent's.
 */
export function promisedQuestions(turns: readonly TranscriptTurn[], fixed: ReadonlySet<string> = new Set()): string[] {
  const out: string[] = []
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i]
    if (t.role !== 'agent' || t.fixed || fixed.has(t.text.trim()) || !promisesToAsk(t.text)) continue
    const before: string[] = []
    for (let j = i - 1; j >= 0 && turns[j].role === 'caller'; j--) before.unshift(turns[j].text)
    if (!before.length) for (let j = i - 1; j >= 0; j--) if (turns[j].role === 'caller') { before.push(turns[j].text); break }
    const said = before.join(' ').trim().slice(0, 300)
    if (said && !out.includes(said)) out.push(said)
  }
  return out
}
