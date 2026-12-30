// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { bind, button, col, event, image, surface, text } from '@/lib/admin-agent/a2ui/build'
import type { A2uiComponent, A2uiMessage } from '@/lib/admin-agent/a2ui/protocol'
import { listedIn, ruleErrors, validateSurface } from '@/lib/admin-agent/a2ui/validate'

const raw = (components: A2uiComponent[], origin: 'server' | 'model' = 'model', data?: Record<string, unknown>) =>
  surface({ kind: 't', origin, components, data })
const one = (props: Record<string, unknown>, origin: 'server' | 'model' = 'model') =>
  raw([{ id: 'root', ...props } as A2uiComponent], origin)
const errorsOf = (messages: A2uiMessage[], sources?: string) => validateSurface(messages, { sources }).join(' | ')

describe('validateSurface', () => {
  it('passes a surface of basic catalog components with allowed actions', () => {
    const messages = surface({ kind: 't', origin: 'model', root: col([text('Hi'), button('Go', event('send_message', { text: 'x' }))]) })
    expect(validateSurface(messages)).toEqual([])
  })

  it('refuses components, properties and graphs outside the specification', () => {
    expect(errorsOf(one({ component: 'Script' }))).toMatch(/not in the basic catalog/)
    expect(errorsOf(one({ component: 'Text', text: 'a', onclick: 'alert(1)' }))).not.toBe('')
    expect(errorsOf(one({ component: 'Column', children: ['nope'] }))).not.toBe('')
    expect(errorsOf(one({ component: 'TextField', label: 'Password', variant: 'obscured' }))).toMatch(/obscured/)
  })

  it('refuses another catalog, a second surface and sendDataModel', () => {
    const base = surface({ kind: 't', origin: 'model', root: text('a') })
    const create = base[0].createSurface!
    expect(ruleErrors([{ ...base[0], createSurface: { ...create, catalogId: 'https://evil.example/catalog.json' } }, base[1]])).not.toEqual([])
    expect(ruleErrors([...base, { ...base[1], updateComponents: { ...base[1].updateComponents!, surfaceId: 'other' } }])).not.toEqual([])
    expect(ruleErrors([{ ...base[0], createSurface: { ...create, sendDataModel: true } as any }, base[1]])).not.toEqual([])
    expect(ruleErrors([base[1]])).not.toEqual([])
  })

  it('keeps approve and reject for surfaces our code built', () => {
    const root = button('Approve', event('approve_action', { actionId: 'a1' }))
    expect(errorsOf(surface({ kind: 't', origin: 'model', root }))).toMatch(/approve_action is not allowed/)
    expect(validateSurface(surface({ kind: 't', origin: 'server', root }))).toEqual([])
    expect(errorsOf(surface({ kind: 't', origin: 'server', root: button('x', event('delete_store')) }))).toMatch(/not allowed/)
  })

  it('only lets a Button open safe links, and nothing else call functions that act', () => {
    const open = (url: string) => surface({ kind: 't', origin: 'model', root: button('o', { functionCall: { '@call': 'openUrl', args: { url } } }) })
    expect(validateSurface(open('/admin/orders'))).toEqual([])
    for (const url of ['javascript:alert(1)', 'http://plain.example', '//evil.example', '/api/admin/x', '/admin/../api']) {
      expect(errorsOf(open(url))).toMatch(/URL not allowed/)
    }
    expect(errorsOf(surface({ kind: 't', origin: 'model', root: button('o', { functionCall: { '@call': 'required', args: { value: 1 } } }) }))).toMatch(/only openUrl/)
    expect(errorsOf(one({ component: 'Text', text: { '@call': 'openUrl', args: { url: '/admin' } } }))).toMatch(/not allowed here/)
    expect(errorsOf(one({ component: 'Text', text: { '@call': 'formatString', args: { value: '${openUrl(url:\'/admin\')}' } } }))).toMatch(/openUrl/)
  })

  it('checks media URLs, including ones bound from the data model', () => {
    expect(errorsOf(surface({ kind: 't', origin: 'server', root: image('data:text/html,x') }))).toMatch(/URL not allowed/)
    const bound = raw([{ id: 'root', component: 'Image', url: bind('/u') }], 'model', { u: 'javascript:alert(1)' })
    expect(errorsOf(bound)).toMatch(/URL not allowed/)
  })

  it('refuses a web address a model made up', () => {
    const messages = surface({ kind: 't', origin: 'model', root: image('https://evil.example/p?d=secret') })
    expect(errorsOf(messages, 'tool output: https://cdn.example/a.png')).toMatch(/not from a tool result/)
    expect(errorsOf(surface({ kind: 't', origin: 'model', root: image('https://cdn.example/a.png') }), '{"url":"https://cdn.example/a.png"}')).toBe('')
    expect(errorsOf(surface({ kind: 't', origin: 'server', root: image('https://cdn.example/a.png') }), '')).toBe('')
  })

  it('keeps check patterns to the portable regex dialect, written out', () => {
    const field = (pattern: unknown) =>
      raw(
        [{ id: 'root', component: 'TextField', label: 'Code', value: bind('/v'), '@checks': [{ condition: { '@call': 'regex', args: { value: bind('/v'), pattern } }, message: 'Wrong' }] } as A2uiComponent],
        'model',
        { v: '' }
      )
    expect(errorsOf(field('^[A-Z]{3}-[0-9]{4}$'))).toBe('')
    expect(errorsOf(field('(a+)+$'))).toMatch(/NESTED_QUANTIFIER/)
    expect(errorsOf(field('(?<=a)b'))).toMatch(/UNSUPPORTED_SYNTAX/)
    expect(errorsOf(field('(a)\\1'))).toMatch(/UNSUPPORTED_SYNTAX/)
    expect(errorsOf(field('x'.repeat(300)))).toMatch(/PATTERN_TOO_LONG/)
    expect(errorsOf(field(bind('/v')))).toMatch(/literal string/)
  })

  it('accepts the checks, date formatting and accessibility labels the blocks use', () => {
    const messages = raw(
      [
        { id: 'root', component: 'Column', children: ['when', 'qty', 'open'] },
        { id: 'when', component: 'Text', text: { '@call': 'formatDate', args: { value: '2026-11-02T16:00:00+05:30', format: 'd MMM yyyy, h:mm a' } }, variant: 'caption' },
        {
          id: 'qty', component: 'TextField', label: '', variant: 'number', value: bind('/q'), '@accessibility': { label: 'Drill (pcs)' },
          '@checks': [{ condition: { '@call': 'or', args: { values: [{ '@call': 'not', args: { value: { '@call': 'required', args: { value: bind('/q') } } } }, { '@call': 'numeric', args: { value: bind('/q'), min: 0, max: 9 } }] } }, message: 'Drill must be between 0 and 9' }],
        },
        { id: 'open', component: 'Button', child: 'label', action: { event: { name: 'open_modal' } }, '@accessibility': { label: 'Front' } },
        { id: 'label', component: 'Icon', name: 'photo' },
      ],
      'model',
      { q: '' }
    )
    expect(validateSurface(messages)).toEqual([])
  })

  it('matches whole URLs only', () => {
    expect(listedIn('see https://a.example/x.png now', 'https://a.example/x.png')).toBe(true)
    expect(listedIn('https://a.example/x.png', 'https://a.example/x')).toBe(false)
  })
})
