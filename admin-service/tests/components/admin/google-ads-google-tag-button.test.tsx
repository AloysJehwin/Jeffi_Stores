import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))
let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => canWrite, useHasScope: () => canWrite }))

import GoogleTagButton from '@admin/app/(admin)/admin/google-ads/_components/GoogleTagButton'

const initial = { google_tag_id: 'G-ABCDE12345', google_ads_conversion_id: '', google_ads_conversion_label: '', google_tag_manager_id: '' }
const fetchMock = vi.fn()
beforeEach(() => {
  canWrite = true
  showToast.mockReset()
  fetchMock.mockReset().mockResolvedValue(new Response('{}'))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const open = () => fireEvent.click(screen.getByRole('button', { name: /Google tag/ }))

describe('GoogleTagButton', () => {
  it('opens the store tag fields in a popup', () => {
    render(<GoogleTagButton initial={initial} isTenant />)
    expect(screen.queryByPlaceholderText('GTM-XXXXXXX')).toBeNull()
    open()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByDisplayValue('G-ABCDE12345')).toBeTruthy()
    expect(screen.getByText(/Leave empty to load no Google tag/)).toBeTruthy()
  })

  it('saves a pasted container and keeps it when the popup is reopened', async () => {
    render(<GoogleTagButton initial={initial} isTenant />)
    open()
    const input = screen.getByPlaceholderText('GTM-XXXXXXX')
    fireEvent.change(input, { target: { value: "<script>(window,document,'script','dataLayer','GTM-WQP6SN4R');</script>" } })
    fireEvent.blur(input)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ key: 'google_tag_manager_id', value: 'GTM-WQP6SN4R' })
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Saved', 'success'))
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    open()
    expect(screen.getByDisplayValue('GTM-WQP6SN4R')).toBeTruthy()
  })

  it('shows the fields read-only without settings write access', () => {
    canWrite = false
    render(<GoogleTagButton initial={initial} isTenant />)
    open()
    expect((screen.getByPlaceholderText('GTM-XXXXXXX') as HTMLInputElement).disabled).toBe(true)
  })
})
