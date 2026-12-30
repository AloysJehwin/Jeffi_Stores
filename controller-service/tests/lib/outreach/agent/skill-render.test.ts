import { describe, it, expect, vi } from 'vitest'

vi.mock('@controller/lib/outreach/agent/catalog', async () => await import('./skill-fake-catalog'))

import { BUILTIN_SKILLS, DEFAULT_SKILL_SLUG } from '@controller/lib/outreach/agent/skill/builtin'
import { parseSkill } from '@controller/lib/outreach/agent/skill/parse'
import { PLACEHOLDERS, agoWords, personaNameFor, renderSystemPrompt, skillLanguage } from '@controller/lib/outreach/agent/skill/render'
import type { RenderContext } from '@controller/lib/outreach/agent/types'
import { LANGUAGE_NAMES, LINES, PERSONA_NAMES, SCRIPT_VERSION, SPOKEN, type KnownBrief } from '@controller/lib/outreach/prompt'
import { LANGUAGES } from '@controller/lib/outreach/types'
import { legacySystemPrompt } from './legacy-prompt'
import { callSlots } from '@controller/lib/outreach/agent/slots'

const parse = (slug: string) => parseSkill(BUILTIN_SKILLS.find(b => b.slug === slug)!.content, { builtin: true }).skill!
const DEFAULT = parse(DEFAULT_SKILL_SLUG)

const NOW = new Date('2026-11-25T06:00:00Z')
const KNOWN: KnownBrief = { whatTheyDo: 'Sweets and snacks', audience: 'Families nearby', highlights: ['Fresh ghee', 'Gift boxes'], hours: '9am to 9pm', address: 'Main Road', style: 'Warm and festive', contact: { phone: '9876543210', email: 'shop@example.com' } }
const STATES = [
  { name: 'no consent', consentWhatsApp: false, previewStarted: false, published: false, known: {} as KnownBrief },
  { name: 'consent and preview started', consentWhatsApp: true, previewStarted: true, published: false, known: {} as KnownBrief },
  { name: 'published with a known brief', consentWhatsApp: true, previewStarted: true, published: true, known: KNOWN },
]
const WHO = [
  { owner: null, category: null, city: null },
  { owner: 'Ravi', category: 'Sweet shop', city: 'Madurai' },
]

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

describe('the default skill renders today\'s voice prompt byte for byte', () => {
  for (const language of ['en', 'hi', 'ta'] as const) {
    for (const continuing of [false, true]) {
      for (const st of STATES) {
        for (const who of WHO) {
          it(`${language}, continuing ${continuing}, ${st.name}, ${who.owner ? 'full lead' : 'bare lead'}`, () => {
            const personaName = PERSONA_NAMES[language]
            const shared = { language, personaName, business: 'Ravi Stores', continuing, consentWhatsApp: st.consentWhatsApp, previewStarted: st.previewStarted, published: st.published, known: st.known, now: NOW, ...who }
            const expected = legacySystemPrompt(shared)
            const actual = renderSystemPrompt(DEFAULT, ctx({ ...shared, status: st.published ? 'published' : 'interested' }))
            expect(actual).toBe(expected)
          })
        }
      }
    }
  }

  it('covers every language too', () => {
    for (const language of Object.keys(PERSONA_NAMES) as (keyof typeof PERSONA_NAMES)[]) {
      const shared = { language, personaName: PERSONA_NAMES[language], business: 'B', owner: null, category: null, city: null, now: NOW, continuing: false, consentWhatsApp: false, previewStarted: false, published: false, known: {} }
      expect(renderSystemPrompt(DEFAULT, ctx(shared)), language).toBe(legacySystemPrompt(shared))
    }
  })
})

