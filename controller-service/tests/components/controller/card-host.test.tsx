import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import CardHost from '@controller/components/controller/CardHost'
import { useWidgetHost } from '@/components/admin/widgets/stores'

function Probe() {
  const host = useWidgetHost()
  return <p>{`${host.layouts} ${host.catalog}`}</p>
}

afterEach(cleanup)

describe('CardHost', () => {
  it('keeps the console layouts with the console', () => {
    render(<CardHost app="console"><Probe /></CardHost>)
    expect(screen.getByText('/api/controller/widget-layouts false')).toBeTruthy()
  })

  it('keeps the owner portal layouts with the portal', () => {
    render(<CardHost app="portal"><Probe /></CardHost>)
    expect(screen.getByText('/api/ecom/widget-layouts false')).toBeTruthy()
  })

  it('leaves the store admin host outside it', () => {
    render(<Probe />)
    expect(screen.getByText('/api/admin/analytics/layouts true')).toBeTruthy()
  })
})
