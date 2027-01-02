import { translatorFor } from '@jeffi/i18n'
import { loadMessages } from '@jeffi/i18n/load'
import { brandMark, shareCard } from '@controller/lib/ecom/share-card'
import { LOGO_FILE, pathOfCard } from '@controller/lib/ecom/seo'
import { appKey, findApp } from '@controller/app/(ecom)/ecom/apps'
import { sellChannel } from '@controller/app/(ecom)/ecom/sell/pages'
import { TOOLS } from '@controller/app/(ecom)/ecom/tools/registry'

export const dynamic = 'force-dynamic'

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** /share/<card>.png: the share card of one public page, and /share/logo.png, the brand mark. */
export async function GET(_request: Request, { params }: { params: Promise<{ card: string }> }) {
  const file = (await params).card
  if (file === LOGO_FILE) {
    return new Response(new Uint8Array(brandMark()), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' } })
  }
  const path = pathOfCard(file)
  if (!path) return new Response('Not found', { status: 404 })

  const t = translatorFor('en', await loadMessages('en', ['controller.ecom']), 'controller.ecom')
  const app = path.startsWith('/apps/') ? findApp(path.slice('/apps/'.length)) : undefined
  if (app) {
    const key = appKey(app.slug)
    return shareCard({ title: t(`apps.items.${key}.name`), text: t(`apps.items.${key}.headline`) })
  }
  if (path === '/sell') return shareCard({ title: t('sell.title'), text: t('sell.metaTitle') })
  if (path.startsWith('/sell/')) {
    const page = path.slice('/sell/'.length)
    const channel = sellChannel(page)
    return channel
      ? shareCard({ title: t('sell.sellOn', { channel: channel.name }), text: t(`sell.channels.${channel.id}.headline`) })
      : shareCard({ title: t(`sell.topics.${page}.name`), text: t(`sell.topics.${page}.headline`) })
  }
  const tool = TOOLS.find(x => path === `/tools/${x.slug}`)
  if (tool) return titled(t(`tools.${tool.key}.metaTitle`))
  if (path === '/pricing') return shareCard({ title: t('pricing.metaTitle') })
  if (path === '/partners') return titled(t('partners.metaTitle'))
  if (path === '/help') return titled(t('help.metaTitle'))
  if (path === '/apps') return shareCard({ title: t('apps.metaTitle') })
  if (path === '/tools') return titled(t('tools.metaTitle'))
  return shareCard({ title: `${t('site.home.heroLine1')}\n${t('site.home.heroLine2')}`, text: t('meta.homeTitle') })
}

// "GST calculator: add or remove GST" is a headline and a line under it.
function titled(title: string) {
  const at = title.indexOf(': ')
  return at > 0 ? shareCard({ title: title.slice(0, at), text: capital(title.slice(at + 2)) }) : shareCard({ title })
}
