import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { billSources, income, manualBills, period, spend, storeOptions, storeRows, STORE_A } from './fixtures'

const d = vi.hoisted(() => ({
  getIncome: vi.fn<(...a: any[]) => any>(),
  getSpend: vi.fn<(...a: any[]) => any>(),
  getStoreOptions: vi.fn<(...a: any[]) => any>(),
  getStoreProfit: vi.fn<(...a: any[]) => any>(),
  getBills: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/app/(controller)/controller/billing/_components/profitability/data', () => d)
vi.mock('@controller/app/(controller)/controller/_components/overview/data', () => ({}))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

import {
  AiFeaturesSection,
  AiProvidersSection,
  AiTrendSection,
  BillsSection,
  FlowSection,
  IncomeStreamsSection,
  KpisSection,
  SpendLinesSection,
  SpendMixSection,
  StorePickerSection,
  StoreProfitSection,
  StoreScopeSection,
  WalletCashSection,
} from '@controller/app/(controller)/controller/billing/_components/profitability/sections'

const boom = () => Promise.reject(new Error('db down'))
const COULD_NOT = 'Could not load this'

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  d.getIncome.mockResolvedValue(income)
  d.getSpend.mockResolvedValue(spend)
  d.getStoreOptions.mockResolvedValue(storeOptions)
  d.getStoreProfit.mockResolvedValue(storeRows)
  d.getBills.mockResolvedValue({ sources: billSources, bills: manualBills })
})

const p = { period, tenant: '' }

type Sec = [string, (a: typeof p) => Promise<any>, string]
const SPEND_SECTIONS: Sec[] = [
  ['SpendMixSection', SpendMixSection, 'Where the money goes'],
  ['SpendLinesSection', SpendLinesSection, 'Every expense'],
  ['AiProvidersSection', AiProvidersSection, 'AI providers'],
  ['AiTrendSection', AiTrendSection, 'AI spend by provider'],
  ['AiFeaturesSection', AiFeaturesSection, 'AI spend by feature'],
]

const INCOME_SECTIONS: Sec[] = [
  ['IncomeStreamsSection', IncomeStreamsSection, 'Income by stream'],
  ['WalletCashSection', WalletCashSection, 'Cash and income groups'],
]

describe('KpisSection', () => {
  it('loads income and spend for the period and skips the store list for all stores', async () => {
    render(await KpisSection(p))
    expect(d.getIncome).toHaveBeenCalledWith('2026-11-01', '2026-11-07', '')
    expect(d.getSpend).toHaveBeenCalledWith('2026-11-01', '2026-11-07', '')
    expect(d.getStoreOptions).not.toHaveBeenCalled()
    expect(screen.getByText('Income')).toBeInTheDocument()
    expect(screen.getByText('₹1,25,000')).toBeInTheDocument()
  })

  it('looks up the store name only when a tenant is set', async () => {
    render(await KpisSection({ period, tenant: STORE_A }))
    expect(d.getIncome).toHaveBeenCalledWith('2026-11-01', '2026-11-07', STORE_A)
    expect(d.getStoreOptions).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Income · Halo Audio')).toBeInTheDocument()
  })

  it("passes the store's share of overhead, loaded from the whole-platform split, only when a tenant is set", async () => {
    d.getStoreProfit.mockResolvedValue([{ ...storeRows[0], overhead: 5000 }, { ...storeRows[1], overhead: 900 }])
    render(await KpisSection({ period, tenant: STORE_A }))
    expect(d.getStoreProfit).toHaveBeenCalledWith('2026-11-01', '2026-11-07')
    expect(screen.getByText('₹78,000 after ₹5,000 overhead')).toBeInTheDocument()
  })

  it('does not load the per-store split for all stores', async () => {
    render(await KpisSection(p))
    expect(d.getStoreProfit).not.toHaveBeenCalled()
    expect(screen.getByText('was ₹63,600')).toBeInTheDocument()
  })

  it('shows no overhead when the store is not in the split or the split fails', async () => {
    d.getStoreProfit.mockResolvedValue([{ ...storeRows[1], overhead: 900 }])
    const { unmount } = render(await KpisSection({ period, tenant: STORE_A }))
    expect(screen.queryByText(/overhead/)).toBeNull()
    unmount()
    d.getStoreProfit.mockImplementation(boom)
    render(await KpisSection({ period, tenant: STORE_A }))
    expect(screen.getByText('Income · Halo Audio')).toBeInTheDocument()
    expect(screen.queryByText(/overhead/)).toBeNull()
  })

  it('drops the suffix for a tenant the list does not know', async () => {
    render(await KpisSection({ period, tenant: 'ffffffff-ffff-4fff-8fff-ffffffffffff' }))
    expect(screen.getByText('Income')).toBeInTheDocument()
  })

  it('drops the suffix when the store list fails', async () => {
    d.getStoreOptions.mockImplementation(boom)
    render(await KpisSection({ period, tenant: STORE_A }))
    expect(screen.getByText('Income')).toBeInTheDocument()
  })

  it('marks income, profit, margin and top-ups unavailable when income fails', async () => {
    d.getIncome.mockImplementation(boom)
    render(await KpisSection(p))
    expect(screen.getAllByText('Unavailable right now')).toHaveLength(4)
  })
})

describe('FlowSection', () => {
  it('renders the income against spend card', async () => {
    render(await FlowSection(p))
    expect(screen.getByText('Income vs spend')).toBeInTheDocument()
    expect(screen.queryByText(COULD_NOT)).toBeNull()
  })

  it.each([
    ['income', () => d.getIncome.mockImplementation(boom)],
    ['spend', () => d.getSpend.mockImplementation(boom)],
  ])('shows the error card when %s fails', async (_n, fail) => {
    fail()
    render(await FlowSection(p))
    expect(screen.getByText('Income vs spend')).toBeInTheDocument()
    expect(screen.getByText(COULD_NOT)).toBeInTheDocument()
  })
})

describe.each(INCOME_SECTIONS)('%s', (_n, Section, title) => {
  it('renders its card', async () => {
    render(await Section(p))
    expect(d.getIncome).toHaveBeenCalledWith('2026-11-01', '2026-11-07', '')
    expect(screen.getAllByText(title).length).toBeGreaterThan(0)
    expect(screen.queryByText(COULD_NOT)).toBeNull()
  })

  it('shows the error card when income fails', async () => {
    d.getIncome.mockImplementation(boom)
    render(await Section(p))
    expect(screen.getByText(title)).toBeInTheDocument()
    expect(screen.getByText(COULD_NOT)).toBeInTheDocument()
  })
})

describe.each(SPEND_SECTIONS)('%s', (_n, Section, title) => {
  it('renders its card for the tenant', async () => {
    render(await Section({ period, tenant: STORE_A }))
    expect(d.getSpend).toHaveBeenCalledWith('2026-11-01', '2026-11-07', STORE_A)
    expect(screen.getAllByText(title).length).toBeGreaterThan(0)
    expect(screen.queryByText(COULD_NOT)).toBeNull()
  })

  it('shows the error card when spend fails', async () => {
    d.getSpend.mockImplementation(boom)
    render(await Section(p))
    expect(screen.getByText(title)).toBeInTheDocument()
    expect(screen.getByText(COULD_NOT)).toBeInTheDocument()
  })
})

describe('StoreProfitSection', () => {
  it('loads the per-store rows for the period and renders them', async () => {
    render(await StoreProfitSection({ period }))
    expect(d.getStoreProfit).toHaveBeenCalledWith('2026-11-01', '2026-11-07')
    expect(screen.getByRole('link', { name: 'Halo Audio' })).toBeInTheDocument()
  })

  it('shows the error card when the loader fails', async () => {
    d.getStoreProfit.mockImplementation(boom)
    render(await StoreProfitSection({ period }))
    expect(screen.getByText('Profit by store')).toBeInTheDocument()
    expect(screen.getByText(COULD_NOT)).toBeInTheDocument()
  })
})

describe('StorePickerSection', () => {
  it('passes the selected store to the picker', async () => {
    render(await StorePickerSection({ tenant: STORE_A }))
    expect((screen.getByRole('combobox', { name: 'Store' }) as HTMLInputElement).value).toBe('Halo Audio')
  })

  it('selects nothing for all stores', async () => {
    render(await StorePickerSection({ tenant: '' }))
    expect((screen.getByRole('combobox', { name: 'Store' }) as HTMLInputElement).value).toBe('All stores')
  })

  it('falls back to an empty list when the store list fails', async () => {
    d.getStoreOptions.mockImplementation(boom)
    render(await StorePickerSection({ tenant: STORE_A }))
    expect((screen.getByRole('combobox', { name: 'Store' }) as HTMLInputElement).value).toBe('All stores')
  })
})

describe('StoreScopeSection', () => {
  it('names the store and links back to all stores, its billing and its details', async () => {
    render(await StoreScopeSection({ period, tenant: STORE_A }))
    expect(screen.getByText('Halo Audio')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'All stores' })).toHaveAttribute('href', `/billing/profitability?from=${period.from}&to=${period.to}`)
    expect(screen.getByRole('link', { name: 'Store billing' })).toHaveAttribute('href', `/billing/${STORE_A}`)
    expect(screen.getByRole('link', { name: 'Store details' })).toHaveAttribute('href', `/tenants/${STORE_A}`)
  })

  it('says unknown store when the store list fails or has no such store', async () => {
    d.getStoreOptions.mockImplementation(boom)
    render(await StoreScopeSection({ period, tenant: STORE_A }))
    expect(screen.getByText('an unknown store')).toBeInTheDocument()
  })
})

