import { describe, it, expect, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ReviewCard } from '@/components/visitor/site/code/common/tiles'
import { readerLocale } from '../../../tests/helpers/next-intl'

const review = { id: 'r1', rating: 5, comment: 'Lovely.', author: 'Anna', productName: 'Coffee', productUrl: '/products/coffee' } as any

describe('ReviewCard', () => {
  afterEach(() => readerLocale())

  it('names who wrote about which product; in Arabic the name is kept apart, so the line starts at its own side', () => {
    const { unmount } = render(<ReviewCard r={review} />)
    const line = () => screen.getByRole('link', { name: 'Coffee' }).closest('figcaption')!.textContent
    expect(line()).toBe('Anna on Coffee')
    unmount()
    readerLocale('ar')
    render(<ReviewCard r={review} />)
    expect(line()).toBe('\u2068Anna\u2069 on Coffee')
  })
})
