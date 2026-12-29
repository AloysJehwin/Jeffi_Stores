import { describe, it, expect, afterEach } from 'vitest'
import { render, cleanup, screen } from '@testing-library/react'
import IncidentTimeline from '@controller/components/controller/support/incidents/IncidentTimeline'
import { event, IID } from './incident-fixtures'

afterEach(cleanup)

describe('IncidentTimeline', () => {
  it('says who did what, oldest first, with notes and files under the line', () => {
    const { container } = render(
      <IncidentTimeline
        incidentId={IID}
        events={[
          event({ id: 'e1' }),
          event({ id: 'e2', kind: 'status', from: 'investigating', to: 'fixed' }),
          event({ id: 'e3', kind: 'severity', to: 'critical' }),
          event({ id: 'e4', kind: 'owner', body: 'Asha Menon', to: 'u1' }),
          event({ id: 'e5', kind: 'owner', body: null, to: null }),
          event({ id: 'e6', kind: 'edit', body: 'detail', to: null }),
          event({ id: 'e7', kind: 'report', body: 'Lead Person', to: 'whatsapp' }),
          event({ id: 'e8', kind: 'unreport', body: 'Lead Person', to: 'whatsapp' }),
          event({ id: 'e9', kind: 'file', body: 'Error screen', to: null, file: { name: 'shot.png', mime: 'image/png', size: 2048 } }),
          event({ id: 'e10', kind: 'notify', body: 'It is fixed', to: '2/1/0' }),
          event({ id: 'e11', kind: 'owner_note', body: 'Still broken on mobile', to: null, actorName: 'Test Owner', byOwner: true }),
          event({ id: 'e12', kind: 'note', body: 'Logs say timeout', to: null }),
        ]}
      />
    )
    for (const line of [
      'Test Member opened the incident',
      'Test Member changed the state from Looking into it to Fixed',
      'Test Member set how bad to Critical',
      'Test Member made Asha Menon the owner',
      'Test Member removed the owner',
      'Test Member edited the details',
      'Test Member added the report of Lead Person',
      'Test Member removed the report of Lead Person',
      'Test Member attached a file',
      'Test Member told the reporters: 2 sent, 1 not delivered, 0 not reachable',
      'Test Owner added details',
      'Test Member added a note',
    ])
      expect(screen.getByText(line)).toBeTruthy()
    for (const body of ['Error screen', 'It is fixed', 'Still broken on mobile', 'Logs say timeout']) expect(screen.getByText(body)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open shot.png' }).getAttribute('href')).toBe(`/api/admin/ecom/support/incidents/${IID}/files?event=e9`)
    expect(container.querySelectorAll('li')).toHaveLength(12)
  })

  it('says when nothing happened yet', () => {
    render(<IncidentTimeline incidentId={IID} events={[]} />)
    expect(screen.getByText('Nothing yet.')).toBeTruthy()
  })
})