describe('BillsSection', () => {
  it('loads the bills for the period and renders the Bills card with every bill and store name', async () => {
    render(await BillsSection(p))
    expect(d.getBills).toHaveBeenCalledWith('2026-11-01', '2026-11-07')
    expect(screen.getByText('Bills')).toBeInTheDocument()
    for (const s of billSources) expect(screen.getByText(s.label)).toBeInTheDocument()
    expect(screen.getByText('Sarvam')).toBeInTheDocument()
    expect(screen.getByText('Whole platform')).toBeInTheDocument()
    expect(screen.getByText('Halo Audio')).toBeInTheDocument()
    expect(screen.queryByText(COULD_NOT)).toBeNull()
  })

  it('keeps only the selected store\'s bills', async () => {
    render(await BillsSection({ period, tenant: STORE_A }))
    expect(screen.getByText('shared bills are not split per store')).toBeInTheDocument()
    expect(screen.getByText('Google')).toBeInTheDocument()
    expect(screen.queryByText('Sarvam')).toBeNull()
  })

  it('names a bill\'s store a removed store when the store list fails', async () => {
    d.getStoreOptions.mockImplementation(boom)
    render(await BillsSection(p))
    expect(screen.getByText('a removed store')).toBeInTheDocument()
    expect(screen.queryByText(COULD_NOT)).toBeNull()
  })

  it('shows the error card when the bills fail to load', async () => {
    d.getBills.mockImplementation(boom)
    render(await BillsSection(p))
    expect(screen.getByText('Bills')).toBeInTheDocument()
    expect(screen.getByText(COULD_NOT)).toBeInTheDocument()
  })
})
