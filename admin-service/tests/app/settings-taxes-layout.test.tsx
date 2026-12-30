import { describe, it, expect, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import type { ReactElement } from 'react'

vi.mock('@/components/i18n/IntlProvider', () => ({ default: () => null }))

import Layout from '@admin/app/(admin)/admin/settings/taxes/layout'
import { SURFACES } from '@/lib/i18n/surfaces'
import { nestNamespace, pickNamespaces, type Messages } from '@jeffi/i18n'

const file = path.resolve(__dirname, '../../../infra/shared/i18n/messages/en/admin.commerce.json')
const english = nestNamespace('admin.commerce', JSON.parse(fs.readFileSync(file, 'utf8')))
const node = (tree: Messages, key: string) => key.split('.').reduce<unknown>((n, k) => (n && typeof n === 'object' ? (n as Messages)[k] : undefined), tree)

describe('settings/taxes layout', () => {
  it('sends the taxes page its texts', () => {
    const { namespaces } = (Layout({ children: null }) as ReactElement<{ namespaces: string[] }>).props
    expect(node(pickNamespaces(english, [...SURFACES.admin.client, ...namespaces]), 'admin.commerce.taxes.title')).toBe('Taxes')
    expect(node(pickNamespaces(english, SURFACES.admin.client), 'admin.commerce.taxes')).toBeUndefined()
  })
})