describe('voice rendering', () => {
  const raw = (extra: string, voice = 'Hi {{persona}} at {{business}}.') => `---\nname: x\n${extra}\n---\nShared line.\n\n## Voice\n${voice}`

  it('the language block lists only the skill\'s languages, and offers switchLanguage only when allowed', () => {
    const allowed = parseSkill(raw('languages: [en, hi, ta]\ntools:\n  voice: [switchLanguage, markOutcome]')).skill!
    const p = renderSystemPrompt(allowed, ctx())
    expect(p).toContain('you support (Hindi (hi), Tamil (ta)), call switchLanguage')
    expect(p).not.toContain('Telugu')
    const denied = parseSkill(raw('languages: [en, hi]\ntools:\n  voice: [markOutcome]')).skill!
    const q = renderSystemPrompt(denied, ctx())
    expect(q).toContain('If the person prefers another language, say you can only continue in English and offer a call back.')
    expect(q).not.toContain('call switchLanguage')
    const single = parseSkill(raw('languages: [en]\ntools:\n  voice: [switchLanguage]')).skill!
    expect(renderSystemPrompt(single, ctx())).toContain('offer a call back')
  })

  it('the skill text is the preamble plus the Voice section, with placeholders filled and unknown ones left', () => {
    const s = parseSkill(raw('tone: warm and plain', 'Hi {{persona}} at {{business}} ({{owner}}, {{city}}, {{category}}, {{language}}). {{mystery}} {{ trial_days }} {{ai_answer}}')).skill!
    const p = renderSystemPrompt(s, ctx())
    expect(p).toContain('Shared line.\n\nHi Priya at Ravi Stores (Ravi, Madurai, Sweet shop, English). {{mystery}} 7 I\'m an AI, from Jeffi Stores.')
    expect(p).toContain('Tone: warm and plain.')
    expect(p).toContain('Script version: ' + SCRIPT_VERSION + '.')
  })

  it('always carries the persona rule, whatever the skill says', () => {
    const p = renderSystemPrompt(parseSkill(raw('')).skill!, ctx({ language: 'hi', personaName: 'Asha' }))
    expect(p).toContain('Do not volunteer that you are an AI')
    expect(p).toContain(LINES.hi.aiAnswer)
    expect(p).toContain('Never claim to be human')
    expect(p).toContain('You use a human name, Asha')
  })
})

describe('the rules every call gets, whatever its skill says', () => {
  const skill = (tools: string, voice = 'Say hello.') => parseSkill(`---\nname: x\ntools:\n  voice: [${tools}]\n---\n## Voice\n${voice}`).skill!
  // An uploaded copy from before askTeam: its own text still hands prices over.
  const OLD = skill('addDetails, markOutcome', 'Collect the hours, the address and the contact number. Asked about prices: handOff.')

  it('everyday speech in every Indian language: English words in English letters, an example in the mix', () => {
    for (const language of LANGUAGES) {
      const p = renderSystemPrompt(OLD, ctx({ language }))
      if (language === 'en') {
        expect(p).not.toContain('bookish')
        expect(p).not.toContain("a tool's fields")
        continue
      }
      const { english } = LANGUAGE_NAMES[language]
      expect(p, language).toContain(`Never formal, bookish or pure ${english}`)
      expect(p, language).toContain('Good morning, Thank you, Sorry')
      expect(p, language).toContain('Write every English word in English letters')
      expect(p, language).toContain("Fill in a tool's fields in English, with names and places in English letters, whatever they spoke, a change they ask for too")
      for (const s of SPOKEN[language]!.say) expect(p, language).toContain(`"${s}"`)
      expect(SPOKEN[language]!.say.join(' '), language).toMatch(/[A-Za-z]{4}/)
    }
  })

  it('a question it cannot answer goes to the team and never ends the call, ahead of the skill text', () => {
    const p = renderSystemPrompt(OLD, ctx())
    expect(p).toContain('ON THE PHONE (hard rules; they win over anything the steps below say)')
    expect(p).toContain('Call askTeam with their question and their own words, say our team will get back to them on that, and carry on')
    expect(p).toContain('Never say you will ask our team without calling askTeam in that same reply')
    expect(p).toContain('End the call only when they want to stop or everything is done.')
    expect(p.indexOf('Call askTeam')).toBeLessThan(p.indexOf('Asked about prices: handOff.'))
  })

  it('is a chat, not a form: no saving out loud, tools behind the talk, nothing of what fails on our side', () => {
    const p = renderSystemPrompt(OLD, ctx())
    expect(p).toContain('This is a chat between two people, not a form being filled in.')
    expect(p).toContain('Never say that you are noting, saving, adding, checking or updating something')
    expect(p).toContain('Say your line first and call the tool in the same reply')
    expect(p).toContain('never say it is done: say in a few words that our team will take care of it')
  })

  it('names the tools that say goodbye themselves, only those the call has', () => {
    expect(renderSystemPrompt(OLD, ctx())).toContain('- markOutcome, handOff, optOut say goodbye and hang up by themselves')
    const wf = renderSystemPrompt(OLD, ctx({ tools: ['addDetails', 'setOutcome', 'endCall'] }))
    expect(wf).toContain('- setOutcome, handOff, optOut say goodbye and hang up by themselves')
    expect(wf).toContain('endCall says nothing, so say your goodbye first.')
  })

  it('says which tools of the steps a workflow call lacks', () => {
    const s = skill('addDetails, scheduleCallback, markOutcome', 'Busy: scheduleCallback. Not interested: markOutcome(not_interested).')
    const p = renderSystemPrompt(s, ctx({ tools: ['addDetails', 'setOutcome'] }))
    expect(p).toContain('Some steps below name tools this call does not have (scheduleCallback, markOutcome)')
    expect(p).toContain('and end the call with setOutcome')
    expect(renderSystemPrompt(s, ctx({ tools: ['addDetails', 'scheduleCallback', 'markOutcome'] }))).not.toContain('does not have')
    expect(renderSystemPrompt(s, ctx())).not.toContain('does not have')
  })

  it('a yes to WhatsApp goes with the send, and an agent that sends nothing records it itself', () => {
    const s = skill('recordConsent, startPreview')
    const withSend = 'call the send tool with whatsapp_consent true and their words as consent_quote; that records the consent.'
    expect(renderSystemPrompt(s, ctx())).toContain(`${withSend} Use recordConsent only for a no.`)
    // The first of two short calls: it asks, and the workflow sends the link after it.
    const asks = renderSystemPrompt(s, ctx({ tools: ['recordConsent', 'setOutcome'] }))
    expect(asks).toContain('call recordConsent with whatsapp true and their words as the quote. On a no, call it with whatsapp false.')
    expect(asks).not.toContain('only for a no')
    expect(asks).not.toContain('whatsapp_consent')
    // A send step of a workflow counts under any name.
    const own = renderSystemPrompt(s, ctx({ tools: ['send_menu'], consentTools: ['send_menu'] }))
    expect(own).toContain(withSend)
    expect(own).not.toContain('only for a no')
    expect(renderSystemPrompt(s, ctx({ tools: ['setOutcome'] }))).not.toContain('When they agree to get something on WhatsApp')
  })
})

