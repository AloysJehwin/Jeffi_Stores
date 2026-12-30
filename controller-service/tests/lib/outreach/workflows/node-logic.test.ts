import { describe, it, expect, vi } from 'vitest'

// The nodes' shared helpers import the tool and build stack; none of it runs in these tests.
vi.mock('@controller/lib/outreach/agent/invoke', () => ({}))
vi.mock('@controller/lib/outreach/agent/catalog', () => ({}))
vi.mock('@controller/lib/outreach/agent/limits', () => ({}))
vi.mock('@controller/lib/outreach/agent/store/refs', () => ({}))
vi.mock('@controller/lib/outreach/db', () => ({}))
vi.mock('@controller/lib/outreach/prompt', () => ({}))
const b = vi.hoisted(() => ({ requestChange: vi.fn(), startDraft: vi.fn(), mergeBrief: vi.fn(), sketchWillDo: vi.fn(), sitePictures: vi.fn(), getContact: vi.fn(), readBuild: vi.fn(), runFacts: vi.fn(), runCopy: vi.fn(), runPictures: vi.fn(), runQa: vi.fn(), recordStep: vi.fn() }))
vi.mock('@controller/lib/outreach/build', () => ({ startDraft: b.startDraft, mergeBrief: b.mergeBrief, sketchWillDo: b.sketchWillDo, sitePictures: b.sitePictures, requestChange: b.requestChange, OutreachBuildError: class extends Error {} }))
vi.mock('@controller/lib/outreach/build/steps', () => ({ runFacts: b.runFacts, runCopy: b.runCopy, runPictures: b.runPictures, runQa: b.runQa, recordStep: b.recordStep }))
vi.mock('@controller/lib/outreach/build/state', () => ({ readBuild: b.readBuild, isRunning: () => false }))
vi.mock('@controller/lib/outreach/contacts', () => ({ getContact: b.getContact }))
vi.mock('@controller/lib/outreach/state', () => ({ transition: vi.fn(), InvalidTransitionError: class extends Error {} }))
vi.mock('@/lib/shared/ai-client', () => ({ aiChat: vi.fn() }))

import { compare, logicSwitch, logicIf, setValues } from '@controller/lib/outreach/workflows/nodes/logic'
import { pickLabel } from '@controller/lib/outreach/workflows/nodes/classify'
import { waitEvent, waitReply } from '@controller/lib/outreach/workflows/nodes/wait'
import { showcaseBuild, showcaseChange, showcaseCompose, showcaseCopy, showcaseFacts, showcasePictures, showcasePreview, showcaseQa } from '@controller/lib/outreach/workflows/nodes/showcase'

const ctx = (config: Record<string, unknown>) => ({ config }) as any

describe('logic nodes', () => {
  it('compares plain values', () => {
    expect(compare('equals', ' Yes ', 'yes')).toBe(true)
    expect(compare('not_equals', 'a', 'b')).toBe(true)
    expect(compare('contains', 'order JS-1 shipped', 'js-1')).toBe(true)
    expect(compare('contains', 'abc', '')).toBe(false)
    expect(compare('empty', '  ', '')).toBe(true)
    expect(compare('not_empty', 'x', '')).toBe(true)
    expect(compare('gt', '1,500', '1000')).toBe(false)
    expect(compare('gt', '1500', '1000')).toBe(true)
    expect(compare('lt', '5', '10')).toBe(true)
    expect(compare('lt', 'x', '10')).toBe(false)
    expect(compare('weird', 'a', 'a')).toBe(false)
  })

  it('If takes true or false', async () => {
    expect(await logicIf.execute(ctx({ value: 'a', op: 'equals', compare: 'a' }))).toMatchObject({ kind: 'next', port: 'true' })
    expect(await logicIf.execute(ctx({ value: 'a', op: 'equals', compare: 'b' }))).toMatchObject({ kind: 'next', port: 'false' })
  })

  it('Switch takes the matching case, else default', async () => {
    const config = { value: ' Confirm ', cases: ['confirm', 'cancel'] }
    expect(await logicSwitch.execute(ctx(config))).toMatchObject({ port: 'confirm' })
    expect(await logicSwitch.execute(ctx({ ...config, value: 'what?' }))).toMatchObject({ port: 'default' })
  })

  it('Set hands its values to the run vars', async () => {
    expect(await setValues.execute(ctx({ values: { a: '1' } }))).toEqual({ kind: 'next', port: 'out', vars: { a: '1' }, output: { a: '1' } })
  })
})

