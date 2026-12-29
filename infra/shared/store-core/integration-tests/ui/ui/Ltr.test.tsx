import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import Ltr from '@/components/ui/Ltr'

describe('Ltr', () => {
  it('keeps its text left to right, apart from the text around it', () => {
    const { container } = render(<p dir="rtl">رقم الطلب <Ltr className="font-mono">ORD-17 / 2026</Ltr></p>)
    const code = container.querySelector('bdi')!
    expect(code).toHaveAttribute('dir', 'ltr')
    expect(code).toHaveClass('font-mono')
    expect(code).toHaveTextContent('ORD-17 / 2026')
  })
})
