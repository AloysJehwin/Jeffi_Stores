import { describe, it, expect, vi, beforeEach } from 'vitest'

// The Showcase step as an agent's tool on a live call: the link goes first and nothing behind it holds it up, and the
// model is told the line a tool has for the caller. Then the same step in a workflow.
const h = vi.hoisted(() => ({
  order: [] as string[],
  invokeTool: vi.fn(),
  facts: vi.fn(),
  copy: vi.fn(),
  pictures: vi.fn(),
  compose: vi.fn(),
  qa: vi.fn(),
  preview: vi.fn(),
  change: vi.fn(),
  aiChat: vi.fn(),
}))
vi.mock('@/lib/shared/ai-client', () => ({ aiChat: (...a: unknown[]) => h.aiChat(...a) }))
vi.mock('@controller/lib/outreach/agent/invoke', () => ({ invokeTool: (...a: unknown[]) => h.invokeTool(...a) }))
vi.mock('@controller/lib/outreach/agent/catalog', () => ({ MANDATORY_TOOLS: ['optOut'], getTool: (name: string) => ({ channels: name === 'sendSms' ? ['follow_up'] : ['voice', 'follow_up'] }) }))
vi.mock('@controller/lib/outreach/agent/limits', () => ({ effectiveLimits: () => ({}), UNLIMITED_LIMITS: {} }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ settingsProgram: () => 'showcase' }))
vi.mock('@controller/lib/outreach/agent/store/refs', () => ({ resolveRefs: async () => ({ refs: {}, errors: [] }) }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: async () => ({ rows: [] }) }) }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: async () => ({ enabled: true, test_numbers: [] }) }))
vi.mock('@controller/lib/team-whatsapp/timeline', () => ({ takenOver: async () => false }))
vi.mock('@controller/lib/outreach/workflows/recipient', () => ({ recipientRefusal: async () => null }))
vi.mock('@controller/lib/outreach/workflows/nodes/showcase', () => ({
  showcaseFacts: { execute: h.facts },
  showcaseCopy: { execute: h.copy },
  showcasePictures: { execute: h.pictures },
  showcaseCompose: { execute: h.compose },
  showcaseQa: { execute: h.qa },
  showcasePreview: { execute: h.preview },
  showcaseChange: { execute: h.change },
  showcasePublish: { execute: vi.fn() },
}))

import { TOOL_ARGS_KEY } from '@controller/lib/outreach/workflows/expr'
import { callTool } from '@controller/lib/outreach/workflows/nodes/shared'
import { showcase } from '@controller/lib/outreach/workflows/nodes/showcase-app'

const CALL = { id: 'call-1', started_at: '2026-12-24T06:00:00.000Z', ended_at: null }
const ctx = (options: Record<string, unknown> = {}, over: Record<string, unknown> = {}) =>
  ({
    config: { resource: 'site', operation: 'create', businessName: 'Sri Ganesh Sweets', whatTheyDo: 'Sweet shop', options },
    now: new Date('2026-12-24T06:02:00.000Z'),
    contact: { id: 'c1', phone: '+919876543210', business_name: 'Sri Ganesh Sweets', language: 'ta' },
    workflow: { id: 'w1', slug: 'showcase-call' },
    run: { id: 'r1', steps: 3, started_at: '2026-12-24T06:00:00.000Z', source_ref: null, context: { trigger: { data: {} }, vars: {}, nodes: {} } },
    node: { id: 'preview_tool' },
    scope: { [TOOL_ARGS_KEY]: {} },
    allowedTools: [],
    liveCall: CALL,
    ...over,
  }) as any

const ok = (step: string, output: Record<string, unknown> = {}) => async () => {
  h.order.push(step)
  return { kind: 'next', port: 'ok', output }
}

beforeEach(() => {
  vi.clearAllMocks()
  h.order.length = 0
  h.invokeTool.mockImplementation(async (i: { name: string }) => {
    h.order.push(i.name)
    return { status: 200, ok: true, say: 'I have just sent it.', data: { sent: true } }
  })
  h.facts.mockImplementation(ok('facts', { siteId: 's1', missing: ['hours'] }))
  h.copy.mockImplementation(ok('copy'))
  h.pictures.mockImplementation(ok('pictures', { pictures: 0 }))
  h.compose.mockImplementation(async () => {
    h.order.push('design')
    return { kind: 'wait', wait: { event: 'site.ready', match: {}, timeoutAt: '2026-12-24T06:32:00.000Z' }, output: { siteId: 's1' } }
  })
  h.preview.mockImplementation(ok('preview', { previewUrl: 'https://preview.test/s1' }))
})

