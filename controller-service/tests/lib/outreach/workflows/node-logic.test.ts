import { describe, it, expect, vi } from 'vitest'

// The nodes' shared helpers import the tool and build stack; none of it runs in these tests.
vi.mock('@controller/lib/outreach/agent/invoke', () => ({}))
vi.mock('@controller/lib/outreach/agent/catalog', () => ({}))
vi.mock('@controller/lib/outreach/agent/limits', () => ({}))
vi.mock('@controller/lib/outreach/agent/store/refs', () => ({}))
vi.mock('@controller/lib/outreach/db', () => ({}))
vi.mock('@controller/lib/outreach/prompt', () => ({}))
vi.mock('@controller/lib/outreach/build', () => ({}))
vi.mock('@controller/lib/outreach/build/state', () => ({}))
vi.mock('@controller/lib/outreach/contacts', () => ({}))
vi.mock('@controller/lib/outreach/state', () => ({}))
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
  it('maps a finished build to ready, a failed or timed-out one to failed', () => {
    const ev = (data: Record<string, unknown>) => ({ kind: 'site.ready' as const, subjectType: 'contact' as const, subjectId: 'c', data })
    expect(showcaseBuild.resume!({} as any, ev({ siteId: 's1', ok: true }))).toEqual({ port: 'ready', output: { siteId: 's1' } })
    expect(showcaseBuild.resume!({} as any, ev({ ok: false }))).toMatchObject({ port: 'failed' })
    expect(showcaseBuild.resume!({} as any, 'timeout')).toMatchObject({ port: 'failed' })
  })
})
