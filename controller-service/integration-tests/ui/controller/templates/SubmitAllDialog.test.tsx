import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))

import SubmitAllDialog from '@controller/app/(controller)/controller/templates/_components/SubmitAllDialog'

const fetchMock = vi.fn()
const onClose = vi.fn()
const onDone = vi.fn(async () => {})
const items = [{ id: 'w1', slug: 'order/a' }, { id: 'w2', slug: 'order/b' }]

describe('SubmitAllDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)
  })
  const send = () => {
    render(<SubmitAllDialog api="/api/admin/ecom/templates" open items={items} onClose={onClose} onDone={onDone} />)
    expect(screen.getByText('order/b')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Submit 2' }))
  }

  it('sends each one, closes and reloads', async () => {
    send()
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(fetchMock.mock.calls.map(([url, init]) => [url, JSON.parse(init.body)])).toEqual(
      ['w1', 'w2'].map(templateId => ['/api/admin/ecom/templates/wa/submit-approval', { templateId }])
    )
    expect(onClose).toHaveBeenCalled()
    expect(showToast).toHaveBeenCalledWith('2 templates went to Meta for review.', 'success')
  })

  it('goes on after a refusal and gives the first reason', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 422, json: async () => ({ message: 'Body too long' }) })
    send()
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('1 went to Meta, 1 did not: Body too long', 'error'))
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