describe('creating the site on a call', () => {
  it('sends the link before anything else, and waits for no picture and no design', async () => {
    h.pictures.mockImplementation(() => {
      h.order.push('pictures')
      return new Promise(() => {})
    })
    const r = await showcase.execute(ctx({ sendPreviewLink: true }))
    expect(h.order).toEqual(['startPreview', 'facts', 'copy', 'pictures', 'design'])
    expect(h.invokeTool.mock.calls[0][0]).toMatchObject({ name: 'startPreview', args: { business_name: 'Sri Ganesh Sweets' }, channel: 'voice', call: CALL })
    expect(r).toEqual({ kind: 'next', port: 'out', output: { ok: true, linkSent: true, sent: true, note: 'I have just sent it.', missing: ['hours'], design: 'designing' } })
  })

  it('a step that fails after the link went does not turn it into a failed tool', async () => {
    h.facts.mockResolvedValue({ kind: 'next', port: 'failed', output: { error: 'db down' } })
    h.copy.mockResolvedValue({ kind: 'next', port: 'failed', output: { error: 'no_site' } })
    expect(await showcase.execute(ctx({ sendPreviewLink: true, startDesign: false }))).toMatchObject({ kind: 'next', output: { ok: true, linkSent: true } })
  })

  it('says what the design still needs when it cannot start yet: the agent asks for it', async () => {
    h.facts.mockResolvedValue({ kind: 'next', port: 'failed', output: { siteId: 's1', kind: '', missing: ['whatTheyDo', 'hours'], error: 'brief_incomplete' } })
    const r: any = await showcase.execute(ctx({ sendPreviewLink: true, startDesign: false }))
    expect(r.output).toEqual({ ok: true, linkSent: true, sent: true, note: 'I have just sent it.', missing: ['whatTheyDo', 'hours'] })
  })

  it('says a live site is live, not that a link went', async () => {
    h.invokeTool.mockResolvedValue({ status: 200, ok: true, data: { sent: false, linkSent: false, alreadyLive: true } })
    const r: any = await showcase.execute(ctx({ sendPreviewLink: true, startDesign: false }))
    expect(r.output).toEqual({ ok: true, sent: false, linkSent: false, alreadyLive: true, missing: ['hours'] })
  })

  it('a refused link stops there, with the reason', async () => {
    h.invokeTool.mockResolvedValue({ status: 200, ok: false, error: 'no_whatsapp_consent' })
    expect(await showcase.execute(ctx({ sendPreviewLink: true }))).toEqual({ kind: 'fail', error: 'no_whatsapp_consent' })
    expect(h.facts).not.toHaveBeenCalled()
  })

  it('never names the site after a phone number: a lead we have no name for is asked for one first', async () => {
    const config = { resource: 'site', operation: 'create', businessName: '', options: { sendPreviewLink: true } }
    const contact = { id: 'c1', phone: '+919876543210', business_name: '+919876543210', language: 'ta' }
    expect(await showcase.execute(ctx({}, { config, contact }))).toEqual({ kind: 'fail', error: 'no_business_name' })
    expect(h.invokeTool).not.toHaveBeenCalled()
  })

  it('without the link it hands the agent no address to read out; off a call it returns one', async () => {
    const live: any = await showcase.execute(ctx({ startDesign: false }))
    expect(live.output).toEqual({ ok: true, missing: ['hours'] })
    expect(h.preview).not.toHaveBeenCalled()
    const off: any = await showcase.execute(ctx({ startDesign: false }, { liveCall: undefined }))
    expect(off.output).toMatchObject({ ok: true, previewUrl: 'https://preview.test/s1' })
  })
})

