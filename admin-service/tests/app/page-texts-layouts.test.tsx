import { describe, it, expect, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import type { ReactElement } from 'react'

vi.mock('@/components/i18n/IntlProvider', () => ({ default: () => null }))

import Channels from '@admin/app/(admin)/admin/channels/layout'
import Controls from '@admin/app/(admin)/admin/controls/layout'
import Mailer from '@admin/app/(admin)/admin/mailer/layout'
import Orders from '@admin/app/(admin)/admin/orders/layout'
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

type Segment = (props: { children: null }) => unknown
const sent = (Layout: Segment) => pickNamespaces(english, [...SURFACES.admin.client, ...(Layout({ children: null }) as ReactElement<{ namespaces: string[] }>).props.namespaces])

describe('page texts from the segment layouts', () => {
  it.each([
    ['channels: the console of a channel without pages of its own', Channels, 'admin.marketing.marketplace.console'],
    ['controls: the package types of the bulk change', Controls, 'admin.commerce.productForm.packageTypes'],
    ['mailer: its loading screen', Mailer, 'admin.marketing.messaging'],
    ['orders: the promise of a fast delivery', Orders, 'checkout.speed'],
  ])('%s', (_name, Layout, group) => {
    expect(node(english, group)).toBeTypeOf('object')
    expect(node(sent(Layout as Segment), group)).toEqual(node(english, group))
    expect(node(pickNamespaces(english, SURFACES.admin.client), group)).toBeUndefined()
  })

  it("the product quick view opens on every page, so the app's client set has all its texts", () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../../../infra/shared/store-core/src/components/admin/product-preview/ProductPreviewDialog.tsx'), 'utf8')
    const keys = [...source.matchAll(/\bt\('([\w.]+)'/g)].map(m => `admin.commerce.${m[1]}`)
    expect(keys.length).toBeGreaterThan(20)
    const shell = pickNamespaces(english, SURFACES.admin.client)
    expect(keys.filter(key => node(shell, key) === undefined)).toEqual([])
  })
})