describe('who called whom, and a business we have no name for', () => {
  const s = parseSkill('---\nname: x\ntools:\n  voice: [addDetails]\n---\n## Voice\nHelp {{owner}} of {{business}}.').skill!

  it('a call they made to us is never told as an outbound one', () => {
    const p = renderSystemPrompt(s, ctx({ called: true, missing: ['contact'] }))
    expect(p).toContain('You are Priya, answering the phone for Jeffi Stores')
    expect(p).toContain('They called us; as far as we know this is Ravi Stores (owner: Ravi), Sweet shop, Madurai')
    expect(p).toContain('the number they are calling from')
    for (const wrong of ['outbound call', 'you are the caller', 'the number you called. Never ask']) expect(p, wrong).not.toContain(wrong)
    const shop = renderSystemPrompt(s, ctx({ called: true, audience: 'shopper' }))
    expect(shop).toContain('answering the phone for Jeffi Stores, an online store')
    expect(shop).not.toContain('outbound call')
    expect(renderSystemPrompt(s, ctx({ called: true, audience: 'owner' }))).toContain('answering a call from the owner of "Ravi Stores"')
  })

  it('says that the name is not known, instead of leaving a gap', () => {
    const none = { business: '', owner: null, category: null, city: null }
    expect(renderSystemPrompt(s, ctx(none))).toContain('This is an outbound call to a business whose name we do not know yet.')
    expect(renderSystemPrompt(s, ctx({ ...none, called: true }))).toContain('They called us, from a business whose name we do not know yet.')
    expect(renderSystemPrompt(s, ctx(none))).toContain('Help the owner of their business.')
    const nameless = renderSystemPrompt(s, ctx({ ...none, missing: ['hours'] }))
    expect(nameless).toContain('- Not known yet and needed for the website: the name of their business. Ask for it, as someone curious about their business, and nothing else.')
    expect(nameless).toContain('- Asked on WhatsApp after the call, never on it: opening hours.')
    expect(renderSystemPrompt(s, ctx({ ...none, channel: 'whatsapp' }))).toContain('chatting with the owner of a business whose name we do not know yet.')
  })
})

