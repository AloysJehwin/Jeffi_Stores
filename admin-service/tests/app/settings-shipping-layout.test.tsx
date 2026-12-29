import { describe, it, expect, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import type { ReactElement } from 'react'

vi.mock('@/components/i18n/IntlProvider', () => ({ default: () => null }))

import Layout from '@admin/app/(admin)/admin/settings/shipping/layout'
import { SURFACES } from '@/lib/i18n/surfaces'
import { mergeTrees, nestNamespace, pickNamespaces, type Messages } from '@jeffi/i18n'

// The shared next-intl mock answers from every catalog, so a component test can't see what reaches the browser:
// this reads the texts the segment sends, the admin's client set plus the layout's namespaces.
const dir = path.resolve(__dirname, '../../../infra/shared/i18n/messages/en')
const english = fs
  .readdirSync(dir)
  .filter(f => f.endsWith('.json'))
  .reduce<Messages>((tree, f) => mergeTrees(tree, nestNamespace(f.slice(0, -5), JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))), {})
const node = (tree: Messages, key: string) => key.split('.').reduce<unknown>((n, k) => (n && typeof n === 'object' ? (n as Messages)[k] : undefined), tree)

describe('settings/shipping layout', () => {
  it('sends the zones page its texts', () => {
    const { namespaces } = (Layout({ children: null }) as ReactElement<{ namespaces: string[] }>).props
    const sent = pickNamespaces(english, [...SURFACES.admin.client, ...namespaces])
    expect(node(sent, 'admin.commerce.shippingZones.title')).toBe('Shipping zones')
    expect(node(sent, 'admin.commerce.shippingZones.errors.saveFailed')).toBeTypeOf('string')
    // Without the layout the browser has none of them.
    expect(node(pickNamespaces(english, SURFACES.admin.client), 'admin.commerce.shippingZones')).toBeUndefined()
  })
})
