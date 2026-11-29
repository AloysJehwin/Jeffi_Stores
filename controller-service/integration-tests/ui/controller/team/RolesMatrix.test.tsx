import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import RolesMatrix from '@controller/app/(controller)/controller/team/RolesMatrix'

describe('RolesMatrix', () => {
  it('shows write for administrator and nothing for viewer on team', () => {
    render(<RolesMatrix />)
    expect(screen.getByTestId('cell-team-administrator')).toHaveTextContent('Read & write')
    expect(screen.getByTestId('cell-team-viewer')).toHaveTextContent('—')
    expect(screen.getByTestId('cell-overview-viewer')).toHaveTextContent('Read')
  })

  it('only administrators approve cloud access', () => {
    render(<RolesMatrix />)
    expect(screen.getByTestId('cell-approve-administrator')).toHaveTextContent('Yes')
    expect(screen.getByTestId('cell-approve-manager')).toHaveTextContent('—')
    expect(screen.getByText(/cannot be removed or demoted/)).toBeInTheDocument()
  })
})