describe('pickLabel', () => {
  const labels = ['interested', 'not_interested', 'later']
  it('takes an exact answer, ignoring case and punctuation', () => {
    expect(pickLabel('Interested.', labels)).toBe('interested')
    expect(pickLabel('not_interested', labels)).toBe('not_interested')
  })
  it('takes the one label a longer answer names, and nothing when unsure', () => {
    expect(pickLabel('I think later', labels)).toBe('later')
    expect(pickLabel('interested or later', labels)).toBeNull()
    expect(pickLabel('', labels)).toBeNull()
    expect(pickLabel('banana', labels)).toBeNull()
  })
})

describe('wait nodes', () => {
  const now = new Date('2026-12-02T06:00:00.000Z')
  it('wait.reply parks on whatsapp.reply until the timeout, then maps the event and the timeout to exits', async () => {
    const r: any = await waitReply.execute({ config: { timeoutMinutes: 60 }, now } as any)
    expect(r).toEqual({ kind: 'wait', wait: { event: 'whatsapp.reply', match: {}, timeoutAt: '2026-12-02T07:00:00.000Z' } })
    expect(await waitReply.resume!({} as any, { kind: 'whatsapp.reply', subjectType: 'contact', subjectId: 'c', data: { text: 'ok', messageId: 'm1', hasMedia: true } })).toEqual({ port: 'reply', output: { text: 'ok', messageId: 'm1', hasMedia: true, media: [], mediaUrl: '', mediaKind: '' } })
    expect(await waitReply.resume!({} as any, 'timeout')).toEqual({ port: 'timeout', output: { timedOut: true } })
  })

  it('wait.reply passes on the files, the place and the contact card that came with the reply', async () => {
    const media = [{ kind: 'voice', mime: 'audio/ogg', url: '/api/admin/ecom/outreach/contacts/c/media/f2', name: 'voice-1.ogg' }]
    const location = { lat: 12.97, lng: 77.59, name: 'Test Bakery' }
    const contacts = [{ name: 'Test Person', phones: ['+919876500000'] }]
    const data = { text: '', messageId: 'm2', hasMedia: true, media, mediaUrl: media[0].url, mediaKind: 'voice', location, contacts }
    expect(await waitReply.resume!({} as any, { kind: 'whatsapp.reply', subjectType: 'contact', subjectId: 'c', data })).toEqual({ port: 'reply', output: data })
  })

  it('wait.event waits for the chosen event', async () => {
    const r: any = await waitEvent.execute({ config: { event: 'site.ready' }, now } as any)
    expect(r.wait.event).toBe('site.ready')
    expect(r.wait.timeoutAt).toBe('2026-12-03T06:00:00.000Z')
    expect(await waitEvent.resume!({} as any, { kind: 'site.ready', subjectType: 'contact', subjectId: 'c', data: { siteId: 's' } })).toEqual({ port: 'event', output: { siteId: 's' } })
  })
})

describe('showcase.build resume', () => {
  it('maps a finished build to ready; a failed or timed-out one sends the sketch when there is a site, else fails', async () => {
    const ev = (data: Record<string, unknown>) => ({ kind: 'site.ready' as const, subjectType: 'contact' as const, subjectId: 'c', data })
    const ctx = { contact: { id: 'c' } } as any
    expect(await showcaseBuild.resume!(ctx, ev({ siteId: 's1', ok: true }))).toMatchObject({ port: 'ready', output: { siteId: 's1' } })
    // No pictures is a warning on the ready exit, not a failure.
    b.sitePictures.mockResolvedValueOnce(0)
    expect(await showcaseBuild.resume!(ctx, ev({ siteId: 's1', ok: true }))).toMatchObject({ port: 'ready', output: { siteId: 's1', pictures: 0, warning: 'no_pictures' } })
    b.getContact.mockResolvedValue({ showcase_site_id: 's1' })
    expect(await showcaseBuild.resume!(ctx, ev({ ok: false }))).toMatchObject({ port: 'ready', output: { siteId: 's1', design: 'sketch', warning: 'build_failed' } })
    expect(await showcaseBuild.resume!(ctx, 'timeout')).toMatchObject({ port: 'ready', output: { design: 'sketch', warning: 'timeout' } })
    b.getContact.mockResolvedValue({ showcase_site_id: null })
    expect(await showcaseBuild.resume!(ctx, ev({ ok: false }))).toMatchObject({ port: 'failed', output: { error: 'build_failed' } })
    expect(await showcaseBuild.resume!(ctx, 'timeout')).toMatchObject({ port: 'failed', output: { error: 'timeout' } })
  })

  it('takes the sketch as ready when no full design is coming, and fails when there is no site', async () => {
    const run = () => showcaseBuild.execute({ config: {}, workflow: { id: 'w' }, contact: { id: 'c', status: 'preview_sent', extra: {} }, run: { context: {} }, now: new Date() } as any)
    b.mergeBrief.mockResolvedValue({ building: false, missing: [] })
    b.readBuild.mockReturnValue({ state: 'failed', builds: 3 })
    b.sketchWillDo.mockReturnValue(true)
    b.getContact.mockResolvedValue({ showcase_site_id: 's1' })
    expect(await run()).toMatchObject({ kind: 'next', port: 'ready', output: { siteId: 's1', design: 'sketch' } })
    b.getContact.mockResolvedValue({ showcase_site_id: null })
    expect(await run()).toMatchObject({ port: 'failed', output: { error: 'not_started' } })
  })
})

