// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { queryFilters } from '@controller/lib/shared/query-filters'

const read = (query: string) => queryFilters(new URLSearchParams(query), ['country', 'trade'])

describe('queryFilters', () => {
  it('splits only the fields that take several values, and leaves out empty ones', () => {
    expect(read('country=IN%7CUS&trade=books&q=a%7Cb&page=2&way=')).toEqual({ country: ['IN', 'US'], trade: ['books'], q: 'a|b', page: '2' })
    expect(read('country=IN,US')).toEqual({ country: ['IN', 'US'] })
    expect(read('')).toEqual({})
  })
})
