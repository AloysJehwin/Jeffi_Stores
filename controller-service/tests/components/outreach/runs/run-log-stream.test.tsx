import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import RunLogStream from '@controller/components/outreach/runs/RunLogStream'

afterEach(cleanup)

const line = (id: string, level: string, kind: string, message: string, data: unknown = null) => ({ id, run_id: 'r1', seq: 1, node_id: 'a', level, kind, message, data, duration_ms: null, created_at: '2026-12-03T10:00:00Z' }) as any
const logs = [line('1', 'info', 'node', 'Node started'), line('2', 'warn', 'http', 'Slow response', { host: 'api.example.com' }), line('3', 'error', 'error', 'Boom')]

describe('RunLogStream', () => {
  it('filters by level', () => {
    render(<RunLogStream logs={logs} labelOf={id => id} live={false} />)
    expect(screen.getAllByTestId('log-line')).toHaveLength(3)
    fireEvent.click(screen.getByRole('combobox', { name: 'Log level' }))
    fireEvent.click(screen.getByRole('option', { name: 'Warnings and up' }))
    expect(screen.getAllByTestId('log-line')).toHaveLength(2)
    expect(screen.queryByText('Node started')).toBeNull()
  })

  it('searches messages and data, and shows Live while tailing', () => {
    render(<RunLogStream logs={logs} labelOf={id => id} live />)
    expect(screen.getByText('Live')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Search the log'), { target: { value: 'example.com' } })
    expect(screen.getAllByTestId('log-line')).toHaveLength(1)
    expect(screen.getByText('Slow response')).toBeTruthy()
  })
})
