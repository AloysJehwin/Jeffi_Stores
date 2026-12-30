import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import HomeFeedEditor from '@/components/admin/homepage/editors/HomeFeedEditor'
import type { EditorProps } from '@/components/admin/homepage/editors/fields'
import { choose, commit, group, input, renderEditor, P1, P2 } from './editor-kit'

let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
beforeEach(() => {
  region = undefined
})

const options = { topCategories: [{ value: P1, label: 'Tools' }, { value: P2, label: 'Paint' }] } as EditorProps['options']
const open = (config: Record<string, unknown> = {}, extra: Partial<EditorProps> = {}) => renderEditor(HomeFeedEditor, 'home_feed', { id: 'home_feed', config }, { options, ...extra })
const saved = (onSave: ReturnType<typeof open>['onSave']) => onSave.mock.calls.at(-1)![1]

describe('HomeFeedEditor', () => {
  it('lists every row in order, and saves a move and a switch-off', () => {
    const { onSave } = open()
    const names = screen.getAllByRole('listitem').map(li => within(li).getByRole('switch').getAttribute('aria-label'))
    expect(names).toHaveLength(11)
    expect(names.slice(0, 2)).toEqual(['Best sellers', 'Newest in a category'])

    fireEvent.click(screen.getByRole('button', { name: 'Move Best sellers down' }))
    expect(saved(onSave).config.order.slice(0, 2)).toEqual(['category', 'best'])
    fireEvent.click(screen.getByRole('switch', { name: 'Brands' }))
    expect(saved(onSave).config.off).toEqual(['brands'])
  })

  it('says so when every row is off, and hides what only those rows use', () => {
    open({ off: ['best', 'category', 'recent', 'deals', 'tiles', 'new', 'picks', 'because', 'price', 'brands', 'rated'] })
    expect(screen.getByText(/Every row is switched off/)).toBeInTheDocument()
    expect(screen.queryByText('Price limits')).toBeNull()
    expect(screen.queryByText('Tools')).toBeNull()
  })

  it('saves picked categories in the order ticked, and cleaned price limits', () => {
    const { onSave } = open({ categoryIds: [P2] })
    fireEvent.click(screen.getByRole('checkbox', { name: /Tools/ }))
    expect(saved(onSave).config.categoryIds).toEqual([P2, P1])
    commit(input('Price limits'), '₹999, 199, 199, abc')
    expect(saved(onSave).config.bands).toEqual([199, 999])
  })

  it('asks a store abroad for the price limits in its own currency', () => {
    const { unmount } = open()
    expect(screen.getByText(/^Amounts in rupees/)).toBeInTheDocument()
    unmount()
    region = GERMANY
    open()
    expect(screen.getByText(/^Amounts in EUR/)).toBeInTheDocument()
    expect(screen.queryByText(/rupees/)).toBeNull()
  })

  it('saves how rows rotate and load, held to their limits', () => {
    const { onSave } = open()
    choose('Order of the products', 'New mix every day')
    expect(saved(onSave).config.productOrder).toBe('daily')
    commit(input('Products per row'), '90')
    expect(saved(onSave).config.rowSize).toBe(20)
    expect(input('Products per row')).toHaveValue(20)
    fireEvent.click(within(group('Show sold-out products').parentElement!).getByRole('switch'))
    expect(saved(onSave).config.soldOut).toBe(true)
  })

  it('asks how many loads come before the button only when there is one', () => {
    const { unmount } = open()
    expect(screen.getByText('Loads before the button')).toBeInTheDocument()
    unmount()
    open({ loading: 'auto', browseAll: false })
    expect(screen.queryByText('Loads before the button')).toBeNull()
    expect(screen.queryByText('Button label')).toBeNull()
  })

  it('is read-only without write access', () => {
    open({}, { canWrite: false })
    for (const el of screen.getAllByRole('switch')) expect(el).toBeDisabled()
  })
})