describe('what is already on file', () => {
  const s = parseSkill('---\nname: x\ntools:\n  voice: [addDetails, requestChange]\n  whatsapp: [addDetails]\n---\n## Voice\nCollect the address.\n## WhatsApp\nAsk.').skill!
  const onFile = { whatTheyDo: 'Sweet shop', city: 'Madurai', address: '12 Main Road', hours: '9am to 9pm' }

  it('gives the lead list facts as known, and asks only for what is missing', () => {
    const p = renderSystemPrompt(s, ctx({ onFile, missing: ['audience', 'highlights', 'contact', 'style'] }))
    expect(p).toContain('treat these as known: they go on the website as they are, so never ask for any of them and never read them back to confirm')
    for (const line of ['- What they do: Sweet shop', '- City: Madurai', '- Address: 12 Main Road', '- Hours: 9am to 9pm']) expect(p).toContain(line)
    // Nothing the site can be made without is missing: the call asks nothing, WhatsApp asks the rest afterwards.
    expect(p).toContain('- Everything the website needs is known: ask for nothing on this call.')
    expect(p).toContain('- Asked on WhatsApp after the call, never on it: who their customers are; two or three highlights (products or services); a look or style they like.')
    expect(p).toContain('never ask who their customers are, which style they like, for an email or a number')
    const wa = renderSystemPrompt(s, ctx({ channel: 'whatsapp', missing: ['audience', 'style'] }))
    expect(wa).toContain('- Not known yet: who their customers are; a look or style they like. Ask only for these')
    expect(wa).not.toContain('Website language')
    expect(p).toContain('the number you called. Never ask for a number; ask once whether to show this one')
    expect(p).toContain('Never ask for anything listed below as collected or on file, even where a step says to collect it')
  })

  it('makes every website in English and never asks for its language, whatever the call speaks', () => {
    for (const language of ['en', 'ta'] as const) {
      const p = renderSystemPrompt(s, ctx({ language, missing: ['hours'] }))
      expect(p).toContain('- Website language: English, always. Never ask about it.')
      expect(p).not.toMatch(/whether English is fine|call addDetails with language/)
    }
    // A language kept from before is no site language any more.
    expect(renderSystemPrompt(s, ctx({ known: { language: 'Tamil' } }))).not.toContain('- Website language: Tamil')
    expect(renderSystemPrompt(s, ctx({ published: true }))).not.toContain('Website language')
  })

  it('says so when nothing is missing, and stays quiet once the site is live or the agent cannot save details', () => {
    expect(renderSystemPrompt(s, ctx({ onFile, missing: [] }))).toContain('- Everything the website needs is known: ask for nothing on this call.')
    expect(renderSystemPrompt(s, ctx({ channel: 'whatsapp', onFile, missing: [] }))).toContain('- Nothing else is missing for the website; ask for nothing more.')
    expect(renderSystemPrompt(s, ctx({ onFile, missing: ['hours'], published: true }))).not.toContain('Not known yet')
    const plain = parseSkill('---\nname: x\ntools:\n  voice: [markOutcome]\n---\n## Voice\nHi').skill!
    const q = renderSystemPrompt(plain, ctx({ onFile, missing: ['hours'] }))
    expect(q).toContain('- Address: 12 Main Road')
    // An agent that builds no website promises none.
    expect(q).toContain('treat these as known, so never ask for any of them')
    expect(q).not.toContain('Not known yet')
    expect(q).not.toContain('When they correct one, call addDetails')
  })

  it('tells a WhatsApp chat the same, with its own number', () => {
    const p = renderSystemPrompt(s, ctx({ channel: 'whatsapp', onFile: { address: '12 Main Road' }, missing: ['contact'] }))
    expect(p).toContain('- Address: 12 Main Road')
    expect(p).toContain('the number of this chat')
  })

  it('starts a call from what already happened: when the link went, their yes to going live, the design, the live link', () => {
    const site = { previewStarted: true, previewSent: true, tools: ['startPreview', 'sendLink'] }
    const p = renderSystemPrompt(s, ctx({ ...site, linkSentAt: new Date(NOW.getTime() - 5 * 60_000).toISOString(), liveAsked: true, design: 'designing' }))
    expect(p).toContain('its link went to their WhatsApp 5 minutes ago. Never ask whether you may send it.')
    expect(p).toContain('- Going live: they already said yes. It goes live by itself as soon as its texts and pictures are filled in')
    expect(p).toContain('Never ask again whether it should go live')
    // The design they see stays: only its texts and pictures are still coming, and no other design is promised.
    expect(p).toContain('- Design: the one on their link; only its texts and pictures are still being filled in, and they show there when done. Never say they are ready, and never promise that a different or better design is coming.')
    expect(p).not.toMatch(/still being made|design is done/)
    expect(renderSystemPrompt(s, ctx({ ...site, design: 'ready' }))).toContain('- Design: ready, on their link.')
    const live = renderSystemPrompt(s, ctx({ ...site, published: true, liveAsked: true, design: 'ready' }))
    expect(live).toContain('- Preview site: already live. Asked for the live link, call sendLink with kind live')
    expect(live).not.toContain('- Going live:')
    expect(live).not.toContain('- Design:')
    expect(renderSystemPrompt(s, ctx({ previewStarted: false, previewSent: false, design: 'sketch' }))).not.toContain('- Design:')
  })

  it('says when the link went the way a person remembers it', () => {
    const at = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString()
    expect([0, 1, 5, 59, 70, 180, 30 * 60, 3 * 24 * 60].map(m => agoWords(at(m), NOW))).toEqual(['a minute ago', 'a minute ago', '5 minutes ago', '59 minutes ago', 'about an hour ago', '3 hours ago', 'yesterday', '3 days ago'])
    expect(agoWords(at(-10), NOW)).toBe('earlier')
    expect(agoWords('not a date', NOW)).toBe('earlier')
  })

  it('takes a name that sounds like ours as ours, and never asks them to open WhatsApp again once they cannot look', () => {
    const p = renderSystemPrompt(DEFAULT, ctx())
    expect(p).toContain('- A name that sounds like the one you are calling from, even half heard, means us: never ask who that is.')
    expect(p).toContain("- They can't look at it now (busy, driving, no phone at hand): never ask them to open WhatsApp again on this call")
  })

  it('a link that went earlier may be sent again on a call, and one that never went must be', () => {
    const site = { previewStarted: true, tools: ['startPreview', 'sendLink'] }
    expect(renderSystemPrompt(s, ctx({ ...site, previewSent: true }))).toContain('its link went to their WhatsApp earlier. Never ask whether you may send it. Call startPreview again only if they did not get it')
    expect(renderSystemPrompt(s, ctx({ ...site, previewSent: false }))).toContain('its link has not reached them yet: call startPreview to send it')
    expect(renderSystemPrompt(s, ctx({ ...site, channel: 'whatsapp', previewSent: true }))).toContain('already started; do not call startPreview again')
  })

  it('names the tool the agent has for the link, and none when it has none', () => {
    const second = { previewStarted: true, tools: ['sendLink', 'publishSite'] }
    expect(renderSystemPrompt(s, ctx({ ...second, previewSent: true }))).toContain('call sendLink with kind preview and resend true')
    expect(renderSystemPrompt(s, ctx({ ...second, previewSent: false }))).toContain('its link has not reached them yet: call sendLink with kind preview to send it')
    for (const previewSent of [true, false]) {
      expect(renderSystemPrompt(s, ctx({ ...second, previewSent }))).not.toContain('startPreview')
      expect(renderSystemPrompt(s, ctx({ previewStarted: true, previewSent, tools: ['setOutcome'] }))).not.toMatch(/startPreview|sendLink/)
    }
    // The default agent's chat after the call has neither.
    expect(renderSystemPrompt(DEFAULT, ctx({ channel: 'whatsapp', previewStarted: true, previewSent: false }))).toMatch(/its link has not reached them yet(\n|$)/)
  })
})

