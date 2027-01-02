import { describe, it, expect, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import type { ReactElement } from 'react'

vi.mock('@/components/i18n/IntlProvider', () => ({ default: () => null }))

import Channels from '@admin/app/(admin)/admin/channels/layout'
import Controls from '@admin/app/(admin)/admin/controls/layout'
import Mailer from '@admin/app/(admin)/admin/mailer/layout'
import Orders from '@admin/app/(admin)/admin/orders/layout'
import Suppliers from '@admin/app/(admin)/admin/suppliers/layout'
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

const core = path.resolve(__dirname, '../../../infra/shared/store-core/src')
const fileOf = (base: string) => ['.tsx', '.ts', '/index.tsx', '/index.ts'].map(e => base + e).find(f => fs.existsSync(f))

/** Every text a component and all it imports from store-core asks for by name: t('a.b') of a useTranslations('ns'). */
function textsAskedFrom(entry: string) {
  const found: { file: string; key: string }[] = []
  const seen = new Set<string>()
  const todo = [path.join(core, entry)]
  for (let file = todo.pop(); file; file = todo.pop()) {
    if (seen.has(file)) continue
    seen.add(file)
    const source = fs.readFileSync(file, 'utf8')
    for (const [, type, from, lazy] of source.matchAll(/(?:^|\n)(?:import|export)\s+(type\s)?[^;'"]*?from\s+'([^']+)'|import\('([^']+)'\)/g)) {
      const spec = from ?? lazy
      const base = spec.startsWith('@/') ? path.join(core, spec.slice(2)) : spec.startsWith('.') ? path.resolve(path.dirname(file), spec) : null
      const next = !type && base ? fileOf(base) : undefined
      if (next) todo.push(next)
    }
    const names = new Map<string, string[]>()
    for (const [, name, ns] of source.matchAll(/const (\w+) = useTranslations\('([\w.]+)'\)/g)) names.set(name, [...(names.get(name) ?? []), ns])
    for (const [name, spaces] of names)
      for (const [, key] of source.matchAll(new RegExp(`(?<![\\w.$])${name}(?:\\.rich)?\\('([\\w.]+)'`, 'g'))) {
        const full = spaces.map(ns => `${ns}.${key}`).filter(k => node(english, k) !== undefined)
        for (const k of full) found.push({ file: path.basename(file), key: k })
      }
  }
  return found
}

describe('page texts from the segment layouts', () => {
  it.each([
    ['channels: the console of a channel without pages of its own', Channels, 'admin.marketing.marketplace.console'],
    ['controls: the package types of the bulk change', Controls, 'admin.commerce.productForm.packageTypes'],
    ['mailer: its loading screen', Mailer, 'admin.marketing.messaging'],
    ['orders: the promise of a fast delivery', Orders, 'checkout.speed'],
    ['orders: who sent a marketplace order back', Orders, 'admin.marketing.marketplace.returns.badges'],
    ['suppliers: the bar over picked products', Suppliers, 'admin.marketing.channelProducts.pick'],
  ])('%s', (_name, Layout, group) => {
    expect(node(english, group)).toBeTypeOf('object')
    expect(node(sent(Layout as Segment), group)).toEqual(node(english, group))
    expect(node(pickNamespaces(english, SURFACES.admin.client), group)).toBeUndefined()
  })

  it("what the panel's frame opens on every page (product window, scan pop-up, new task) finds all its texts there", () => {
    const shell = pickNamespaces(english, SURFACES.admin.client)
    const asked = textsAskedFrom('components/admin/AdminShell.tsx')
    const files = new Set(asked.map(a => a.file))
    for (const file of ['ProductPreviewDialog.tsx', 'SellingUnits.tsx', 'useUnitWords.ts', 'ScanActionPopup.tsx', 'CreateIssueDialog.tsx']) expect(files).toContain(file)
    // Status names are drawn on the task pages only, which send them themselves.
    const missing = asked.filter(a => node(shell, a.key) === undefined && !a.key.startsWith('admin.tasks.status'))
    expect(missing).toEqual([])
  })
})
