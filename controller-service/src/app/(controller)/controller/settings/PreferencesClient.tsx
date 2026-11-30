'use client'

import { useEffect, useState } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import { Card } from '@/components/admin/kit/layout'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { useTheme } from '@/contexts/ThemeContext'

const COOKIE = 'controller_sidebar_collapsed'
type Theme = 'light' | 'dark' | 'system'
type Sidebar = 'expanded' | 'collapsed'

function readCollapsed(): boolean {
  const m = document.cookie.match(new RegExp(`(?:^|; )${COOKIE}=([^;]*)`))
  return m?.[1] === 'true'
}

/** Per-browser preferences: the theme and whether the sidebar starts collapsed (the cookie the shell reads on load). */
export default function PreferencesClient() {
  const { theme, setTheme } = useTheme()
  const [sidebar, setSidebar] = useState<Sidebar>('expanded')
  useEffect(() => setSidebar(readCollapsed() ? 'collapsed' : 'expanded'), [])

  const pickSidebar = (v: Sidebar) => {
    setSidebar(v)
    document.cookie = `${COOKIE}=${v === 'collapsed'}; path=/; max-age=31536000; SameSite=Lax`
  }

  return (
    <div className="space-y-5">
      <Card title="Theme" hint="Applies to the whole controller on this browser.">
        <SegmentedControl<Theme>
          ariaLabel="Theme"
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'light', label: <span className="inline-flex items-center gap-1.5"><Sun className="h-4 w-4" />Light</span> },
            { value: 'dark', label: <span className="inline-flex items-center gap-1.5"><Moon className="h-4 w-4" />Dark</span> },
            { value: 'system', label: <span className="inline-flex items-center gap-1.5"><Monitor className="h-4 w-4" />System</span> },
          ]}
        />
      </Card>
      <Card title="Sidebar" hint="How the sidebar looks when a page loads. The button in the top bar still toggles it.">
        <SegmentedControl<Sidebar>
          ariaLabel="Sidebar on load"
          value={sidebar}
          onChange={pickSidebar}
          options={[
            { value: 'expanded', label: 'Expanded' },
            { value: 'collapsed', label: 'Collapsed' },
          ]}
        />
      </Card>
    </div>
  )
}