describe('whatsapp and follow-up rendering', () => {
  const skill = parseSkill('---\nname: x\n---\nShared.\n\n## WhatsApp\nWA text for {{business}}.\n\n## Follow-up\nFU text, {{now_ist}}.').skill!

  it('whatsapp: identity, stage, language, safety, skill text, state', () => {
    const p = renderSystemPrompt(skill, ctx({ channel: 'whatsapp', language: 'hi', windowOpen: true, consentWhatsApp: true, previewStarted: true, known: { whatTheyDo: 'Sweets' } }))
    expect(p.startsWith('You are the WhatsApp assistant of Jeffi Stores, chatting with Ravi of "Ravi Stores" in Madurai.\nThe site is a draft preview the owner is helping us fill in.\nReply in Hindi.')).toBe(true)
    expect(p).toContain(LINES.hi.aiAnswer)
    expect(p).toContain('Never claim to be human')
    expect(p).toContain('unless the tool you called returned ok')
    expect(p).toContain('call optOut at once')
    expect(p).toContain('Shared.\n\nWA text for Ravi Stores.')
    expect(p).not.toContain('FU text')
    expect(p).toContain('WHERE THINGS STAND\n- Status: interested\n- WhatsApp consent: already given; do not ask again\n- WhatsApp window: open (free text allowed)\n- Preview site: already started; do not call startPreview again')
    expect(p).toContain('- What they do: Sweets')
  })

  it('whatsapp stage lines and the missing-owner wording', () => {
    expect(renderSystemPrompt(skill, ctx({ channel: 'whatsapp', status: 'published', published: true, owner: null, city: null, windowOpen: false }))).toContain('chatting with the owner of "Ravi Stores".\nThe site is live; the owner has not claimed it yet.')
    expect(renderSystemPrompt(skill, ctx({ channel: 'whatsapp', status: 'new', published: true }))).toContain('The site is live; the owner has not claimed it yet.')
    // A test number an earlier test published: this run starts from the draft.
    expect(renderSystemPrompt(skill, ctx({ channel: 'whatsapp', status: 'published', published: false }))).toContain('The site is a draft preview')
    expect(renderSystemPrompt(skill, ctx({ channel: 'whatsapp', status: 'claimed' }))).toContain('The owner has claimed the site.')
    expect(renderSystemPrompt(skill, ctx({ channel: 'whatsapp', windowOpen: false }))).toContain('closed (approved templates only)')
  })

  it('follow-up: not a conversation, the trigger, the skill text', () => {
    const base = ctx({ channel: 'follow_up' })
    const p = renderSystemPrompt(skill, { ...base, trigger: { kind: 'follow_up', taskId: 't1', reason: 'details missing', instruction: 'send the template' } })
    expect(p).toContain('You are the outreach assistant of Jeffi Stores, deciding the next step for Ravi of "Ravi Stores" in Madurai.')
    expect(p).toContain('You are not in a conversation: act only through tools; nothing you write is sent.')
    expect(p).toContain('A follow-up you scheduled is due (details missing). Your note to yourself: send the template')
    expect(p).toContain('Shared.\n\nFU text, ')
    expect(p).not.toContain('WA text')
    const triggers = [
      [{ kind: 'inbound', messageId: 'm' }, 'They just sent a WhatsApp message.'],
      [{ kind: 'call_ended', callId: 'c', outcome: 'callback', summary: 'wants tomorrow' }, 'A call with them just ended (outcome: callback). Summary: wants tomorrow'],
      [{ kind: 'call_unanswered', callId: 'c', status: 'no_answer' }, 'Your call to them was not answered (no_answer).'],
    ] as const
    for (const [trigger, line] of triggers) expect(renderSystemPrompt(skill, { ...base, trigger: trigger as any })).toContain(line)
  })
})

