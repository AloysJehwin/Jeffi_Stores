import { sendQuota } from '../agent/guards'
import { effectiveLimits } from '../agent/limits'
import { OutreachBuildError, publish } from '../build'
import { recordEvent } from '../events'
import { alertLinksNotSent, sendPublishLinks } from './publish-links'
import { isRunning, readBuild, withContact, writeExtra } from './state'

// They said yes to going live while the site was still being designed (build.publishOrQueue set
// extra.build.publishWhenReady). When the run ends (a design exists, or it failed and the sketch goes out), this publishes it and sends the live link and
// the claim link through the same publish() and WhatsApp templates the publishSite tool uses. Once only: the flag is
// cleared under the contact's lock before anything is sent.

const errText = (err: unknown) => ((err as Error)?.message || 'unknown error').slice(0, 300)

async function setFlag(contactId: string, on: boolean): Promise<void> {
  await withContact(contactId, async (c, tx) => writeExtra(tx, c.id, { build: { ...readBuild(c.extra), publishWhenReady: on } })).catch(() => {})
}

export async function publishWhenBuilt(contactId: string): Promise<void> {
  const go = await withContact(contactId, async (c, tx) => {
    const b = readBuild(c.extra)
    // A failed design (the site AI down, say) goes live as the sketch, so a yes is never left waiting on a run that is over.
    if (!b.publishWhenReady || isRunning(b) || (!b.builtAt && b.state !== 'failed')) return false
    await writeExtra(tx, c.id, { build: { ...b, publishWhenReady: false } })
    return true
  })
  if (!go) return
  try {
    const r = await publish(contactId)
    await recordEvent(contactId, 'publish_when_ready', { actor: 'build', data: { liveUrl: r.liveUrl, design: r.design } })
    // Over the template limit the site is live and the links wait for the team, as for publishSite.
    if (await sendQuota(contactId, 'template', effectiveLimits(), new Date())) {
      await recordEvent(contactId, 'publish_links_held', { actor: 'build', data: { reason: 'template_limit' } })
      await alertLinksNotSent(contactId, 'template_limit')
    } else {
      // A link that did not go is on the timeline as publish_links_failed; the site is live either way.
      await sendPublishLinks(contactId, r, { actor: 'build', callId: null }).catch(() => null)
    }
    // After the links: a waiting run then sends one only when ours did not go (a second claim link voids the first).
    void import('../workflows/engine').then(m => m.emitSiteEvent(contactId, 'site.published')).catch(() => {})
  } catch (err) {
    // A follow-up or an edit holds the studio: try again when the next run ends.
    if (err instanceof OutreachBuildError && err.code === 'building') await setFlag(contactId, true)
    await recordEvent(contactId, 'publish_when_ready_failed', { actor: 'build', data: { error: errText(err), code: (err as { code?: string })?.code ?? null } }).catch(() => {})
  }
}
