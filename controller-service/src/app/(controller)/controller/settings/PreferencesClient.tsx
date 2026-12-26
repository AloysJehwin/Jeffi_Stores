'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Monitor, Moon, Sun } from 'lucide-react'
import { Card } from '@/components/admin/kit/layout'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import PreferredLanguageField from '@/components/i18n/PreferredLanguageField'
import { useTheme } from '@/contexts/ThemeContext'

const COOKIE = 'controller_sidebar_collapsed'
type Theme = 'light' | 'dark' | 'system'
type Sidebar = 'expanded' | 'collapsed'

function readCollapsed(): boolean {
  const m = document.cookie.match(new RegExp(`(?:^|; )${COOKIE}=([^;]*)`))
  return m?.[1] === 'true'
}

/** The member's language (saved to their account), plus per-browser theme and sidebar default (the cookie the shell reads). */
export default function PreferencesClient() {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const { theme, setTheme } = useTheme()
  const [sidebar, setSidebar] = useState<Sidebar>('expanded')
  useEffect(() => setSidebar(readCollapsed() ? 'collapsed' : 'expanded'), [])

  const pickSidebar = (v: Sidebar) => {
    setSidebar(v)
    document.cookie = `${COOKIE}=${v === 'collapsed'}; path=/; max-age=31536000; SameSite=Lax`
  }

  return (
    <div className="space-y-5 max-md:space-y-4">
      <Card title={tc('language')}>
        <PreferredLanguageField className="max-w-sm" />
      </Card>
      <Card title={tc('theme.label')} hint={t('account.preferences.themeHint')}>
        <SegmentedControl<Theme>
          ariaLabel={tc('theme.label')}
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'light', label: <span className="inline-flex items-center gap-1.5"><Sun className="h-4 w-4" />{t('account.preferences.light')}</span> },
            { value: 'dark', label: <span className="inline-flex items-center gap-1.5"><Moon className="h-4 w-4" />{t('account.preferences.dark')}</span> },
            { value: 'system', label: <span className="inline-flex items-center gap-1.5"><Monitor className="h-4 w-4" />{t('account.preferences.system')}</span> },
          ]}
        />
      </Card>
      <Card title={t('account.preferences.sidebar')} hint={t('account.preferences.sidebarHint')}>
        <SegmentedControl<Sidebar>
          ariaLabel={t('account.preferences.sidebarLabel')}
          value={sidebar}
          onChange={pickSidebar}
          options={[
            { value: 'expanded', label: t('account.preferences.expanded') },
            { value: 'collapsed', label: t('account.preferences.collapsed') },
          ]}
        />
      </Card>
    </div>
  )
}
