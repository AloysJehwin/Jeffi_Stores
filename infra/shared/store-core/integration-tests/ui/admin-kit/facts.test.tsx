import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Fact, Facts } from '@/components/admin/kit'

describe('Facts', () => {
  it('has each label at the start and its value at the end, one line each', () => {
    render(
      <Facts>
        <Fact label="Carrier" value="Test Parcel Service" />
        <Fact label="Parcels" value={0} />
      </Facts>
    )
    expect(screen.getAllByRole('term').map(e => e.textContent)).toEqual(['Carrier', 'Parcels'])
    const values = screen.getAllByRole('definition')
    // A zero is a value.
    expect(values.map(e => e.textContent)).toEqual(['Test Parcel Service', '0'])
    for (const v of values) expect(v).toHaveClass('text-end', 'tabular-nums', 'min-w-0')
  })

  it('leaves out a line without a value, and puts a long text under its label', () => {
    render(
      <Facts>
        <Fact label="Driver" value={null} />
        <Fact label="Vehicle" value="" />
        <Fact label="Weight" value={false} />
        <Fact block label="Note" value={'Two cartons.\nHandle with care.'} />
      </Facts>
    )
    expect(screen.getAllByRole('term')).toHaveLength(1)
    const note = screen.getByRole('definition')
    expect(note).toHaveClass('whitespace-pre-line')
    expect(note).not.toHaveClass('text-end')
  })
})
