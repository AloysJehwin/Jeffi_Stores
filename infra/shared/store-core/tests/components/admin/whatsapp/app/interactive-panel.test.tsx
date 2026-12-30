import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const t = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: t.success, error: t.error, info: vi.fn(), warning: vi.fn(), result: vi.fn() }) }))

import InteractivePanel, { draftBody, draftError, PRESETS, type InteractiveDraft } from '@/components/admin/whatsapp/app/thread/composer/InteractivePanel'

const fetchMock = vi.fn()
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))
beforeEach(() => {
  fetchMock.mockImplementation(() => json({ message: { id: 'm1' } }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  t.error.mockReset()
  t.success.mockReset()
})

const draft = (over: Partial<InteractiveDraft> = {}): InteractiveDraft => ({ type: 'button', body: 'Go?', footer: '', buttons: ['Yes', 'No'], listButton: 'Choose', rows: [{ title: 'A', description: '' }], ...over })

describe('draftError / draftBody', () => {
  it('needs text, a button, and distinct titles', () => {
    expect(draftError(draft())).toBeNull()
    expect(draftError(draft({ body: ' ' }))).toMatch(/text/)
    expect(draftError(draft({ buttons: ['', ' '] }))).toMatch(/button/)
    expect(draftError(draft({ buttons: ['Yes', 'yes'] }))).toMatch(/different/)
    expect(draftError(draft({ body: 'x'.repeat(1025) }))).toMatch(/1024/)
  })

  it('a list needs a button name and rows', () => {
    expect(draftError(draft({ type: 'list' }))).toBeNull()
    expect(draftError(draft({ type: 'list', listButton: '' }))).toMatch(/list button/)
    expect(draftError(draft({ type: 'list', rows: [{ title: '', description: '' }] }))).toMatch(/row/)
    expect(draftError(draft({ type: 'list', rows: [{ title: 'A', description: '' }, { title: 'a', description: '' }] }))).toMatch(/different/)
  })

  it('drops empty entries and turns blank footer or description into null', () => {
    expect(draftBody(draft({ buttons: ['Yes', ' ', 'No'] }))).toEqual({ type: 'button', body: 'Go?', footer: null, buttons: ['Yes', 'No'] })
    expect(draftBody(draft({ type: 'list', rows: [{ title: 'A', description: ' ' }, { title: '', description: 'x' }] }))).toEqual({ type: 'list', body: 'Go?', footer: null, button: 'Choose', rows: [{ title: 'A', description: null }] })
  })
})

describe('InteractivePanel', () => {
  const setup = (props: Partial<React.ComponentProps<typeof InteractivePanel>> = {}) => {
    const onSent = vi.fn()
    const onClose = vi.fn()
    render(<InteractivePanel chatId="s1" windowOpen onClose={onClose} onSent={onSent} {...props} />)
    return { onSent, onClose }
  }

  it('a preset fills the buttons and a body; at most three buttons', () => {
    setup()
    fireEvent.click(screen.getByText(PRESETS[2].label))
    expect((screen.getByLabelText('Button 1') as HTMLInputElement).value).toBe('Call me')
    expect((screen.getByLabelText('Button 2') as HTMLInputElement).value).toBe('Message me')
    fireEvent.click(screen.getByText('Add button'))
    expect(screen.queryByText('Add button')).toBeNull()
    fireEvent.click(screen.getByLabelText('Remove button 3'))
    expect(screen.getByText('Add button')).toBeTruthy()
  })

  it('posts the buttons to the interactive route and reports the message', async () => {
    const { onSent, onClose } = setup()
    expect((screen.getByText('Send').closest('button') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByText('Yes / No'))
    fireEvent.change(screen.getByLabelText('Footer'), { target: { value: 'Thanks' } })
    fireEvent.click(screen.getByText('Send'))
    await waitFor(() => expect(onSent).toHaveBeenCalledWith({ id: 'm1' }))
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/admin/whatsapp/chats/s1/interactive')
    expect(JSON.parse(init.body)).toEqual({ type: 'button', body: 'Would you like us to proceed?', footer: 'Thanks', buttons: ['Yes', 'No'] })
    expect(onClose).toHaveBeenCalled()
  })

  it('a list: rows with descriptions, up to ten', async () => {
    const { onSent } = setup()
    fireEvent.click(screen.getByRole('tab', { name: 'List' }))
    fireEvent.change(screen.getByLabelText('Message text'), { target: { value: 'Pick a slot' } })
    fireEvent.change(screen.getByLabelText('Row 1'), { target: { value: 'Morning' } })
    fireEvent.change(screen.getByLabelText('Row 1 description'), { target: { value: '9 to 12' } })
    for (let i = 0; i < 12; i++) screen.queryByText('Add row') && fireEvent.click(screen.getByText('Add row'))
    expect(screen.getAllByLabelText(/^Row \d+$/)).toHaveLength(10)
    fireEvent.click(screen.getByText('Send'))
    await waitFor(() => expect(onSent).toHaveBeenCalled())
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ type: 'list', body: 'Pick a slot', footer: null, button: 'Choose', rows: [{ title: 'Morning', description: '9 to 12' }] })
  })

  it('a window_closed answer shows the window message and keeps the panel', async () => {
    fetchMock.mockImplementation(() => json({ error: 'closed', code: 'window_closed' }, 409))
    const { onSent, onClose } = setup()
    fireEvent.click(screen.getByText('Yes / No'))
    fireEvent.click(screen.getByText('Send'))
    await waitFor(() => expect(t.error).toHaveBeenCalledWith(expect.stringMatching(/24-hour window is closed/)))
    expect(onSent).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('with the window closed it says so and cannot send', () => {
    setup({ windowOpen: false })
    expect(screen.getByText(/24-hour window is closed/)).toBeTruthy()
    fireEvent.click(screen.getByText('Yes / No'))
    expect((screen.getByText('Send').closest('button') as HTMLButtonElement).disabled).toBe(true)
  })
})
