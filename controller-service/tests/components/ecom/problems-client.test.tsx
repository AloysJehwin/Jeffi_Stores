import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, cleanup, screen, fireEvent, waitFor, within } from '@testing-library/react'
import ProblemsClient from '@controller/app/(ecom)/ecom/dashboard/problems/ProblemsClient'
import { IID, NOW, ownerIncident } from '../support/incidents/incident-fixtures'

const API = '/api/ecom/support/incidents'
const FILES = `${API}/files`
const CLOSED = ownerIncident({ id: '88888888-8888-4888-8888-888888888888', number: 3, title: 'Old invoice issue', status: 'closed', excerpt: null })
const WITH_FILE = ownerIncident({ additions: [{ id: 'e2', body: 'Happens on every card', at: NOW, file: { name: 'shot.png', mime: 'image/png', size: 2048 } }] })
const fetchMock = vi.fn<(...a: any[]) => any>()
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
const png = (name: string) => new File(['png'], name, { type: 'image/png' })
let fileAnswers: Response[] = []

beforeEach(() => {
  fileAnswers = []
  fetchMock.mockReset().mockImplementation(async (input: string) => {
    const url = String(input)
    if (url.startsWith(`${FILES}?`)) return fileAnswers.shift() ?? json({ incidents: [WITH_FILE] }, 201)
    return json({ incidents: [WITH_FILE] }, 201)
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const posts = (prefix: string) => fetchMock.mock.calls.filter(([u, i]) => String(u).startsWith(prefix) && i?.method === 'POST')

describe('ProblemsClient', () => {
  it('shows each problem with its state, what they wrote and what they added', () => {
    render(<ProblemsClient initial={[WITH_FILE, CLOSED]} />)
    expect(screen.getByText('Checkout fails')).toBeTruthy()
    expect(screen.getByText('Our team is finding out what causes it.')).toBeTruthy()
    expect(screen.getByText('The checkout page shows an error')).toBeTruthy()
    const added = screen.getByRole('list', { name: 'Details you added' })
    expect(within(added).getByRole('link', { name: 'Open shot.png' }).getAttribute('href')).toBe(`${FILES}?incident=${IID}&event=e2`)
    expect(within(added).getByText('Happens on every card')).toBeTruthy()
    expect(screen.getByText('This problem is closed.')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Add details' })).toHaveLength(1)
  })

  it('says when nothing was reported, and retries after a failed load', async () => {
    const { unmount } = render(<ProblemsClient initial={[]} />)
    expect(screen.getByText('No reported problems')).toBeTruthy()
    unmount()
    render(<ProblemsClient initial={null} />)
    expect(screen.getByRole('alert').textContent).toBe('Could not load your reported problems.')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Checkout fails')).toBeTruthy()
  })

  it('stages only files it can send, then sends them one by one and the words last', async () => {
    render(<ProblemsClient initial={[ownerIncident()]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Add details' }))
    const input = screen.getByLabelText('Add files')
    fireEvent.change(input, { target: { files: [new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' }), png('a.png')] } })
    expect(screen.getByRole('alert').textContent).toBe('x.svg cannot be added. Use a picture, a video, a voice note or a document such as a PDF.')
    fireEvent.change(input, { target: { files: ['b', 'c', 'd', 'e', 'f', 'g'].map(n => png(`${n}.png`)) } })
    expect(screen.getByRole('alert').textContent).toBe('You can send up to 6 files at a time.')
    const staged = screen.getByRole('list', { name: 'Files to send' })
    expect(within(staged).getAllByRole('listitem')).toHaveLength(6)
    fireEvent.click(within(staged).getByRole('button', { name: 'Remove b.png' }))
    expect(within(staged).getAllByRole('listitem')).toHaveLength(5)
    fireEvent.change(screen.getByLabelText('More details'), { target: { value: ' Also on the phone app ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByRole('status')).toBeTruthy()
    expect(posts(FILES).map(([u]) => u)).toEqual(Array(5).fill(`${FILES}?incident=${IID}`))
    expect(posts(FILES).map(([, i]) => (i.body as FormData).get('file') as File).map(f => f.name)).toEqual(['a.png', 'c.png', 'd.png', 'e.png', 'f.png'])
    expect(JSON.parse(posts(`${API}`).filter(([u]) => u === API)[0][1].body)).toEqual({ incidentId: IID, text: 'Also on the phone app' })
    expect(screen.getByRole('link', { name: 'Open shot.png' })).toBeTruthy()
  })

  it('keeps what did not go through for another try', async () => {
    fileAnswers = [json({ incidents: [WITH_FILE] }, 201), json({ error: 'No more files can be added to this problem.' }, 429)]
    render(<ProblemsClient initial={[ownerIncident()]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Add details' }))
    fireEvent.change(screen.getByLabelText('Add files'), { target: { files: [png('one.png'), png('two.png'), png('three.png')] } })
    fireEvent.change(screen.getByLabelText('More details'), { target: { value: 'More words' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect((await screen.findByRole('alert')).textContent).toBe('No more files can be added to this problem.')
    const staged = screen.getByRole('list', { name: 'Files to send' })
    expect(within(staged).getAllByRole('listitem').map(li => li.textContent?.split('3 B')[0])).toEqual(['two.png', 'three.png'])
    expect(posts(API).filter(([u]) => u === API)).toHaveLength(0)
    expect((screen.getByLabelText('More details') as HTMLTextAreaElement).value).toBe('More words')
    await waitFor(() => expect(screen.getByRole('link', { name: 'Open shot.png' })).toBeTruthy())
  })
})
