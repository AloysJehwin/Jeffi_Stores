import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import ConnectorsPanel from '@controller/app/(controller)/controller/team/ConnectorsPanel'

const statuses: any[] = [
  { id: 'aws', label: 'AWS', configured: false, missing: ['TEAM_ACCESS_AWS_ROLE'], targets: [{ id: 'ro', label: 'Read only' }], setup: ['Create the role', 'Set the env'], grants: 'Console access.' },
  { id: 'github', label: 'GitHub', configured: true, missing: [], targets: [], setup: [], grants: 'Repo access.', notes: ['Acts as a GitHub App.'] },
]

describe('ConnectorsPanel', () => {
  it('shows status, missing settings and setup steps', () => {
    render(<ConnectorsPanel statuses={statuses} />)
    expect(screen.getByText('Not configured')).toBeInTheDocument()
    expect(screen.getByText('Configured')).toBeInTheDocument()
    expect(screen.getByText('TEAM_ACCESS_AWS_ROLE')).toBeInTheDocument()
    expect(screen.getByText('Create the role')).toBeInTheDocument()
    expect(screen.getByText('Read only')).toBeInTheDocument()
    expect(screen.getByText('Acts as a GitHub App.')).toBeInTheDocument()
  })
})
