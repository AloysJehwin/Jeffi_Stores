import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

const m = vi.hoisted(() => ({ controllerPageArea: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/page', () => m)
vi.mock('@controller/app/(controller)/controller/templates/TemplatesClient', () => ({ default: () => <div data-testid="client" /> }))

import TemplatesPage from '@controller/app/(controller)/controller/templates/page'
import Loading from '@controller/app/(controller)/controller/templates/loading'
import TemplatesSkeleton from '@controller/app/(controller)/controller/templates/TemplatesSkeleton'

beforeEach(() => {
  m.controllerPageArea.mockResolvedValue({ email: 'owner@x.test' })
})

describe('TemplatesPage', () => {
  it('checks the templates area and renders the header and client', async () => {
    render(await TemplatesPage())
    expect(m.controllerPageArea).toHaveBeenCalledWith('templates')
    expect(screen.getByRole('heading', { name: 'Templates' })).toBeInTheDocument()
    expect(screen.getByText(/Publishing updates every store and the flagship at once/)).toBeInTheDocument()
    expect(screen.getByTestId('client')).toBeInTheDocument()
  })

  it('does not render when the area check rejects', async () => {
    m.controllerPageArea.mockRejectedValue(new Error('NEXT_REDIRECT'))
    await expect(TemplatesPage()).rejects.toThrow('NEXT_REDIRECT')
  })

  it('draws a loading page and a skeleton', () => {
    const { container } = render(<Loading />)
    expect(screen.getByRole('heading', { name: 'Templates' })).toBeInTheDocument()
    expect(container.firstChild).toBeTruthy()
    render(<TemplatesSkeleton />)
  })
})
