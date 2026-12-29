import { describe, it, expect, vi, beforeEach } from 'vitest'

// A step hung under an agent as its tool: it runs as the call it is used on, and a send that was held back or refused is
// never told to the model as done.
const h = vi.hoisted(() => ({ execute: vi.fn(), runLog: vi.fn(async () => {}), call: null as Record<string, unknown> | null, node: null as any }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: async (sql: string) => ({ rows: sql.includes('workflow_runs') ? [{ id: 'r1', subject_type: 'contact', subject_id: 'c1' }] : h.call ? [h.call] : [] }) }) }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ toRun: (r: unknown) => r }))
vi.mock('@controller/lib/outreach/workflows/engine/execute', () => ({ execute: (...a: unknown[]) => h.execute(...a) }))
vi.mock('@controller/lib/outreach/workflows/engine/state', () => ({
  NO_CONTACT: {},
  freshContact: async (id: string) => ({ id, phone: '+919876543210' }),
  load: async () => ({ nodes: new Map([[h.node.id, h.node]]) }),
  nodeContext: async (run: unknown, _l: unknown, node: unknown, contact: unknown, now: Date, signal: AbortSignal, scope: unknown) => ({ run, node, contact, now, signal, scope }),
  runLog: (...a: unknown[]) => h.runLog(...(a as [])),
}))

import { TOOL_ARGS_KEY } from '@controller/lib/outreach/workflows/expr'
import { runNodeTool } from '@controller/lib/outreach/workflows/node-tool'
import { nodeToolSpec } from '@controller/lib/outreach/workflows/node-tool-spec'

const WHATSAPP = { id: 't1', type: 'whatsapp', label: 'Send the address', config: { operation: 'send_message', messageType: 'text', text: "{{= $fromAI('text', 'the message') }}" } }
const run = () => runNodeTool({ runId: 'r1', nodeId: 't1', args: { text: 'Hi', to: '+911111111111' }, callId: 'call1' })

beforeEach(() => {
  vi.clearAllMocks()
  h.node = WHATSAPP
  h.call = { id: 'call1', ended_at: null }
  h.execute.mockResolvedValue({ kind: 'next', port: 'out', output: { ok: true, sent: true } })
})

describe('runNodeTool', () => {
  it('runs the step as the live call, with only the fields left to the model', async () => {
    expect(await run()).toEqual({ ok: true, output: { ok: true, sent: true }, text: '{"ok":true,"sent":true}' })
    expect(h.execute.mock.calls[0][0]).toMatchObject({ liveCall: { id: 'call1' }, contact: { id: 'c1' }, scope: { [TOOL_ARGS_KEY]: { text: 'Hi' } } })
    expect(h.execute.mock.calls[0][0].scope[TOOL_ARGS_KEY]).not.toHaveProperty('to')
  })

  it('takes a field the model put inside an object, as the built-in tool has it, and nothing else from there', async () => {
    h.node = {
      id: 't1',
      type: 'contacts',
      config: { operation: 'update', toolName: 'addDetails', siteDetails: { phone: "{{= $fromAI('phone', '', 'string', '') }}", hours: "{{= $fromAI('hours', '', 'string', '') }}", useCalledNumber: "{{= $fromAI('use_called_number', '', 'boolean', false) }}" } },
    }
    const given = async (args: unknown) => {
      await runNodeTool({ runId: 'r1', nodeId: 't1', args })
      return h.execute.mock.lastCall![0].scope[TOOL_ARGS_KEY]
    }
    expect(await given({ contact: { use_called_number: true, opted_out: true } })).toEqual({ use_called_number: true })
    expect(await given({ hours: '9 to 9', contact: { hours: 'closed', phone: '98400 12345' } })).toEqual({ hours: '9 to 9', phone: '98400 12345' })
    expect(await given({ hours: { phone: '98400 12345' } })).toEqual({ hours: { phone: '98400 12345' } })
    expect(await given([{ hours: '9 to 9' }])).toEqual({})
  })

  it('a call that has ended is not a live one', async () => {
    h.call = { id: 'call1', ended_at: '2026-12-24T06:00:00.000Z' }
    await run()
    expect(h.execute.mock.calls[0][0].liveCall).toBeUndefined()
  })

  it.each([
    [{ kind: 'delay', until: '', blocked: true, reason: 'taken_over' }, 'taken_over'],
    [{ kind: 'delay', until: '', blocked: true, reason: 'program_disabled' }, 'program_disabled'],
    [{ kind: 'end', outcome: 'opted_out' }, 'opted_out'],
    [{ kind: 'end', outcome: 'handed_off' }, 'handed_off'],
    [{ kind: 'fail', error: 'invalid_operation' }, 'invalid_operation'],
    [{ kind: 'next', port: 'error', output: { ok: false, error: 'window_closed' } }, 'window_closed'],
    [{ kind: 'wait', wait: { event: 'whatsapp.reply', match: {}, timeoutAt: null } }, 'not_a_tool: this node waits'],
    [{ kind: 'delay', until: '' }, 'not_a_tool: this node waits'],
  ])('%o is told as the error %s, never as sent', async (result, error) => {
    h.execute.mockResolvedValue(result)
    expect(await run()).toMatchObject({ ok: false, error })
    expect(h.runLog).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ level: 'warn', message: `Tool sendTheAddress failed: ${error}` }))
  })
})

