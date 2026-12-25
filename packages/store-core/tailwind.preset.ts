import type { Config } from 'tailwindcss'
import plugin from 'tailwindcss/plugin'
// Shared with the mobile app: packages/design-tokens is the only place a brand colour is defined.
import tokens from '@jeffi/design-tokens'

// A CSS-variable colour that honours `/NN` opacity modifiers. A plain `var(--x)` string can't, so
// `border-border-default/60` emitted nothing and rows fell back to preflight's gray-200 — a bright
// line in dark mode. Plain uses still get the bare variable; a modifier mixes it with transparent.
// (Tailwind runs colour functions at build time; its types only admit strings, hence the cast.)
const alpha = (variable: string) =>
  ((({ opacityValue }: { opacityValue?: string }) =>
    opacityValue === undefined || opacityValue.startsWith('var(')
      ? `var(${variable})`
      : `color-mix(in srgb, var(${variable}) calc(${opacityValue} * 100%), transparent)`) as unknown) as string

// Brand scales read `--c-<name>-<shade>` channels ("R G B") so a Site Builder theme can recolour a store at runtime;
// Tailwind's <alpha-value> keeps `/NN` modifiers working. The defaults below come from the design tokens.
const SCALES = { primary: tokens.primary, secondary: tokens.secondary, accent: tokens.accent } as Record<string, Record<string, string>>
const channelsOf = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(' ')
const scale = (name: string) =>
  Object.fromEntries(Object.keys(SCALES[name]).map(shade => [shade, `rgb(var(--c-${name}-${shade}) / <alpha-value>)`]))
const scaleDefaults = Object.fromEntries(
  Object.entries(SCALES).flatMap(([name, shades]) => Object.entries(shades).map(([shade, hex]) => [`--c-${name}-${shade}`, channelsOf(hex)]))
)

const CONTROL = 'var(--control-h, 32px)'
// Phones are narrower than md (768px): every button, field, select and tab is 44px tall there.
const PHONE = '@media (max-width: 767.98px)'

// Shared Tailwind theme; each app's tailwind.config.ts adds its own content globs.
const preset: Partial<Config> = {
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        primary: scale('primary'),
        secondary: scale('secondary'),
        accent: scale('accent'),
        surface: 'var(--color-surface)',
        'surface-elevated': 'var(--color-surface-elevated)',
        'surface-secondary': 'var(--color-surface-secondary)',
        foreground: 'var(--color-foreground)',
        'foreground-secondary': 'var(--color-foreground-secondary)',
        'foreground-muted': 'var(--color-foreground-muted)',
        'border-default': alpha('--color-border'),
        'border-secondary': alpha('--color-border-secondary'),
      },
      // Preflight's default border colour (a bare `border`, or a colour class that didn't resolve)
      // follows the theme instead of gray-200.
      borderColor: { DEFAULT: 'var(--color-border)' },
      // The one control size (docs/MOBILE_UI.md): --control-h is 44px on phones, 32px from md up (set below).
      height: { control: CONTROL, 'control-sm': CONTROL },
      width: { control: CONTROL },
      minHeight: { control: CONTROL },
      minWidth: { control: CONTROL },
      size: { control: CONTROL },
      fontFamily: {
        bebas: ['"Bebas Neue"', 'cursive'],
        inter: ['"Inter"', 'sans-serif'],
        display: ['var(--font-display)', 'Georgia', 'serif'],
      },
      fontSize: {
        xs: ['clamp(0.8rem, 0.79rem + 0.05vw, 0.83rem)', { lineHeight: '1rem' }],
        sm: ['clamp(0.9rem, 0.89rem + 0.05vw, 0.925rem)', { lineHeight: '1.25rem' }],
        base: ['clamp(0.9rem, 0.83rem + 0.31vw, 1rem)', { lineHeight: '1.5rem' }],
        lg: ['clamp(1rem, 0.92rem + 0.36vw, 1.125rem)', { lineHeight: '1.6' }],
        xl: ['clamp(1.1rem, 0.98rem + 0.53vw, 1.25rem)', { lineHeight: '1.55' }],
        '2xl': ['clamp(1.3rem, 1.1rem + 0.89vw, 1.5rem)', { lineHeight: '1.4' }],
        '3xl': ['clamp(1.55rem, 1.27rem + 1.24vw, 1.875rem)', { lineHeight: '1.3' }],
        '4xl': ['clamp(1.8rem, 1.4rem + 1.78vw, 2.25rem)', { lineHeight: '1.2' }],
        '5xl': ['clamp(2.1rem, 1.5rem + 2.67vw, 3rem)', { lineHeight: '1.1' }],
        '6xl': ['clamp(2.4rem, 1.5rem + 4vw, 3.75rem)', { lineHeight: '1.05' }],
      },
      keyframes: {
        'cart-pulse': {
          '0%': { transform: 'scale(1)' },
          '40%': { transform: 'scale(1.4)' },
          '100%': { transform: 'scale(1)' },
        },
        'heart-pulse': {
          '0%': { transform: 'scale(1)' },
          '50%': { transform: 'scale(1.3)' },
          '100%': { transform: 'scale(1)' },
        },
        'fade-in-up': {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'fade-in': {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        'toast-in': {
          '0%': { opacity: '0', transform: 'translateY(16px) scale(0.96)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'toast-out': {
          '0%': { opacity: '1', transform: 'translateY(0) scale(1)' },
          '100%': { opacity: '0', transform: 'translateY(8px) scale(0.96)' },
        },
        'slide-up': {
          '0%': { transform: 'translateY(100%)' },
          '100%': { transform: 'translateY(0)' },
        },
        shimmer: {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(100%)' },
        },
      },
      animation: {
        'cart-pulse': 'cart-pulse 500ms ease-out',
        'heart-pulse': 'heart-pulse 350ms ease-out',
        'fade-in-up': 'fade-in-up 250ms ease-out',
        'fade-in': 'fade-in 200ms ease-out',
        'toast-in': 'toast-in 250ms ease-out',
        'toast-out': 'toast-out 200ms ease-in forwards',
        'slide-up': 'slide-up 280ms cubic-bezier(0.32, 0.72, 0, 1)',
        shimmer: 'shimmer 2.5s ease-in-out infinite',
      },
    },
  },
  plugins: [
    plugin(({ addBase }) =>
      addBase({
        ':root': { ...scaleDefaults, ...tokens.cssVars('light'), '--control-h': '32px' },
        [PHONE]: { ':root': { '--control-h': '44px' } },
        '.dark': tokens.cssVars('dark'),
        '.light-scope': tokens.cssVars('light'),
      })
    ),
  ],
}

export default preset