describe('creating the site as a step of a workflow', () => {
  const step = (options: Record<string, unknown>, contact: Record<string, unknown> = {}) => {
    const c = ctx(options, { scope: {}, liveCall: undefined })
    return { ...c, contact: { ...c.contact, ...contact } }
  }

  beforeEach(() => {
    h.facts.mockImplementation(ok('facts', { siteId: 's1', kind: 'Sweet shop' }))
    h.invokeTool.mockImplementation(async (i: { name: string }) => {
      h.order.push(i.name)
      return { status: 200, ok: true, say: 'x', data: { sent: true, kind: 'preview' } }
    })
  })

  it('keeps the kind of business: the kind of link it sent does not become what the copy is written for', async () => {
    const r: any = await showcase.execute(step({ sendPreviewLink: true, startDesign: false }))
    expect(h.copy.mock.calls[0][0].config).toEqual({ whatTheyDo: 'Sweet shop' })
    expect(r).toMatchObject({ kind: 'next', port: 'out', output: { ok: true, sent: true, kind: 'Sweet shop' } })
  })

  it('makes the site of a lead a person of the team took on, and sends them nothing', async () => {
    const r = await showcase.execute(step({ sendPreviewLink: true }, { handoff_at: '2026-12-24T06:01:00.000Z' }))
    expect(h.order).toEqual(['facts', 'preview', 'copy', 'pictures', 'design'])
    expect(r).toMatchObject({ kind: 'next', port: 'out', output: { sent: false, reason: 'handed_off', design: 'designing' } })
  })

  it('makes nothing more for one who opted out', async () => {
    expect(await showcase.execute(step({ sendPreviewLink: true }, { opted_out_at: '2026-12-24T06:01:00.000Z' }))).toEqual({ kind: 'end', outcome: 'opted_out' })
    expect(h.order).toEqual(['facts', 'preview'])
  })

  it('ends the run for one who opted out while their site was made: no failed build for the team; an agent is told why', async () => {
    const refuse = (error: string) => ({ kind: 'next', port: 'failed', output: { error } })
    for (const error of ['opted_out', 'suppressed']) {
      h.facts.mockResolvedValue(refuse(error))
      expect(await showcase.execute(step({})), error).toEqual({ kind: 'end', outcome: 'opted_out' })
      expect(await showcase.execute(ctx({})), error).toEqual({ kind: 'fail', error })
    }
    h.copy.mockResolvedValue(refuse('opted_out'))
    expect(await showcase.execute({ ...step({}), config: { resource: 'advanced', operation: 'copy' } })).toEqual({ kind: 'end', outcome: 'opted_out' })
    h.change.mockResolvedValue(refuse('opted_out'))
    expect(await showcase.execute({ ...step({}), config: { resource: 'site', operation: 'update', instruction: 'Make it blue' } })).toEqual({ kind: 'end', outcome: 'opted_out' })
    h.facts.mockResolvedValue(refuse('db down'))
    expect(await showcase.execute(step({}))).toEqual({ kind: 'fail', error: 'db down' })
  })

  it('starts pictures only when it finds pictures', async () => {
    await showcase.execute(step({ findPictures: false, startDesign: false }))
    await showcase.execute(step({ startDesign: false }))
    expect(h.preview.mock.calls.map(([c]) => c.config.findPictures)).toEqual([false, true])
    expect(h.pictures).toHaveBeenCalledTimes(1)
  })
})

describe('callTool on a live call', () => {
  it('runs as that call, and what the tool would say reaches the model as a note', async () => {
    h.invokeTool.mockResolvedValue({ status: 200, ok: true, say: 'It goes live in a few minutes.', end: true, redialLanguage: 'en', data: { queued: true } })
    expect(await callTool(ctx(), 'publishSite', {})).toEqual({ status: 200, ok: true, data: { queued: true, note: 'It goes live in a few minutes.' } })
    expect(h.invokeTool.mock.calls[0][0]).toMatchObject({ channel: 'voice', call: CALL, actor: 'voice' })
    h.invokeTool.mockResolvedValue({ status: 200, ok: false, say: 'That did not work.', error: 'send_failed' })
    expect(await callTool(ctx(), 'publishSite', {})).toEqual({ status: 200, ok: false, error: 'send_failed (That did not work.)' })
  })

  it('leaves the outcome alone off a call, and for a tool that does not work on calls', async () => {
    const outcome = { status: 200, ok: true, say: 'Done.', data: { sent: true } }
    h.invokeTool.mockResolvedValue(outcome)
    expect(await callTool(ctx({}, { liveCall: undefined }), 'publishSite', {})).toEqual(outcome)
    expect(await callTool(ctx(), 'sendSms', {})).toEqual(outcome)
    for (const [i] of h.invokeTool.mock.calls) expect(i).toMatchObject({ channel: 'follow_up', call: null, actor: 'workflow:w1' })
  })
})

