'use client'

import { useTranslations } from 'next-intl'
import { useTheme } from '@/contexts/ThemeContext'

export default function ThemeToggle({ variant = 'header' }: { variant?: 'header' | 'admin' }) {
  const { resolvedTheme, toggleTheme, mounted } = useTheme()
  const t = useTranslations('common')
  const isDark = mounted && resolvedTheme === 'dark'

  const baseClasses =
    'ui-btn inline-flex items-center justify-center rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-accent-500'
  const variantClasses =
    variant === 'admin'
      // theme-exempt: the admin variant sits on the dark admin bar, outside the storefront theme
      ? 'h-9 w-9 max-md:size-control text-white/70 hover:bg-white/10 hover:text-white'
      : 'p-2.5 min-w-[44px] min-h-[44px] text-foreground-secondary hover:bg-surface-secondary'

  return (
    <button
      onClick={toggleTheme}
      className={`${baseClasses} ${variantClasses}`}
      aria-label={isDark ? t('theme.toLight') : t('theme.toDark')}
    >
      {isDark ? (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 3v2.25m6.364.386l-1.591 1.591M21 12h-2.25m-.386 6.364l-1.591-1.591M12 18.75V21m-4.773-4.227l-1.591 1.591M5.25 12H3m4.227-4.773L5.636 5.636M15.75 12a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0z"
          />
        </svg>
      ) : (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M21.752 15.002A9.718 9.718 0 0118 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 003 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 009.002-5.998z"
          />
        </svg>
      )}
    </button>
  )
}
