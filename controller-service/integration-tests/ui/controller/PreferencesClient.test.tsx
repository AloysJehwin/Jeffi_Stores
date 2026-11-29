import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

const setTheme = vi.fn()
let theme = 'light'
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ theme, setTheme }) }))

import PreferencesClient from '@controller/app/(controller)/controller/settings/PreferencesClient'

const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed') ?? screen.getByRole('button', { name }).getAttribute('aria-checked')

beforeEach(() => {
  vi.clearAllMocks()
  theme = 'light'
  document.cookie = 'controller_sidebar_collapsed=; path=/; max-age=0'
})

describe('PreferencesClient', () => {
  it('sets the theme', () => {
    render(<PreferencesClient />)
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }))
    expect(setTheme).toHaveBeenCalledWith('dark')
    fireEvent.click(screen.getByRole('button', { name: 'System' }))
    expect(setTheme).toHaveBeenCalledWith('system')
  })

  it('reads the sidebar default from the cookie the shell uses', () => {
    document.cookie = 'controller_sidebar_collapsed=true; path=/'
    render(<PreferencesClient />)
    expect(pressed('Collapsed')).toBe('true')
    expect(pressed('Expanded')).toBe('false')
  })

  it('writes the sidebar default to that cookie', () => {
    render(<PreferencesClient />)
    expect(pressed('Expanded')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Collapsed' }))
    expect(document.cookie).toContain('controller_sidebar_collapsed=true')
    expect(pressed('Collapsed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Expanded' }))
    expect(document.cookie).toContain('controller_sidebar_collapsed=false')
  })
})