describe("the owner's answer on WhatsApp", () => {
  const answer = (text: string, over: Record<string, unknown> = {}) => ({ ...ctx({}, { scope: {}, liveCall: undefined, ...over }), config: { resource: 'site', operation: 'details', text } })
  const read = (j: unknown) => h.aiChat.mockResolvedValue({ content: JSON.stringify(j) })
  const tools = () => h.invokeTool.mock.calls.map(([i]) => i)

  it('saves the details in it as said in a chat, and changes nothing on the page', async () => {
    read({ no: false, details: { hours: '10 am to 9 pm', address: '12 Main Road', highlights: ['Fresh every morning', ''], years_running: 12, phone: '+919000000001', style: 'Bigger heading' } })
    const r = await showcase.execute(answer('Open 10 to 9, at 12 Main Road. Running 12 years.'))
    expect(r).toMatchObject({ kind: 'next', port: 'saved', output: { sortedAs: 'saved', saved: ['hours', 'address', 'highlights', 'contact', 'years_running'] } })
    expect(tools()).toEqual([
      expect.objectContaining({
        name: 'addDetails',
        channel: 'whatsapp',
        actor: 'outreach:whatsapp',
        args: { hours: '10 am to 9 pm', address: '12 Main Road', highlights: ['Fresh every morning'], contact: { phone: '+919000000001' }, years_running: 12 },
      }),
    ])
    expect(h.change).not.toHaveBeenCalled()
    expect(h.aiChat.mock.calls[0][0].messages[1].content).toContain('<answer>')
  })

  it('a no ends it: the lead is marked not interested, as on a call', async () => {
    for (const text of ['Not interested, thanks', 'vendam', 'Please remove my website']) {
      h.invokeTool.mockClear()
      expect(await showcase.execute(answer(text)), text).toMatchObject({ kind: 'next', port: 'no', output: { sortedAs: 'no', text } })
      expect(tools(), text).toEqual([expect.objectContaining({ name: 'markOutcome', channel: 'whatsapp', actor: 'outreach:whatsapp', args: { outcome: 'not_interested', note: text } })])
    }
    expect(h.aiChat).not.toHaveBeenCalled()
    read({ no: true, details: { hours: '9 to 9' } })
    h.invokeTool.mockClear()
    expect(await showcase.execute(answer('We already have someone for this, leave it'))).toMatchObject({ port: 'no' })
    expect(tools().map(i => i.name)).toEqual(['markOutcome'])
  })

  it("anything else is the team's: a voice note or picture, an answer without details, or one that could not be read", async () => {
    expect(await showcase.execute(answer(''))).toMatchObject({ kind: 'next', port: 'other', output: { reason: 'no_text', note: expect.stringContaining('voice note') } })
    read({ no: false, details: {} })
    expect(await showcase.execute(answer('Can you make it in Tamil?'))).toMatchObject({ port: 'other', output: { reason: 'no_details', text: 'Can you make it in Tamil?' } })
    h.aiChat.mockRejectedValue(new Error('gateway down'))
    expect(await showcase.execute(answer('Open 9 to 9'))).toMatchObject({ port: 'other', output: { reason: 'unread' } })
    h.aiChat.mockResolvedValue({ content: 'Sorry, I cannot help with that.' })
    expect(await showcase.execute(answer('Open 9 to 9'))).toMatchObject({ port: 'other', output: { reason: 'unread' } })
    expect(h.invokeTool).not.toHaveBeenCalled()
    expect(h.change).not.toHaveBeenCalled()
  })

  it('details the tool does not save go to the team; one who opted out meanwhile ends the run', async () => {
    read({ no: false, details: { hours: '9 to 9' } })
    h.invokeTool.mockResolvedValue({ status: 200, ok: false, error: 'number_not_saved' })
    expect(await showcase.execute(answer('Open 9 to 9'))).toMatchObject({ port: 'other', output: { reason: 'not_saved', note: expect.stringContaining('number_not_saved') } })
    h.invokeTool.mockResolvedValue({ status: 200, ok: false, error: 'opted_out' })
    expect(await showcase.execute(answer('Open 9 to 9'))).toEqual({ kind: 'end', outcome: 'opted_out' })
  })

  it('a dry run saves and marks nothing', async () => {
    read({ no: false, details: { hours: '9 to 9' } })
    expect(await showcase.execute(answer('Open 9 to 9', { dry: true }))).toMatchObject({ port: 'saved', output: { dry: true, applied: false, wouldDo: { hours: '9 to 9' } } })
    expect(await showcase.execute(answer('vendam', { dry: true }))).toMatchObject({ port: 'no', output: { dry: true } })
    expect(h.invokeTool).not.toHaveBeenCalled()
  })
})

