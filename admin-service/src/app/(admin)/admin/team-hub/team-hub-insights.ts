import { insightsLoader, weekdaySection, weeklySection, type InsightsConfig } from '@/components/admin/insights'
import { pageStats } from '@/components/admin/insights-pages/stats'

export function teamHubInsights(): InsightsConfig {
  return {
    title: 'Team chat',
    copy: { subject: 'team messages', unit: 'messages', noun: 'message', empty: 'No messages in this period.' },
    load: insightsLoader('/api/admin/team-hub/insights'),
    stats: s => pageStats(s),
    sections: [weekdaySection({ title: 'Messages by weekday' }), weeklySection({ title: 'Messages per week', half: true })],
  }
}
