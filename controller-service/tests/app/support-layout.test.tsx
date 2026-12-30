import { describe, it, expect, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import type { ReactElement } from 'react'

vi.mock('@/components/i18n/IntlProvider', () => ({ default: () => null }))

import Layout from '@controller/app/(controller)/controller/support/layout'
import { SURFACES } from '@/lib/i18n/surfaces'
import { mergeTrees, nestNamespace, pickNamespaces, type Messages } from '@jeffi/i18n'

// The shared next-intl mock answers from every catalog, so a component test can't see what reaches the browser:
// this reads the texts the segment sends, the app's client set plus the layout's namespaces.
const dir = path.resolve(__dirname, '../../../infra/shared/i18n/messages/en')
const english = fs
  .readdirSync(dir)
  .filter(f => f.endsWith('.json'))
  .reduce<Messages>((tree, f) => mergeTrees(tree, nestNamespace(f.slice(0, -5), JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))), {})
const node = (tree: Messages, key: string) => key.split('.').reduce<unknown>((n, k) => (n && typeof n === 'object' ? (n as Messages)[k] : undefined), tree)

describe('controller/support layout', () => {
  it('sends the WhatsApp template form and the reply window their texts', () => {
    const { namespaces } = (Layout({ children: null }) as ReactElement<{ namespaces: string[] }>).props
    const sent = pickNamespaces(english, [...SURFACES.controller.client, ...namespaces])
    expect(node(sent, 'admin.customers.support.templates')).toEqual(node(english, 'admin.customers.support.templates'))
    expect(node(sent, 'admin.customers.support.wa')).toEqual(node(english, 'admin.customers.support.wa'))
    expect(node(sent, 'controller.console.support.title')).toBeTypeOf('string')
    // A layout replaces what the one above it sent.
    expect(node(pickNamespaces(english, SURFACES.controller.client), 'admin.customers.support.templates')).toBeUndefined()
  })
})