describe('showcase step nodes', () => {
  const sctx = (config: Record<string, unknown> = {}) => ({ config, workflow: { id: 'w' }, contact: { id: 'c', status: 'preview_sent', category: 'Sweets', extra: {} }, run: { context: {} }, now: new Date('2026-12-07T06:00:00.000Z') }) as any
  const ev = (data: Record<string, unknown>) => ({ kind: 'site.ready' as const, subjectType: 'contact' as const, subjectId: 'c', data })

  it('Business facts saves the brief without starting the design and exits ok when it says what they do', async () => {
    b.runFacts.mockResolvedValue({ siteId: 's1', ready: true, missing: ['audience'], brief: { whatTheyDo: 'Sweets', language: 'ta' } })
    const r: any = await showcaseFacts.execute(sctx({ businessName: 'Sri Ganesh', whatTheyDo: 'Sweet shop', language: 'ta' }))
    // The node's details only fill gaps: the lead's own category leads.
    expect(r).toMatchObject({ kind: 'next', port: 'ok', output: { siteId: 's1', kind: 'Sweets', language: 'ta', ready: true, missing: ['audience'] } })
    expect(b.runFacts).toHaveBeenCalledWith('c', { whatTheyDo: expect.stringContaining('Sweets') }, expect.objectContaining({ whatTheyDo: 'Sweets', language: 'ta' }))
    expect(b.recordStep).toHaveBeenCalledWith('c', 'facts', true, expect.objectContaining({ siteId: 's1' }))
    const blank = sctx({ whatTheyDo: 'Sweet shop' })
    blank.contact.category = null
    expect(await showcaseFacts.execute(blank)).toMatchObject({ output: { kind: 'Sweet shop' } })
  })

  it('Business facts: what they sell fills empty highlights and leads the services; given highlights stay', async () => {
    b.runFacts.mockResolvedValue({ siteId: 's1', ready: true, missing: [], brief: { whatTheyDo: 'Sweets' } })
    const listed = sctx({ whatTheyDo: 'Sweet shop' })
    listed.run = { context: { trigger: { data: { services: 'Mysore pak\nLaddu\nKaju katli' } } } }
    await showcaseFacts.execute(listed)
    expect(b.runFacts).toHaveBeenLastCalledWith('c', expect.anything(), expect.objectContaining({ services: ['Mysore pak', 'Laddu', 'Kaju katli'], highlights: ['Mysore pak', 'Laddu', 'Kaju katli'] }))
    const fromLead = sctx({ whatTheyDo: 'Sweet shop', highlights: 'Pure ghee only' })
    Object.assign(fromLead.contact, { extra: { facts: { services: ['Halwa', 'Jalebi'] } } })
    await showcaseFacts.execute(fromLead)
    expect(b.runFacts).toHaveBeenLastCalledWith('c', expect.anything(), expect.objectContaining({ services: ['Halwa', 'Jalebi'], highlights: ['Pure ghee only'] }))
  })

  it('Business facts keeps what the caller said they do: no account composed from the inputs', async () => {
    b.runFacts.mockResolvedValue({ siteId: 's1', ready: true, missing: [], brief: { whatTheyDo: 'We sell refurbished phones' } })
    const said = sctx({ whatTheyDo: 'Sweet shop', city: 'Madurai' })
    Object.assign(said.contact, { category: 'refurbished phones', extra: { brief: { whatTheyDo: 'We sell refurbished phones' }, provenance: { whatTheyDo: { source: 'call', at: 'a', was: 'Sweet shop' } } } })
    expect(await showcaseFacts.execute(said)).toMatchObject({ output: { kind: 'refurbished phones', whatTheyDo: 'We sell refurbished phones' } })
    expect(b.runFacts).toHaveBeenLastCalledWith('c', {}, expect.objectContaining({ whatTheyDo: 'refurbished phones' }))
  })

  it('Business facts passes on no trade of the business they renamed', async () => {
    b.runFacts.mockResolvedValue({ siteId: 's1', ready: false, missing: ['whatTheyDo'], brief: {} })
    const renamed = sctx({ whatTheyDo: 'Tailor' })
    Object.assign(renamed.contact, { business_name: 'Lakshmi Sweets', category: 'Tailor', extra: { provenance: { businessName: { source: 'call', at: 'a', was: 'Kumar Tailors' } } } })
    expect(await showcaseFacts.execute(renamed)).toMatchObject({ port: 'failed', output: { error: 'brief_incomplete' } })
    expect(b.runFacts).toHaveBeenLastCalledWith('c', {}, expect.not.objectContaining({ whatTheyDo: expect.anything() }))
  })

  it('Business facts takes the address, hours and map link the run was given; its own address and hours win', async () => {
    b.runFacts.mockResolvedValue({ siteId: 's1', ready: true, missing: [], brief: {} })
    const given = (config: Record<string, unknown> = {}) => {
      const c = sctx({ whatTheyDo: 'Sweet shop', ...config })
      c.run.context = { trigger: { data: { address: '12 Car Street, Madurai', opening_hours: '9 am to 9 pm', google_maps_url: 'https://maps.google.com/?cid=42' } } }
      return c
    }
    await showcaseFacts.execute(given())
    expect(b.runFacts).toHaveBeenLastCalledWith('c', expect.anything(), expect.objectContaining({ address: '12 Car Street, Madurai', hours: '9 am to 9 pm', mapsUrl: 'https://maps.google.com/?cid=42' }))
    await showcaseFacts.execute(given({ address: '4 West Masi Street', hours: '10 to 6' }))
    expect(b.runFacts).toHaveBeenLastCalledWith('c', expect.anything(), expect.objectContaining({ address: '4 West Masi Street', hours: '10 to 6' }))
  })

  it('Business facts passes the pasted reviews as typed, the map link and where the rating is from; its own settings win over the run', async () => {
    b.runFacts.mockResolvedValue({ siteId: 's1', ready: true, missing: [], brief: {} })
    const typed = 'Fresh sweets every morning. 5 stars, Anu'
    const c = sctx({ whatTheyDo: 'Sweet shop' })
    c.run.context = { trigger: { data: { reviews: typed, google_maps_url: 'https://maps.google.com/?cid=42', google_rating: 4.6, rating_source: 'Justdial' } } }
    await showcaseFacts.execute(c)
    const seed = b.runFacts.mock.lastCall![2]
    expect(seed).toMatchObject({ reviews: typed, mapsUrl: 'https://maps.google.com/?cid=42', rating: 4.6, ratingSource: 'Justdial' })
    // Field by field: what the build reads in its own shapes never rides along.
    expect(Object.keys(seed)).not.toContain('notes')
    await showcaseFacts.execute(Object.assign(sctx({ whatTheyDo: 'Sweet shop', google_maps_url: 'https://maps.google.com/?cid=7', reviews: 'Kind staff', rating_source: 'Google' }), { run: c.run }))
    expect(b.runFacts).toHaveBeenLastCalledWith('c', expect.anything(), expect.objectContaining({ reviews: 'Kind staff', mapsUrl: 'https://maps.google.com/?cid=7', ratingSource: 'Google' }))
  })

  it('Business facts fails when the brief lacks what they do, and when the draft cannot start', async () => {
    b.runFacts.mockResolvedValue({ siteId: 's1', ready: false, missing: ['whatTheyDo'], brief: {} })
    expect(await showcaseFacts.execute(sctx())).toMatchObject({ port: 'failed', output: { error: 'brief_incomplete', ready: false } })
    b.runFacts.mockResolvedValue({ siteId: null, ready: true, missing: [], brief: { whatTheyDo: 'Sweets' } })
    expect(await showcaseFacts.execute(sctx())).toMatchObject({ port: 'failed', output: { error: 'no_business_name' } })
    b.runFacts.mockRejectedValue(new Error('db down'))
    expect(await showcaseFacts.execute(sctx())).toMatchObject({ port: 'failed', output: { error: 'db down' } })
  })

  it('Write copy takes the kind and language from its details, and fails when there is no site', async () => {
    b.runCopy.mockResolvedValue({ siteId: 's1', tagline: 'Fresh', about: 'A', services: 4 })
    expect(await showcaseCopy.execute(sctx({ whatTheyDo: 'Sweet shop', language: 'ta' }))).toMatchObject({ port: 'ok', output: { siteId: 's1', tagline: 'Fresh', services: 4 } })
    expect(b.runCopy).toHaveBeenCalledWith('c', { whatTheyDo: 'Sweet shop', language: 'ta' })
    expect(b.recordStep).toHaveBeenCalledWith('c', 'copy', true, expect.objectContaining({ tagline: 'Fresh' }))
    b.runCopy.mockRejectedValue(new Error('no_site'))
    expect(await showcaseCopy.execute(sctx())).toMatchObject({ port: 'failed', output: { error: 'no_site' } })
    expect(b.recordStep).toHaveBeenCalledWith('c', 'copy', false, { error: 'no_site' })
  })

  it('Preview starts the pictures with the draft only for a step that finds them', async () => {
    b.startDraft.mockResolvedValue({ siteId: 's1', previewUrl: 'u' })
    for (const [config, photos] of [[{}, false], [{ findPictures: false }, false], [{ findPictures: true }, true]] as const) {
      expect(await showcasePreview.execute(sctx({ businessName: 'Sri Ganesh', ...config }))).toEqual({ kind: 'next', port: 'ok', output: { siteId: 's1', previewUrl: 'u' } })
      expect(b.startDraft.mock.lastCall!.slice(2)).toEqual([undefined, { photos }])
    }
  })

  it('Find pictures exits ok with a warning when there are none, and fails only without a site', async () => {
    b.runPictures.mockResolvedValue({ siteId: 's1', pictures: 3, searched: true, coming: 0 })
    expect(await showcasePictures.execute(sctx())).toEqual({ kind: 'next', port: 'ok', output: { siteId: 's1', pictures: 3 } })
    // Pictures still being made land by themselves: no warning, and nothing waits for them.
    b.runPictures.mockResolvedValue({ siteId: 's1', pictures: 0, searched: true, coming: 2 })
    expect(await showcasePictures.execute(sctx())).toEqual({ kind: 'next', port: 'ok', output: { siteId: 's1', pictures: 0 } })
    b.runPictures.mockResolvedValue({ siteId: 's1', pictures: 0, searched: true, coming: 0 })
    expect(await showcasePictures.execute(sctx())).toEqual({ kind: 'next', port: 'ok', output: { siteId: 's1', pictures: 0, warning: 'no_pictures' } })
    expect(b.recordStep).toHaveBeenLastCalledWith('c', 'pictures', true, { siteId: 's1', pictures: 0, warning: 'no_pictures' })
    b.runPictures.mockRejectedValue(new Error('no_site'))
    expect(await showcasePictures.execute(sctx())).toMatchObject({ port: 'failed', output: { error: 'no_site' } })
  })

  it('Compose site waits for the design, and takes a finished or sketch-only site as ok', async () => {
    b.mergeBrief.mockResolvedValue({ building: true, missing: [] })
    b.readBuild.mockReturnValue({ state: 'running', builds: 1 })
    b.getContact.mockResolvedValue({ showcase_site_id: 's1', extra: {} })
    expect(await showcaseCompose.execute(sctx({ style: 'warm', timeoutMinutes: 10 }))).toMatchObject({ kind: 'wait', wait: { event: 'site.ready', timeoutAt: '2026-12-07T06:10:00.000Z' }, output: { siteId: 's1', building: true } })
    expect(b.mergeBrief).toHaveBeenLastCalledWith('c', { style: 'warm' }, undefined, { unlimited: false })
    b.mergeBrief.mockResolvedValue({ building: false, missing: ['audience'] })
    b.readBuild.mockReturnValue({ state: 'done', builds: 1, builtAt: 'x' })
    b.sitePictures.mockResolvedValue(2)
    expect(await showcaseCompose.execute(sctx())).toMatchObject({ port: 'ok', output: { siteId: 's1', design: 'design', alreadyBuilt: true, pictures: 2 } })
    b.readBuild.mockReturnValue({ state: 'failed', builds: 3 })
    b.sketchWillDo.mockReturnValue(true)
    expect(await showcaseCompose.execute(sctx())).toMatchObject({ port: 'ok', output: { siteId: 's1', design: 'sketch' } })
  })

  it('Compose site fails when the brief lacks what they do, or no design is coming and there is no site', async () => {
    b.mergeBrief.mockResolvedValue({ building: false, missing: ['whatTheyDo'] })
    b.readBuild.mockReturnValue({ state: 'idle', builds: 0 })
    expect(await showcaseCompose.execute(sctx())).toMatchObject({ port: 'failed', output: { error: 'brief_incomplete' } })
    b.mergeBrief.mockResolvedValue({ building: false, missing: [] })
    b.getContact.mockResolvedValue({ showcase_site_id: null, extra: {} })
    expect(await showcaseCompose.execute(sctx())).toMatchObject({ port: 'failed', output: { error: 'not_started' } })
    b.mergeBrief.mockRejectedValue(new Error('boom'))
    expect(await showcaseCompose.execute(sctx())).toMatchObject({ port: 'failed', output: { error: 'boom' } })
  })

  it('Compose site resume: a finished design is ok, no pictures only warns, a failed or late one sends the sketch', async () => {
    const ctx = sctx()
    b.sitePictures.mockResolvedValueOnce(0)
    expect(await showcaseCompose.resume!(ctx, ev({ siteId: 's1', ok: true }))).toMatchObject({ port: 'ok', output: { siteId: 's1', design: 'design', pictures: 0, warning: 'no_pictures' } })
    b.sitePictures.mockResolvedValue(2)
    b.getContact.mockResolvedValue({ showcase_site_id: 's1' })
    expect(await showcaseCompose.resume!(ctx, ev({ ok: false }))).toMatchObject({ port: 'ok', output: { siteId: 's1', design: 'sketch', warning: 'build_failed' } })
    expect(await showcaseCompose.resume!(ctx, 'timeout')).toMatchObject({ port: 'ok', output: { design: 'sketch', warning: 'timeout' } })
    b.getContact.mockResolvedValue({ showcase_site_id: null })
    expect(await showcaseCompose.resume!(ctx, 'timeout')).toMatchObject({ port: 'failed', output: { error: 'timeout' } })
  })

  it('Design QA reports what it found and fixed, and fails only without a site', async () => {
    b.runQa.mockResolvedValue({ siteId: 's1', checked: true, found: 3, fixed: 2, left: ['x'] })
    expect(await showcaseQa.execute(sctx())).toEqual({ kind: 'next', port: 'ok', output: { siteId: 's1', checked: true, found: 3, fixed: 2, left: ['x'] } })
    expect(b.recordStep).toHaveBeenLastCalledWith('c', 'qa', true, { checked: true, found: 3, fixed: 2 })
    b.runQa.mockRejectedValue(new Error('no_site'))
    expect(await showcaseQa.execute(sctx())).toMatchObject({ port: 'failed', output: { error: 'no_site' } })
  })
})

describe('showcaseChange', () => {
  const run = (instruction: string) => showcaseChange.execute({ config: { instruction }, contact: { id: 'c1' } } as any)
  it('sends the builder the order alone; the agent\'s remark comes back as a note', async () => {
    b.requestChange.mockResolvedValueOnce({ ok: true, summary: 'Done.' })
    expect(await run('The owner approved the preview and asked for more photos of the sweets to be added.')).toMatchObject({ port: 'done', output: { ok: true, note: 'The owner approved the preview' } })
    expect(b.requestChange).toHaveBeenCalledWith('c1', 'asked for more photos of the sweets to be added.', expect.anything())
    b.requestChange.mockClear()
    expect(await run('The owner is happy with the preview.')).toMatchObject({ port: 'failed', output: { error: 'no_instruction', note: 'The owner is happy with the preview' } })
    expect(b.requestChange).not.toHaveBeenCalled()
  })
})

