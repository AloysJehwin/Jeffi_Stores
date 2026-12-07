import { describe, it, expect, vi } from 'vitest'

// The nodes' shared helpers import the tool and build stack; none of it runs in these tests.
vi.mock('@controller/lib/outreach/agent/invoke', () => ({}))
vi.mock('@controller/lib/outreach/agent/catalog', () => ({}))
vi.mock('@controller/lib/outreach/agent/limits', () => ({}))
vi.mock('@controller/lib/outreach/agent/store/refs', () => ({}))
vi.mock('@controller/lib/outreach/db', () => ({}))
vi.mock('@controller/lib/outreach/prompt', () => ({}))
const b = vi.hoisted(() => ({ mergeBrief: vi.fn(), sketchWillDo: vi.fn(), sitePictures: vi.fn(), getContact: vi.fn(), readBuild: vi.fn() }))
vi.mock('@controller/lib/outreach/build', () => ({ mergeBrief: b.mergeBrief, sketchWillDo: b.sketchWillDo, sitePictures: b.sitePictures, OutreachBuildError: class extends Error {} }))
vi.mock('@controller/lib/outreach/build/state', () => ({ readBuild: b.readBuild, isRunning: () => false }))
vi.mock('@controller/lib/outreach/contacts', () => ({ getContact: b.getContact }))
vi.mock('@controller/lib/outreach/state', () => ({ transition: vi.fn(), InvalidTransitionError: class extends Error {} }))
vi.mock('@/lib/shared/ai-client', () => ({ aiChat: vi.fn() }))

import { compare, logicSwitch, logicIf, setValues } from '@controller/lib/outreach/workflows/nodes/logic'
import { pickLabel } from '@controller/lib/outreach/workflows/nodes/classify'
import { waitEvent, waitReply } from '@controller/lib/outreach/workflows/nodes/wait'
import { showcaseBuild } from '@controller/lib/outreach/workflows/nodes/showcase'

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
    expect(await waitReply.resume!({} as any, { kind: 'whatsapp.reply', subjectType: 'contact', subjectId: 'c', data: { text: 'ok', messageId: 'm1', hasMedia: true } })).toEqual({ port: 'reply', output: { text: 'ok', messageId: 'm1', hasMedia: true } })
    expect(await waitReply.resume!({} as any, 'timeout')).toEqual({ port: 'timeout', output: { timedOut: true } })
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
