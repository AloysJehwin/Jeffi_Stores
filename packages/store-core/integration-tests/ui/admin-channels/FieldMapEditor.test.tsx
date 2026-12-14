import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const showToast = vi.fn()
vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast }), useToast: () => ({ showToast }) }))
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, options, onChange, ariaLabel }: any) => (
    <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))

import FieldMapEditor, { SearchPick } from '@/components/admin/channels/FieldMapEditor'

const ours = [
  { key: 'manufacturer.name', label: 'Manufacturer name', group: 'compliance' as const },
  { key: 'brand', label: 'Brand', group: 'identity' as const },
]
const field = { name: 'manufacturer', label: 'Manufacturer', required: true, conditional: false, options: null, strict: false, kind: 'text' as const, mode: 'map' as const, description: 'Who made it.' }
const ok = (data: unknown) => ({ ok: true, json: async () => data })

describe('FieldMapEditor', () => {
  let fetchMock: ReturnType<typeof vi.fn<(...a: any[]) => any>>
  const onDone = vi.fn()
  beforeEach(() => {
    onDone.mockReset()
    showToast.mockReset()
    fetchMock = vi.fn<(...a: any[]) => any>().mockResolvedValue(ok({ ok: true }))
    vi.stubGlobal('fetch', fetchMock)
  })

  it('reorders and removes sources, then saves for one of our categories', async () => {
    render(<FieldMapEditor channel="amazon" channelCategory="HARDWARE_HANDLE" categoryId="c1" field={field} row={null} start={['manufacturer.name', 'brand']} ours={ours} canWrite onDone={onDone} />)
    expect(screen.getByText('Who made it.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '2. Brand' }))
    expect(screen.getByRole('button', { name: '1. Brand' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Manufacturer name' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(true))
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ channelCategory: 'HARDWARE_HANDLE', categoryId: 'c1', field: 'manufacturer', sources: ['brand'], fixed: null, translations: {} })
  })

  it("offers the channel's own values when the field has a list, and says why a save failed", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: 'Pick at least one of your fields or set a fixed value.' }) })
    const listed = { ...field, options: ['Bosch', 'Generic'], strict: true }
    render(<FieldMapEditor channel="amazon" channelCategory="DRILL" categoryId={null} field={listed} row={null} start={[]} ours={ours} canWrite onDone={onDone} />)
    expect(screen.getByText('None yet')).toBeInTheDocument()
    expect(screen.getByText(/only takes its own list of values/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Fixed value'), { target: { value: 'Generic' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Pick at least one of your fields or set a fixed value.', 'error'))
    expect(onDone).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onDone).toHaveBeenCalledWith(false)
  })
})

describe('SearchPick', () => {
  it('filters the options as you type and picks one', async () => {
    const onPick = vi.fn()
    render(<SearchPick options={[{ value: 'a', label: 'Apple' }, { value: 'b', label: 'Banana' }]} onPick={onPick} placeholder="Find" />)
    fireEvent.change(screen.getByLabelText('Find'), { target: { value: 'ban' } })
    expect(screen.queryByRole('button', { name: 'Apple' })).not.toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Banana' }))
    expect(onPick).toHaveBeenCalledWith({ value: 'b', label: 'Banana' })
  })
})
