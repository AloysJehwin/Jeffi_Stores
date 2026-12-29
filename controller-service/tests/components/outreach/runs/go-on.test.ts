import { describe, expect, it } from 'vitest'

import { ALREADY_CALLED, goOnStep, reachesThem } from '@controller/components/outreach/runs/go-on'

const node = (id: string, type: string) => ({ id, type, label: id, config: {}, position: { x: 0, y: 0 } })
const graph = {
  nodes: [node('t', 'trigger.manual'), node('call', 'phone_call'), node('wait', 'flow.wait'), node('hello', 'whatsapp.text'), node('fork', 'flow.parallel')],
  edges: [
    { id: 'e1', from: 't', fromPort: 'out', to: 'call' },
    { id: 'e2', from: 'call', fromPort: 'ended', to: 'wait' },
    { id: 'e3', from: 'call', fromPort: 'no_answer', to: 'hello' },
    { id: 'e4', from: 'wait', fromPort: 'out', to: 'hello' },
    { id: 'e5', from: 'call', fromPort: 'ended', to: 'agent', kind: 'agent' as const },
  ],
}
const step = (node_id: string, status: string, port: string | null) => ({ node_id, status, port }) as any

describe('goOnStep', () => {
  it('is the step after the last one the run finished, by the exit it took', () => {
    expect(goOnStep({ status: 'cancelled' }, [step('t', 'ok', 'out'), step('call', 'ok', 'ended'), step('wait', 'waiting', null)], graph)?.id).toBe('wait')
    expect(goOnStep({ status: 'failed' }, [step('t', 'ok', 'out'), step('call', 'ok', 'no_answer'), step('hello', 'error', null)], graph)?.id).toBe('hello')
    // A wait that resumed has finished; a disabled step passed over counts as passed.
    expect(goOnStep({ status: 'cancelled' }, [step('t', 'ok', 'out'), step('call', 'ok', 'ended'), step('wait', 'waiting', null), step('wait', 'ok', 'out')], graph)?.id).toBe('hello')
    expect(goOnStep({ status: 'failed' }, [step('t', 'ok', 'out'), step('call', 'skipped', 'ended')], graph)?.id).toBe('wait')
  })

  it('is nothing once the run completed, before any step finished, or where no step follows', () => {
    expect(goOnStep({ status: 'completed' }, [step('t', 'ok', 'out'), step('call', 'ok', 'ended')], graph)).toBeNull()
    expect(goOnStep({ status: 'failed' }, [step('t', 'error', null)], graph)).toBeNull()
    expect(goOnStep({ status: 'failed' }, [step('t', 'ok', 'out'), step('call', 'ok', 'voicemail')], graph)).toBeNull()
    expect(goOnStep({ status: 'failed' }, [step('fork', 'ok', null)], graph)).toBeNull()
    expect(goOnStep({ status: 'failed' }, [step('t', 'ok', 'out')], null)).toBeNull()
  })
})

describe('reachesThem', () => {
  it('holds for a step that calls or messages them, and not for one that only waits or works', () => {
    for (const t of ['phone_call', 'call.place', 'call_flow', 'whatsapp.text', 'whatsapp', 'sms.template', 'sms', 'email.send', 'send_email', 'link.send', 'showcase', 'store.payment_link']) expect(reachesThem(t), t).toBe(true)
    for (const t of ['flow.wait', 'delay', 'trigger.manual', 'end']) expect(reachesThem(t), t).toBe(false)
  })
})

it('names the refusal the re-run route answers with its own code', () => expect(ALREADY_CALLED).toBe('already_called'))