describe('a site with no logo', () => {
  const LOGO = '- Logo: their site has none yet.'
  const chat = (tools: string) => parseSkill(`---\nname: x\ntools:\n  whatsapp: [${tools}]\n---\n## WhatsApp\nChat.`).skill!
  const PICTURES = chat('addDetails, usePicture')
  const wa = (over: Partial<RenderContext> = {}) => ctx({ channel: 'whatsapp', previewStarted: true, ...over })

  it('a chat agent that can place a picture may ask once for their logo', () => {
    expect(renderSystemPrompt(PICTURES, wa({ noLogo: true }))).toContain(
      `WHERE THINGS STAND\n- Status: interested\n- WhatsApp consent: not given yet\n- Preview site: already started; do not call startPreview again\n${LOGO} If they have one, you may ask once for a photo of it here; when it comes, call usePicture with as logo.`
    )
    // The default skill's chat lists usePicture.
    expect(renderSystemPrompt(DEFAULT, wa({ noLogo: true }))).toContain(LOGO)
  })

  it('says nothing when the site has a logo, the agent cannot place a picture, or the site is theirs', () => {
    expect(renderSystemPrompt(PICTURES, wa())).not.toContain(LOGO)
    expect(renderSystemPrompt(PICTURES, wa({ noLogo: false }))).not.toContain(LOGO)
    expect(renderSystemPrompt(chat('addDetails'), wa({ noLogo: true }))).not.toContain(LOGO)
    expect(renderSystemPrompt(PICTURES, wa({ noLogo: true, tools: ['addDetails'] }))).not.toContain(LOGO)
    expect(renderSystemPrompt(PICTURES, wa({ noLogo: true, status: 'claimed' }))).not.toContain(LOGO)
  })
})

