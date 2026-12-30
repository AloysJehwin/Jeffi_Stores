import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const canWrite = vi.fn((_scope: string) => true)
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: (scope: string) => canWrite(scope) }))
const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }), useToastOptional: () => ({ showToast }) }))

import StoresSwitch, { inStores } from '@controller/app/(controller)/controller/templates/_components/StoresSwitch'

const own = { id: 't9', slug: 'diwali', channel: 'whatsapp' as const, name: 'Diwali', in_stores: false }
const fetchMock = vi.fn()
const onChange = vi.fn()
const setup = (template: any = own) => render(<StoresSwitch api="/api/admin/ecom/templates" template={template} onChange={onChange} />)
const toggle = () => screen.getByRole('switch', { name: 'Publish to stores' })

describe('StoresSwitch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ in_stores: true }) })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('takes a template without the mark as one the stores have', () => {
    expect([inStores({}), inStores({ in_stores: true }), inStores({ in_stores: false })]).toEqual([true, true, false])
  })

  it('gives a saved template to the stores at once', async () => {
    setup()
    expect(toggle()).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByText(/^Only the controller uses it; no store sees it\. An edited body goes to Meta/)).toBeInTheDocument()
    fireEvent.click(toggle())
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('t9', true))
    const [url, init] = fetchMock.mock.calls[0]
    expect([url, init.method, JSON.parse(init.body)]).toEqual(['/api/admin/ecom/templates/t9/stores', 'PUT', { in_stores: true }])
    expect(showToast).toHaveBeenCalledWith('Published to the stores. Every store has it now.', 'success')
  })

  it('takes one back and says what goes on', async () => {
    setup({ ...own, channel: 'email', in_stores: true })
    expect(screen.getByText('Publish goes live for every store and the flagship at once.')).toBeInTheDocument()
    fireEvent.click(toggle())
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('t9', false))
    expect(showToast).toHaveBeenCalledWith('Taken back from the stores. Messages already set up with it keep going out.', 'success')
  })

  it('leaves the switch as it was when the service refuses', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404, json: async () => ({ message: 'Not a standard template' }) })
    setup()
    fireEvent.click(toggle())
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Save failed: Not a standard template', 'error'))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('asks the service nothing for a template not saved yet', () => {
    setup({ ...own, id: undefined })
    fireEvent.click(toggle())
    expect(onChange).toHaveBeenCalledWith(undefined, true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('shows the state without a switch to readers', () => {
    canWrite.mockReturnValueOnce(false)
    setup()
    expect(canWrite).toHaveBeenCalledWith('templates')
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    expect(screen.getByText('Controller only')).toBeInTheDocument()
    expect(screen.getByText('You have read-only access to templates.')).toBeInTheDocument()
  })
})
