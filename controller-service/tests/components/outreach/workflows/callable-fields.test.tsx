import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import ParamField from '@controller/components/outreach/workflows/params/ParamField'
import { EMPTY_OPTIONS, type Options } from '@controller/components/outreach/workflows/types'
import { nodeSpec } from '@controller/lib/outreach/workflows/node-manifest'

afterEach(cleanup)

const spec = (type: string, key: string) => nodeSpec(type)!.fields.find(f => f.key === key)!
const options: Options = {
  ...EMPTY_OPTIONS,
  workflows: [
    { id: 'w2', name: 'WhatsApp with SMS fallback', status: 'active', inputs: [{ name: 'message', type: 'text', required: true, description: 'What to send' }, { name: 'attempts', type: 'number' }] },
    { id: 'w3', name: 'Plain', status: 'active' },
  ],
}

describe('the inputs field (trigger.workflow)', () => {
  it('adds, edits and removes declared inputs', () => {
    const onChange = vi.fn()
    render(<ParamField spec={spec('trigger.workflow', 'inputs')} value={[{ name: 'order', type: 'text' }]} onChange={onChange} options={EMPTY_OPTIONS} />)
    fireEvent.change(screen.getByLabelText('Inputs name 1'), { target: { value: 'order_id' } })
    expect(onChange).toHaveBeenLastCalledWith([{ name: 'order_id', type: 'text' }])
    fireEvent.click(screen.getByLabelText('Inputs more options 1'))
    fireEvent.change(screen.getByLabelText('Inputs description 1'), { target: { value: 'The order' } })
    expect(onChange).toHaveBeenLastCalledWith([{ name: 'order', type: 'text', description: 'The order' }])
    fireEvent.click(screen.getByRole('switch', { name: 'Required' }))
    expect(onChange).toHaveBeenLastCalledWith([{ name: 'order', type: 'text', required: true }])
    fireEvent.click(screen.getByRole('button', { name: /Add input$/ }))
    expect(onChange).toHaveBeenLastCalledWith([{ name: 'order', type: 'text' }, { name: 'input_2', type: 'text' }])
    fireEvent.click(screen.getByRole('button', { name: 'Remove input 1' }))
    expect(onChange).toHaveBeenLastCalledWith([])
  })

  it('is read-only when disabled', () => {
    render(<ParamField spec={spec('trigger.workflow', 'inputs')} value={[{ name: 'order', type: 'text' }]} onChange={() => {}} options={EMPTY_OPTIONS} disabled />)
    expect(screen.queryByRole('button', { name: /Add input$/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Remove input 1' })).toBeNull()
  })
})

describe('the workflow inputs field (flow.subworkflow)', () => {
  const s = spec('flow.subworkflow', 'inputs')

  it('shows one field per input the chosen workflow declares, marks the required one and sets values', () => {
    const onChange = vi.fn()
    render(<ParamField spec={s} value={{}} onChange={onChange} options={options} config={{ workflowId: 'w2' }} />)
    expect(screen.getByText('Required')).toBeTruthy()
    expect(screen.getByText('What to send')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Inputs message'), { target: { value: '{{contact.name}}' } })
    expect(onChange).toHaveBeenLastCalledWith({ message: '{{contact.name}}' })
    fireEvent.change(screen.getByLabelText('Inputs attempts'), { target: { value: '2' } })
    expect(onChange).toHaveBeenLastCalledWith({ attempts: '2' })
  })

  it('says what happens without a workflow or without declared inputs', () => {
    render(<ParamField spec={s} value={{}} onChange={() => {}} options={options} config={{}} />)
    expect(screen.getByText('Pick a workflow first.')).toBeTruthy()
    cleanup()
    render(<ParamField spec={s} value={{}} onChange={() => {}} options={options} config={{ workflowId: 'w3' }} />)
    expect(screen.getByText(/does not declare inputs/)).toBeTruthy()
  })
})
