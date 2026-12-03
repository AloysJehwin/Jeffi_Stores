import { describe, it, expect, vi } from 'vitest'
import { screen, fireEvent } from '@testing-library/react'
import AjioReportImport from '@/components/admin/marketplace/AjioReportImport'
import AjioStockFile from '@/components/admin/marketplace/AjioStockFile'
import { renderAs, res, routeFetch, callsTo } from './marketplace-kit'

// AJIO has no seller API: reports come in as uploads and stock goes out as a filled file.
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast }), useToast: () => ({ showToast }) }))

const REPORTS = /\/api\/admin\/ajio\/reports/

describe('AjioReportImport', () => {
  it('previews a report, then imports it', async () => {
    const f = routeFetch([
      [
        REPORTS,
        (_url: string, init?: RequestInit) =>
          (init?.body as FormData).get('commit')
            ? res({ imported: 2, unchanged: 0, pending: 0, failed: 0, skipped: 0, error: null, errors: [] })
            : res({ fields: [], headers: [], mapping: {}, problems: [], rows: 2, samples: {}, ready: 2, skipped: 0, errors: [] }),
      ],
    ])
    renderAs(<AjioReportImport />)
    fireEvent.change(screen.getByLabelText('AJIO report file'), { target: { files: [new File(['a'], 'orders.csv')] } })
    fireEvent.click(await screen.findByRole('button', { name: 'Import 2 record(s)' }))
    expect(await screen.findByText('Imported 2.')).toBeInTheDocument()
    expect(callsTo(f, REPORTS)).toHaveLength(2)
  })

  it('shows read-only staff no upload', () => {
    renderAs(<AjioReportImport />, 'reader')
    expect(screen.queryByLabelText('AJIO report file')).toBeNull()
    expect(screen.getByText('Importing needs AJIO write access.')).toBeInTheDocument()
  })
})

describe('AjioStockFile', () => {
  it('previews the inventory file and offers the filled copy', async () => {
    const mapping = { sku: 'Seller SKU', quantity: 'Inventory' }
    routeFetch([[/\/api\/admin\/ajio\/stock\/file/, res({ fields: [], headers: ['Seller SKU', 'Inventory'], mapping, rows: 3, samples: {} })]])
    renderAs(<AjioStockFile />)
    fireEvent.change(screen.getByLabelText('AJIO inventory file'), { target: { files: [new File(['a'], 'inventory.xlsx')] } })
    expect(await screen.findByRole('button', { name: 'Download filled file' })).toBeEnabled()
    expect(screen.getByText('inventory.xlsx · 3 rows')).toBeInTheDocument()
  })

  it('shows read-only staff no upload', () => {
    renderAs(<AjioStockFile />, 'reader')
    expect(screen.queryByLabelText('AJIO inventory file')).toBeNull()
  })
})