describe('helpers', () => {
  it('personaNameFor uses the skill name, else the code default', () => {
    const s = parseSkill('---\nname: x\npersona:\n  en: Asha\n---\n## Voice\nv').skill!
    expect(personaNameFor(s, 'en')).toBe('Asha')
    expect(personaNameFor(s, 'ta')).toBe(PERSONA_NAMES.ta)
  })

  it('skillLanguage keeps an allowed preference and falls back to the default', () => {
    const s = parseSkill('---\nname: x\nlanguages: [hi, en]\ndefault_language: hi\n---\n## Voice\nv').skill!
    expect(skillLanguage(s, 'en')).toBe('en')
    expect(skillLanguage(s, 'en-IN')).toBe('en')
    expect(skillLanguage(s, 'ta')).toBe('hi')
    expect(skillLanguage(s, null)).toBe('hi')
    expect(skillLanguage(s, 'zz')).toBe('hi')
  })

  it('lists the placeholders', () => {
    expect([...PLACEHOLDERS].sort()).toEqual(['ai_answer', 'business', 'category', 'city', 'consent_ask', 'language', 'now_ist', 'owner', 'persona', 'pitch', 'store', 'trial_days'])
    expect(LANGUAGE_NAMES.en.english).toBe('English')
  })
})

// Acceptance case from a test call of 27 Dec (made-up details): a Google place gave the name, owner, trade, town, address,
// rating and years, but no hours, pin or list of what they sell. That call asked for customers, highlights, hours, the
// address, the number and a style, one turn each (about 110 of its 197 seconds). The short call asks none of them.
describe('the call a Google place sets up', () => {
  const contact = { id: 'k1', phone: '+910000000000', business_name: 'Lakshmi Sweets', owner_name: 'Meena', category: 'Sweet shop', city: 'Coimbatore', address: '4 Temple Street, Coimbatore', source: 'workflow', extra: { facts: { address: '4 Temple Street, Coimbatore', rating: 4.5, reviewCount: 120, yearsRunning: 12 } } }
  const job = { id: 'j1', context: { facts: { source: 'google_maps', business_name: 'Lakshmi Sweets', address: '4 Temple Street, Coimbatore', google_rating: 4.5, review_count: 120 } } }
  const ASKED_THEN = ['who their customers are', 'two or three highlights', 'opening hours', 'address or area', 'a look or style they like']

  it('asks nothing it was given, takes the listing number as given, and leaves the rest for WhatsApp', () => {
    const slots = callSlots(job as any, contact as any)
    expect(slots.source).toBe('google_maps')
    expect(slots.facts).toHaveProperty('source', 'google_maps')
    const p = renderSystemPrompt(DEFAULT, ctx({ business: slots.business, owner: slots.owner, category: slots.category, city: slots.city, onFile: slots.onFile, missing: slots.missing, source: slots.source, tools: ['startPreview', 'addDetails', 'requestChange', 'publishSite'] }))
    expect(p).toContain('THE CALL (a short one')
    expect(p).toContain('- Address: 4 Temple Street, Coimbatore')
    expect(p).toContain('- Everything the website needs is known: ask for nothing on this call.')
    expect(p).not.toContain('Not known yet and needed for the website')
    expect(p).toContain('the number you called, from their public listing. It is given: never ask about it.')
    expect(p).not.toContain('ask once whether to show this one')
    const later = p.match(/- Asked on WhatsApp after the call, never on it: ([^\n]*)/)![1]
    // Of the six things that call asked, the address and the number are given; the other four wait for WhatsApp.
    expect(ASKED_THEN.filter(q => later.includes(q))).toEqual(['who their customers are', 'two or three highlights', 'opening hours', 'a look or style they like'])
    expect(p).not.toMatch(/at most confirm|check the address once/)
  })

  it('a lead the workflow did not mark as a listing still gets one yes-or-no about its number', () => {
    const slots = callSlots({ id: 'j1', context: { facts: {} } } as any, contact as any)
    expect(slots.source).toBe('workflow')
    const p = renderSystemPrompt(DEFAULT, ctx({ onFile: slots.onFile, missing: slots.missing, source: slots.source, tools: ['startPreview', 'addDetails'] }))
    expect(p).toContain('ask once whether to show this one')
  })
})

