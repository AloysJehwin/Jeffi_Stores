import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ options, onChange }: any) => (
    <div>
      {options.map((o: any) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)}>
          {o.group}|{o.label}
        </button>
      ))}
    </div>
  ),
}))

import ServicePicker from '@/components/admin/social/ServicePicker'

const services: any[] = [
  { id: 'plan:pro', kind: 'plan', name: 'Pro', blurb: '', url: 'https://ecom.example/pro' },
  { id: 'app:crm', kind: 'app', name: 'CRM', blurb: 'Leads', url: 'https://ecom.example/crm', group: 'Sales' },
]

describe('ServicePicker', () => {
  it('offers each service under its kind and reports the pick', () => {
    const onChange = vi.fn()
    render(<ServicePicker services={services} value="" onChange={onChange} />)
    expect(screen.getByText('Plans|Pro')).toBeInTheDocument()
    expect(screen.getByText('Apps · Sales|CRM')).toBeInTheDocument()
    expect(screen.queryByText(/Next plan/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('Plans|Pro'))
    expect(onChange).toHaveBeenCalledWith('plan:pro')
  })

  it('adds the rotation choices when allowed', () => {
    const onChange = vi.fn()
    render(<ServicePicker services={services} value="" onChange={onChange} allowRotation />)
    fireEvent.click(screen.getByText('Each run, the next|Next app'))
    expect(onChange).toHaveBeenCalledWith('app')
    expect(screen.getByText('Each run, the next|Any plan, app or service')).toBeInTheDocument()
  })
})
