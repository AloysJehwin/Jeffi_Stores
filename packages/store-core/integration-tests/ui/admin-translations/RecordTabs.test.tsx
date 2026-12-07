import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

import RecordTabs from '@/components/admin/translations/RecordTabs'

describe('RecordTabs', () => {
  it('adds no tabs without translations', () => {
    render(
      <RecordTabs translations={false}>
        <p>form</p>
      </RecordTabs>
    )
    expect(screen.getByText('form')).toBeInTheDocument()
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
  })

  it('keeps unsaved edits while the translations tab is open', () => {
    render(
      <RecordTabs translations={<p>panel</p>}>
        <input aria-label="name" />
      </RecordTabs>
    )
    expect(screen.queryByText('panel')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('name'), { target: { value: 'Bottle' } })
    fireEvent.click(screen.getByRole('tab', { name: 'Translations' }))
    expect(screen.getByText('panel')).toBeInTheDocument()
    expect(screen.getByLabelText('name')).not.toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: 'Details' }))
    expect(screen.getByLabelText('name')).toHaveValue('Bottle')
    expect(screen.queryByText('panel')).not.toBeInTheDocument()
  })
})
