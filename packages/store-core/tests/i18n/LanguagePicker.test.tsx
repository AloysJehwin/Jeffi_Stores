import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { LOCALES } from '@jeffi/i18n'
import LanguagePicker from '@/components/i18n/LanguagePicker'
import LanguageFilter, { matchLanguages } from '@/components/i18n/LanguageFilter'

afterEach(cleanup)

describe('matchLanguages', () => {
  it('finds a language by code, own name or English name, word starts first', () => {
    expect(matchLanguages(LOCALES, 'ma')).toEqual(['ml', 'mr', 'de'])
    expect(matchLanguages(LOCALES, 'gu')).toEqual(['gu', 'te', 'pt'])
    expect(matchLanguages(LOCALES, 'தமி')).toEqual(['ta'])
    expect(matchLanguages(LOCALES, '  ')).toEqual([...LOCALES])
  })

  it('ignores accents and searches the names the screen shows', () => {
    expect(matchLanguages(['en'], 'francais', { nameOf: () => 'Français' })).toEqual(['en'])
  })
})

describe('LanguagePicker', () => {
  it('keeps the kit select for a short list', () => {
    const onChange = vi.fn()
    render(<LanguagePicker label="Language" codes={['en', 'ta', 'hi']} value="en" onChange={onChange} />)
    fireEvent.click(screen.getByRole('combobox'))
    expect(screen.getAllByRole('option')).toHaveLength(3)
    fireEvent.click(screen.getByRole('option', { name: /தமிழ்/ }))
    expect(onChange).toHaveBeenCalledWith('ta')
  })

  it('searches in the field once the list is long', () => {
    const onChange = vi.fn()
    render(<LanguagePicker label="Language" codes={LOCALES} value="en" onChange={onChange} searchFrom={5} />)
    const field = screen.getByRole('combobox') as HTMLInputElement
    expect(field.value).toBe('English')
    fireEvent.focus(field)
    expect(screen.getAllByRole('option')).toHaveLength(LOCALES.length)
    fireEvent.change(field, { target: { value: 'tel' } })
    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(screen.getByRole('option').textContent).toContain('Telugu')
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith('te')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('says so when no language matches', () => {
    render(<LanguagePicker codes={LOCALES} value="en" onChange={() => {}} searchFrom={5} />)
    const field = screen.getByRole('combobox')
    fireEvent.focus(field)
    fireEvent.change(field, { target: { value: 'zz' } })
    expect(screen.queryAllByRole('option')).toHaveLength(0)
    expect(screen.getByText('No language matches')).toBeTruthy()
  })
})

describe('LanguageFilter', () => {
  it('shows a search box only for a long list', () => {
    const onChange = vi.fn()
    const { rerender } = render(<LanguageFilter count={9} value="" onChange={onChange} />)
    expect(screen.queryByRole('searchbox')).toBeNull()
    rerender(<LanguageFilter count={12} value="" onChange={onChange} />)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search languages' }), { target: { value: 'ta' } })
    expect(onChange).toHaveBeenCalledWith('ta')
  })
})
