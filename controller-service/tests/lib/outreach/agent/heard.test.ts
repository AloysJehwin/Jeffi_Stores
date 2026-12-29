import { describe, expect, it } from 'vitest'
import { callerWords, heardIt, promisedQuestions, promisesToAsk } from '@controller/lib/outreach/agent/heard'
import type { TranscriptTurn } from '@controller/lib/outreach/turns'

const turn = (role: 'agent' | 'caller', text: string, o: Partial<TranscriptTurn> = {}): TranscriptTurn => ({ role, text, ...o })

describe('heardIt', () => {
  const heard = 'hello | Can the site have both Tamil and English? | ok'

  it('takes their words as said, with a slip of the recogniser, case and marks aside', () => {
    expect(heardIt('can the site have both Tamil and English', heard)).toBe(true)
    expect(heardIt('Can the website have both Tamil and English?', heard)).toBe(true)
    expect(heardIt('ரெண்டு language-லயும் site இருக்குமா', 'சரி | ரெண்டு language-லயும் site இருக்குமா?')).toBe(true)
  })

  it('keeps out what nobody said, and a short question must be there whole', () => {
    expect(heardIt('what is the price after the trial', heard)).toBe(false)
    expect(heardIt('price?', heard)).toBe(false)
    expect(heardIt('Tamil English', heard)).toBe(true)
    expect(heardIt('', heard)).toBe(false)
    expect(heardIt('both both both', 'both')).toBe(false)
  })

  it('reads only the caller’s side of a transcript', () => {
    expect(callerWords([turn('agent', 'Shall I send it?'), turn('caller', 'yes'), turn('caller', 'send it')])).toBe('yes | send it')
  })
})

describe('promisesToAsk', () => {
  it('finds a promise to ask the team in English and in the call’s own language', () => {
    for (const line of [
      "I'll ask our team and get back to you.",
      'Let me check with the team on that.',
      'Our team will confirm it.',
      'मैं हमारी team से पूछकर बताती हूँ।',
      'நான் team-கிட்ட கேட்டு சொல்றேன்.',
      'నేను మా టీమ్‌ని అడిగి చెప్తాను.',
    ]) expect(promisesToAsk(line), line).toBe(true)
  })

  it('leaves lines that only name the team', () => {
    for (const line of ['Our team will send you the links on WhatsApp.', 'Someone from our team can call you.', 'Which team do you support?', 'I will check the address.'])
      expect(promisesToAsk(line), line).toBe(false)
  })
})

describe('promisedQuestions', () => {
  it('takes their words since the agent last spoke, once, and skips lines from code', () => {
    const turns = [
      turn('agent', 'Shall I send the preview?'),
      turn('caller', 'Yes.'),
      turn('caller', 'Can it take bookings too?'),
      turn('agent', "Good one, I'll ask our team and get back to you."),
      turn('caller', 'Okay.'),
      turn('agent', "Sorry, I couldn't change that just now. Our team will check it for you.", { fixed: false }),
      turn('agent', 'Let me check with the team.'),
      turn('agent', 'I will ask our team about that too.'),
    ]
    const fixed = new Set(["Sorry, I couldn't change that just now. Our team will check it for you."])
    expect(promisedQuestions(turns, fixed)).toEqual(['Yes. Can it take bookings too?', 'Okay.'])
    expect(promisedQuestions([turn('agent', "I'll ask our team.")])).toEqual([])
  })
})
