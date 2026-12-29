import { describe, it, expect } from 'vitest'
import { heldMessage, waitMessage } from '@controller/lib/outreach/workflows/hold-text'

const NOW = new Date('2026-12-04T06:00:00.000Z')
const later = (min: number) => new Date(NOW.getTime() + min * 60_000).toISOString()

describe('waitMessage', () => {
  it('says what a step waits for and for how long, in plain words', () => {
    expect(waitMessage(['site.ready'], later(2), NOW)).toBe(`Waiting for the site to be finished, at most 2 minutes (until ${later(2)})`)
    expect(waitMessage(['site.published', 'whatsapp.reply', 'call.incoming', 'whatsapp.reply'], later(2880), NOW)).toBe(
      `Waiting for the site to go live or their reply on WhatsApp or their call, at most about 2 days (until ${later(2880)})`
    )
    expect(waitMessage(['call.ended'], later(180), NOW)).toBe(`Waiting for the call to end, at most about 3 hours (until ${later(180)})`)
    expect(waitMessage(['approval.decided'], null, NOW)).toBe("Waiting for a team member's decision")
    // An event it has no words for is named as it is.
    expect(waitMessage(['some.event'], later(1), NOW)).toBe(`Waiting for some.event, at most a minute (until ${later(1)})`)
  })
})

describe('heldMessage', () => {
  it('says why a step is held and when it tries again', () => {
    expect(heldMessage('dial_failed', '2026-12-04T06:10:00.000Z')).toBe('Held: the phone provider refused the call. Tries again at 2026-12-04T06:10:00.000Z')
  })
})
