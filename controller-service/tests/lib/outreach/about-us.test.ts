import { describe, it, expect, vi } from 'vitest'

vi.mock('@controller/lib/outreach/agent/catalog', async () => await import('./agent/skill-fake-catalog'))

import { SHOWCASE_MULTILINGUAL_PRICE_INR, SHOWCASE_PICTURE_PRICE_INR, SHOWCASE_PRICE_INR, SHOWCASE_REDESIGN_PRICE_INR, SHOWCASE_TRIAL_DAYS } from '@/lib/showcase/types'
import { ABOUT_US_HEADING, aboutUsBlock, aboutUsNotice, numberFrom } from '@controller/lib/outreach/about-us'
import { spokenPrice, type PricedItem } from '@controller/lib/outreach/offer'
import { BUILTIN_SKILLS, DEFAULT_SKILL_SLUG } from '@controller/lib/outreach/agent/skill/builtin'
import { parseSkill } from '@controller/lib/outreach/agent/skill/parse'
import { renderSystemPrompt } from '@controller/lib/outreach/agent/skill/render'
import type { RenderContext } from '@controller/lib/outreach/agent/types'
import { nodeSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { PERSONA_NAMES, SCRIPT_VERSION } from '@controller/lib/outreach/prompt'

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`
const ALL_TOOLS = new Set(['askTeam', 'optOut', 'handOff'])

// What a shop asks on the call, and the words the answer has to rest on.
const QUESTIONS: [question: string, needs: string[]][] = [
  ['Who are you, which company is this?', ['Jeffi Stores', 'an Indian company']],
  ['What do you people do?', ['makes websites and online stores for small businesses']],
  ['What is this website you are talking about?', ['one page for their business']],
  ['What will be on it?', ['what they offer', 'photos', 'reviews', 'opening hours', 'the address with a map']],
  ['Can my customers call me from it?', ['buttons to call or WhatsApp them']],
  ['How much does it cost?', [`then it is ${rupees(SHOWCASE_PRICE_INR)} a month`]],
  ['Is making it really free?', ['making it costs nothing']],
  ['Do I have to give my card now?', ['needs no card']],
  ['How long is it free?', [`the first ${SHOWCASE_TRIAL_DAYS} days are free`]],
  ['Will you cut money from my account without asking?', ['Nothing is charged by itself']],
  ["What if I don't pay after the free days?", ['the site just goes offline', 'paying brings it back']],
  ['Can I put my own photos on it?', ['their own photos']],
  ['Can it be in Tamil as well?', ['every site is made in English', `switched on from their dashboard as an add-on, ${rupees(SHOWCASE_MULTILINGUAL_PRICE_INR)} a month`, 'Never offer it yourself']],
  ['Can you make pictures of my shop?', [`a picture made by AI is ${rupees(SHOWCASE_PICTURE_PRICE_INR)}`]],
  ["I don't like the design, can you make a new one?", ['another look', 'within a second or two, and is free', 'Never a whole new design on a call']],
  ['Can you make it like the site my cousin has?', ['Something no ready-made design can do', 'their wish is noted for our team']],
  ['Can I sell my products online with this?', ['An online store adds their products with prices, a cart']],
  ['Can customers pay online?', ['payment by UPI, cards or cash on delivery']],
  ['Who will deliver the orders?', ['delivery booking']],
  ['Do you give GST bills?', ['GST bills']],
  ['What do I need for an online store?', ['their PAN', 'a GST certificate or another registration proof', 'a bank account']],
  ['How much is the online store?', ['priced by its size', 'call askTeam, and our team tells them']],
  ['How do I change something on it later?', ['on this call or on WhatsApp', 'they can change it themselves too']],
  ['How do I cancel it?', ['nothing to cancel in the free days', 'turn autopay off in their dashboard', 'to the end of the paid month']],
  ['Where did you get my number?', ["from their business's listing on Google Maps"]],
  ["Don't call me again.", ['call optOut']],
  ['Are you a real person or a computer?', ['you are our AI assistant', 'never deny it']],
  ['Can I talk to someone from your team?', ['on WhatsApp at any time', 'call handOff']],
]

const NOW = new Date('2026-12-29T06:00:00Z')
const ctx = (over: Partial<RenderContext> = {}): RenderContext => ({
  channel: 'voice',
  language: 'en',
  personaName: PERSONA_NAMES.en,
  business: 'Ravi Stores',
  owner: 'Ravi',
  category: 'Sweet shop',
  city: 'Madurai',
  status: 'interested',
  now: NOW,
  continuing: false,
  consentWhatsApp: false,
  previewStarted: false,
  published: false,
  known: {},
  scriptVersion: SCRIPT_VERSION,
  ...over,
})
const skill = parseSkill(BUILTIN_SKILLS.find(b => b.slug === DEFAULT_SKILL_SLUG)!.content, { builtin: true }).skill!
// The block, not a rule that names it: its heading starts a line.
const HEAD = `\n${ABOUT_US_HEADING} (`
const block = (p: string) => {
  const at = p.indexOf(HEAD)
  return at < 0 ? '' : p.slice(at + 1, p.indexOf('\n\n', at + 1))
}

describe('what the agent knows about us', () => {
  it(`answers the ${QUESTIONS.length} questions a shop asks from one block, with the prices of the price list`, () => {
    const b = block(renderSystemPrompt(skill, ctx({ facts: { source: 'google_maps' } })))
    expect(b).not.toBe('')
    for (const [q, needs] of QUESTIONS) for (const n of needs) expect(b, q).toContain(n)
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(25)
  })

  it('says India’s prices unless it is given those of the person’s country', () => {
    const items: PricedItem[] = ['showcase_site', 'showcase_multilingual', 'showcase_redesign', 'showcase_picture']
    expect(items.map(id => spokenPrice(id))).toEqual(['₹200', '₹99', '₹199', '₹20'])
    expect(spokenPrice('showcase_site', null)).toBe('₹200')
    expect(spokenPrice('showcase_redesign', { showcase_site: '$3', showcase_multilingual: '$2', showcase_redesign: '$2.50', showcase_picture: '$0.25' })).toBe('$2.50')
  })

  it('never asks for a site language, and names the custom design and its price only once it is on sale', () => {
    const off = block(renderSystemPrompt(skill, ctx()))
    expect(off).toContain('nobody is asked which language it should be')
    expect(off).not.toContain('custom design')
    expect(off).not.toContain(rupees(SHOWCASE_REDESIGN_PRICE_INR))
    vi.stubEnv('SHOWCASE_CUSTOM_DESIGN', 'on')
    try {
      const on = block(renderSystemPrompt(skill, ctx()))
      expect(on).toContain(`as a custom design, once ${rupees(SHOWCASE_REDESIGN_PRICE_INR)}, from their dashboard, and that their wish is noted. Never offer it yourself.`)
    } finally {
      vi.unstubAllEnvs()
    }
    const prompt = renderSystemPrompt(skill, ctx({ previewStarted: true, previewSent: true, consentWhatsApp: true }))
    expect(prompt).not.toMatch(/whether English is fine|which language they would like/)
  })

  it('keeps answers short and goes back to the call; a question about us never ends it', () => {
    const b = aboutUsBlock({ source: null, has: ALL_TOOLS })
    expect(b.split('\n')[0]).toContain('in one or two short sentences, then go back to where you were')
    expect(b).toContain('a question about us is never a reason to end')
    expect(b).toContain('Where your steps above leave prices to our team, so do you.')
  })

  it('says where the number came from by the run’s source, else the contact’s, and no more than it knows', () => {
    expect(numberFrom('google_places')).toBe(numberFrom('google_maps'))
    expect(numberFrom(' JustDial ')).toContain('Justdial')
    expect(numberFrom('open_map')).toContain('OpenStreetMap')
    expect(numberFrom('referral')).toContain('suggested them to us')
    for (const s of ['walk_in', 'other', 'upload', 'workflow', '', null, undefined]) expect(numberFrom(s)).toContain('you do not know more')
    expect(block(renderSystemPrompt(skill, ctx({ source: 'google_places' })))).toContain('Google Maps')
    expect(block(renderSystemPrompt(skill, ctx({ source: 'google_places', facts: { source: 'referral' } })))).toContain('suggested them to us')
  })

  it('names a tool only when the agent has it: no askTeam on WhatsApp', () => {
    const wa = block(renderSystemPrompt(skill, ctx({ channel: 'whatsapp' })))
    expect(wa).not.toBe('')
    expect(wa).not.toContain('askTeam')
    expect(wa).toContain('Its price: our team tells them.')
    expect(wa).toContain('call optOut')
    expect(aboutUsBlock({ source: null, has: new Set() })).not.toMatch(/askTeam|optOut|handOff/)
  })

  it('is in every lead prompt, voice, WhatsApp and follow-up, and in no shop’s or owner’s prompt', () => {
    for (const channel of ['voice', 'whatsapp', 'follow_up'] as const) expect(renderSystemPrompt(skill, ctx({ channel })), channel).toContain(HEAD)
    expect(renderSystemPrompt(skill, ctx({ audience: 'shopper' }))).not.toContain(HEAD)
    expect(renderSystemPrompt(skill, ctx({ audience: 'owner' }))).not.toContain(HEAD)
  })

  it('adds the step’s own lines after the facts, a line each', () => {
    const b = block(renderSystemPrompt(skill, ctx({ aboutUs: 'We are based in Madurai.\n\n- Our office is open on Sundays too ' })))
    expect(b).toContain('From our team:\n- We are based in Madurai.\n- Our office is open on Sundays too')
    expect(block(renderSystemPrompt(skill, ctx({ aboutUs: '  ' })))).not.toContain('From our team')
  })

  it('shows in the AI Agent step, with room for the team’s own lines', () => {
    const fields = nodeSpec('ai_agent')!.fields
    const notice = fields.find(f => f.key === 'aboutUsNotice')!
    expect(notice.kind).toBe('notice')
    expect(notice.label).toBe('What the agent knows about us')
    expect(notice.help).toBe(aboutUsNotice())
    expect(notice.help).toContain(`${rupees(SHOWCASE_PRICE_INR)} a month`)
    expect(fields.find(f => f.key === 'aboutUs')!.kind).toBe('textarea')
  })
})
