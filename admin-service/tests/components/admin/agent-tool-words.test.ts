// @vitest-environment node
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import words from '../../../../infra/shared/i18n/messages/en/admin.customers.json'

// The page looks its tools' words up by name, which the i18n check cannot follow.
describe('assistant tools on /admin/agent', () => {
  it('all have a label and a description', () => {
    const page = readFileSync(fileURLToPath(new URL('../../../src/app/(admin)/admin/agent/page.tsx', import.meta.url)), 'utf8')
    const tools = [...page.matchAll(/name: '([a-z0-9_]+)'/g)].map(m => m[1])
    const known: Record<string, { label?: string; description?: string }> = words.agent.tool
    expect(tools.length).toBeGreaterThan(50)
    expect(tools.filter(name => !known[name]?.label || !known[name]?.description)).toEqual([])
  })
})
