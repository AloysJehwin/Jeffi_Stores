import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import TakeOverButton from '@controller/components/outreach/workflows/TakeOverButton'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const summary = {
  newSteps: ['Wait 3 min, or take their call-back'],
  changedSteps: [{ step: 'Call result', fields: ['config.value'] }],
  ownSteps: ['Tell the owner'],
  unreached: ['Tell the owner'],
  newInputs: ['Reviews'],
  ownInputs: [],
  keptTexts: [{ step: 'Tell the team', field: 'title' }],
  keptChoices: [{ step: 'Showcase call', field: 'voiceEngine' }],
  linksAdded: 4,
  linksRemoved: 1,
  same: false,
}
const preview = (over: object = {}) => ({ template: { key: 'showcase-call', name: 'Showcase reach on call' }, summary, rev: 3, ...over })

function stubFetch(get: object, post: { ok: boolean; body: object } = { ok: true, body: { workflow: { id: 'w1' } } }) {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === 'POST' ? { ok: post.ok, status: post.ok ? 200 : 409, json: async () => post.body } : { ok: true, status: 200, json: async () => get },
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('TakeOverButton', () => {
  it('lists what the template\'s new version changes and what stays, then makes a draft with the revision it was shown', async () => {
    const fetchMock = stubFetch(preview())
    const onDone = vi.fn()
    render(<TakeOverButton workflowId="w1" draftRev={3} onDone={onDone} />)
    fireEvent.click(await screen.findByRole('button', { name: 'New version of the template' }))
    const list = screen.getByTestId('take-over')
    expect(list.textContent).toContain('Wait 3 min, or take their call-back')
    expect(list.textContent).toContain('Steps where your own texts are kept')
    expect(list.textContent).toContain('Tell the team')
    expect(list.textContent).toContain('Your steps that nothing leads to any more')
    expect(list.textContent).toContain('Connections: 4 added, 1 removed')
    expect(screen.getByText(/Nothing changes in the live workflow until you publish the draft/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Make a draft' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    const post = fetchMock.mock.calls.find(c => c[1]?.method === 'POST')!
    expect(post[0]).toBe('/api/admin/ecom/outreach/workflows/w1/take-over')
    expect(JSON.parse(String(post[1]!.body))).toEqual({ rev: 3 })
  })

  it('shows nothing for a workflow not made from a template, or one that already matches it', async () => {
    const fetchMock = stubFetch(preview({ template: null, summary: null }))
    const { unmount } = render(<TakeOverButton workflowId="w1" draftRev={1} onDone={() => {}} />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: 'New version of the template' })).toBeNull()
    unmount()
    stubFetch(preview({ summary: { ...summary, same: true } }))
    render(<TakeOverButton workflowId="w1" draftRev={1} onDone={() => {}} />)
    await new Promise(r => setTimeout(r, 0))
    expect(screen.queryByRole('button', { name: 'New version of the template' })).toBeNull()
  })

  it('says why the draft was not made and keeps the dialog open', async () => {
    stubFetch(preview(), { ok: false, body: { error: 'The draft already matches the template' } })
    const onDone = vi.fn()
    render(<TakeOverButton workflowId="w1" draftRev={3} onDone={onDone} />)
    fireEvent.click(await screen.findByRole('button', { name: 'New version of the template' }))
    fireEvent.click(screen.getByRole('button', { name: 'Make a draft' }))
    expect((await screen.findByRole('alert')).textContent).toBe('The draft already matches the template')
    expect(onDone).not.toHaveBeenCalled()
  })
})