describe('a picture they sent on WhatsApp, onto their site', () => {
  const step = (config: Record<string, unknown>, over: Record<string, unknown> = {}) => ({ ...ctx({}, { scope: {}, liveCall: undefined, ...over }), config: { resource: 'site', operation: 'picture', ...config } })
  const LINK = '/api/admin/ecom/outreach/contacts/c1/media/f1'

  it('places the file the step names, as it says, through usePicture on the WhatsApp channel', async () => {
    h.invokeTool.mockResolvedValue({ status: 200, ok: true, data: { placed: 'photo', note: 'The picture is on their website as the opening photo.' } })
    expect(await showcase.execute(step({ useAs: 'photo', picture: LINK, caption: 'Our shop front' }))).toEqual({
      kind: 'next',
      port: 'out',
      output: { ok: true, placed: 'photo', summary: 'The picture is on their website as the opening photo.' },
    })
    expect(h.invokeTool).toHaveBeenCalledTimes(1)
    const [input] = h.invokeTool.mock.calls[0]
    expect(input).toMatchObject({ name: 'usePicture', channel: 'whatsapp', call: null, actor: 'workflow:w1' })
    expect(input.args).toEqual({ as: 'photo', file: LINK, caption: 'Our shop front' })
    expect(input.allowed).toContain('usePicture')
  })

  it('takes their newest picture as the logo when the step says nothing more', async () => {
    h.invokeTool.mockResolvedValue({ status: 200, ok: true, data: {} })
    expect(await showcase.execute(step({ useAs: 'banner' }))).toEqual({ kind: 'next', port: 'out', output: { ok: true, placed: 'logo', summary: '' } })
    expect(h.invokeTool.mock.calls[0][0].args).toEqual({ as: 'logo' })
  })

  it('a refusal is a failed step with its code', async () => {
    h.invokeTool.mockResolvedValue({ status: 200, ok: false, error: 'not_a_picture', data: { note: 'That file is not a photo.' } })
    expect(await showcase.execute(step({ useAs: 'work' }))).toEqual({ kind: 'fail', error: 'not_a_picture' })
  })

  it('after a reply without a picture it fails and never takes an older one; behind anything else it takes the newest', async () => {
    const after = (json: Record<string, unknown>, picture = '') => showcase.execute(step({ useAs: 'logo', picture }, { scope: { json } }))
    const voice = { kind: 'voice', mime: 'audio/ogg', url: '/media/v1' }
    for (const media of [[], [voice], [{ kind: 'document', mime: 'application/pdf', url: '', kept: false }]]) {
      expect(await after({ text: 'no logo yet', media, mediaUrl: '' })).toEqual({ kind: 'fail', error: 'no_picture' })
    }
    for (const lost of [{ kind: 'image', mime: 'image/jpeg' }, { kind: 'document', mime: 'image/png' }]) {
      expect(await after({ text: '', media: [{ ...lost, url: '', kept: false, error: 'too large' }], mediaUrl: '' })).toEqual({ kind: 'fail', error: 'picture_not_kept' })
    }
    expect(h.invokeTool).not.toHaveBeenCalled()
    h.invokeTool.mockResolvedValue({ status: 200, ok: true, data: { placed: 'logo', note: 'On the website.' } })
    await after({ text: 'here', media: [{ kind: 'image', mime: 'image/jpeg', url: LINK }], mediaUrl: LINK }, LINK)
    await after({ siteId: 's1' })
    // Its field left empty: the reply's own picture, next to another file too.
    await after({ text: 'here', media: [voice, { kind: 'document', mime: 'image/png', url: LINK }], mediaUrl: voice.url })
    expect(h.invokeTool.mock.calls.map(([i]) => i.args)).toEqual([{ as: 'logo', file: LINK }, { as: 'logo' }, { as: 'logo', file: LINK }])
  })

  it('a picture the page does not show is never said to be placed: a work photo waits with the site, any other fails the step', async () => {
    h.invokeTool.mockResolvedValue({ status: 200, ok: false, error: 'not_shown', data: { note: 'The picture is kept.' } })
    expect(await showcase.execute(step({ useAs: 'work' }))).toEqual({ kind: 'next', port: 'out', output: { ok: true, placed: '', summary: expect.stringContaining('does not show it yet') } })
    for (const useAs of ['logo', 'photo']) expect(await showcase.execute(step({ useAs }))).toEqual({ kind: 'fail', error: 'not_shown' })
  })

  it('a dry run calls no tool and says what it would place', async () => {
    expect(await showcase.execute(step({ useAs: 'work', picture: LINK }, { dry: true }))).toEqual({
      kind: 'next',
      port: 'out',
      output: { dry: true, ok: true, applied: false, operation: 'picture', wouldDo: { as: 'work', file: LINK } },
    })
    expect(h.invokeTool).not.toHaveBeenCalled()
  })
})
