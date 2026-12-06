import { describe, it, expect } from 'vitest'
import { renderTemplate, resolvePath, templatePaths } from '@controller/lib/outreach/workflows/template'

const scope = { input: { business_name: 'Sri Ganesh', rating: 4.6 }, json: { answered: true }, recipient: { phone: '+919000000012' }, contact: { business_name: 'Sharma Sweets', city: null }, trigger: { data: { order: 'JS-1', items: ['a', 'b'] } }, vars: { n: 3 }, nodes: { reply: { text: 'yes please' } } }

describe('resolvePath', () => {
  it('walks objects and arrays', () => {
    expect(resolvePath(scope, 'contact.business_name')).toBe('Sharma Sweets')
    expect(resolvePath(scope, 'trigger.data.items.1')).toBe('b')
  })
  it('gives undefined for anything missing or not own', () => {
    expect(resolvePath(scope, 'contact.nope')).toBeUndefined()
    expect(resolvePath(scope, 'contact.business_name.length')).toBeUndefined()
    expect(resolvePath(scope, 'trigger.data.items.x')).toBeUndefined()
    expect(resolvePath(scope, 'contact.constructor')).toBeUndefined()
    expect(resolvePath(scope, '__proto__.polluted')).toBeUndefined()
  })
})

describe('renderTemplate', () => {
  it('renders tokens, with or without spaces', () => {
    expect(renderTemplate('Hi {{contact.business_name}}, order {{ trigger.data.order }}', scope)).toBe('Hi Sharma Sweets, order JS-1')
  })
  it('turns a missing or null path into an empty string and stringifies the rest', () => {
    expect(renderTemplate('[{{contact.city}}][{{contact.zip}}][{{vars.n}}]', scope)).toBe('[][][3]')
    expect(renderTemplate('{{trigger.data.items}}', scope)).toBe('["a","b"]')
  })
  it('renders deeply through objects and arrays and leaves other values alone', () => {
    expect(renderTemplate({ a: ['{{nodes.reply.text}}', 5, true], b: { c: '{{vars.n}}' }, d: null }, scope)).toEqual({ a: ['yes please', 5, true], b: { c: '3' }, d: null })
  })
  it('never evaluates code', () => {
    expect(renderTemplate('{{ 1 + 1 }} {{constructor.constructor("return 1")()}}', scope)).toBe('{{ 1 + 1 }} {{constructor.constructor("return 1")()}}')
  })
  it('lists the paths a value uses', () => {
    expect([...templatePaths({ a: '{{contact.city}} {{trigger.data.order}}', b: ['{{vars.n}}'] })].sort()).toEqual(['contact.city', 'trigger.data.order', 'vars.n'])
  })
})

describe('input, json and recipient', () => {
  it('resolve like any scope name', () => {
    expect(resolvePath(scope, 'input.business_name')).toBe('Sri Ganesh')
    expect(renderTemplate('{{input.business_name}} {{input.rating}} {{json.answered}} {{recipient.phone}}', scope)).toBe('Sri Ganesh 4.6 true +919000000012')
    expect([...templatePaths({ a: '{{input.rating}} {{json.answered}}' })].sort()).toEqual(['input.rating', 'json.answered'])
  })
})
