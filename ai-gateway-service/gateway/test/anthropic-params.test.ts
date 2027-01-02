import { describe, expect, it } from 'vitest'
import { buildParams } from '../src/providers/anthropic'
import { plainChat } from '../src/providers/plain'
import type { AiChatRequest, AiToolDef } from '../../sdk/types'

const tool = (name: string, deferred?: boolean): AiToolDef => ({ type: 'function', function: { name, description: name, parameters: {} }, ...(deferred ? { deferred } : {}) })
const marks = (v: unknown) => JSON.stringify(v).split('"cache_control"').length - 1

describe('Claude request', () => {
  it('marks a single question at its system prompt only', () => {
    const p = buildParams({ messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'q' }] })
    expect(p.cache_control).toBeUndefined()
    expect(p.system).toEqual([{ type: 'text', text: 's', cache_control: { type: 'ephemeral' } }])
    expect(marks(p)).toBe(1)
  })

  it('leaves deferred tools unmarked and loads them by reference', () => {
    const req: AiChatRequest = {
      messages: [
        { role: 'system', content: 'every store' },
        { role: 'system', content: 'this store' },
        { role: 'user', content: 'cancel it' },
        { role: 'assistant', content: '', tool_calls: [{ id: 't1', function: { name: 'find_tools', arguments: { names: ['cancel'] } } }] },
        { role: 'tool', tool_call_id: 't1', content: 'Loaded: cancel', toolReferences: ['cancel', 'gone'] },
        { role: 'user', content: 'do it\n\nthe page', stableChars: 5 },
      ],
      tools: [tool('find_tools'), tool('cancel', true)],
    }
    const p = buildParams(req)
    expect(p.tools).toMatchObject([{ name: 'find_tools' }, { name: 'cancel', defer_loading: true }])
    expect(marks(p.tools)).toBe(0)
    expect((p.messages[2].content as any[])[0]).toEqual({ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'tool_reference', tool_name: 'cancel' }] })
    expect((p.messages[2].content as any[]).slice(1)).toEqual([{ type: 'text', text: 'do it', cache_control: { type: 'ephemeral' } }, { type: 'text', text: '\n\nthe page' }])
    // Both system parts, the message, the conversation: four, the most Claude takes.
    expect(marks(p)).toBe(4)
  })

  it('marks the last described tool while there is room', () => {
    const p = buildParams({ messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'q' }], tools: [tool('a'), tool('b'), tool('c', true)] })
    expect((p.tools as any[]).map(t => !!t.cache_control)).toEqual([false, true, false])
    expect(marks(p)).toBe(3)
  })
})

describe('plainChat', () => {
  it('keeps the described tools and drops what only Claude reads', () => {
    const r = plainChat({ messages: [{ role: 'user', content: 'x', stableChars: 1 }, { role: 'tool', content: 'y', toolReferences: ['b'] }], tools: [tool('a'), tool('b', true)] })
    expect(r.messages).toEqual([{ role: 'user', content: 'x' }, { role: 'tool', content: 'y' }])
    expect(r.tools).toEqual([tool('a')])
  })
})