describe('what the agent is told a Showcase create step does', () => {
  const told = (config: Record<string, unknown>) => nodeToolSpec({ id: 'n', type: 'showcase', config: { resource: 'site', operation: 'create', ...config }, position: { x: 0, y: 0 } })?.description

  it('says that it sends the preview link once the step is set to, and never "sends nothing" then', () => {
    const sends = told({ options: { sendPreviewLink: true, startDesign: false } })
    expect(sends).toContain('sends them the preview link on WhatsApp')
    expect(sends).not.toContain('sends nothing')
    expect(told({ options: {} })).toContain('sends nothing')
    expect(told({ options: { sendPreviewLink: true }, toolDescription: 'Our own words.' })).toBe('Our own words.')
    expect(told({ operation: 'get', options: { sendPreviewLink: true } })).not.toContain('sends them the preview link')
  })
})

describe('what the agent is told an account email step does', () => {
  const told = (config: Record<string, unknown>) => nodeToolSpec({ id: 'n', type: 'contacts', config: { operation: 'update', ...config }, position: { x: 0, y: 0 } })?.description
  const email = "{{= $fromAI('email', 'The email address they want their account under', 'string') }}"

  it('saves an email they give by themselves and never asks for one', () => {
    expect(told({ accountEmail: email })).toContain('never ask for an email')
  })

  it('leaves a step that saves more than the email, and the step\'s own words, as they are', () => {
    expect(told({ accountEmail: email, city: "{{= $fromAI('city', 'Their city', 'string') }}" })).not.toContain('never ask for an email')
    expect(told({ accountEmail: email, toolDescription: 'Links their email.' })).toBe('Links their email.')
  })
})

describe('which steps take their yes to WhatsApp along on a call', () => {
  const consent = (type: string, config: Record<string, unknown>) => nodeToolSpec({ id: 'n', type, config, position: { x: 0, y: 0 } })?.consent

  it('a template, and what sends a Showcase link; not a message inside the 24 hours, and not a read', () => {
    expect(consent('whatsapp', { operation: 'send_template', template: 'details_needed' })).toBe(true)
    expect(consent('whatsapp', WHATSAPP.config)).toBeUndefined()
    expect(consent('showcase', { resource: 'site', operation: 'create', options: { sendPreviewLink: true } })).toBe(true)
    expect(consent('showcase', { resource: 'site', operation: 'create', options: {} })).toBeUndefined()
    expect(consent('showcase', { resource: 'site', operation: 'publish' })).toBe(true)
  })
})
