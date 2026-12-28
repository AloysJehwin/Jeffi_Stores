import 'server-only'
import { cssVarsRule, googleFontsHref, normalizeTheme, themeCssVars, topBlocks, type PageDoc, type ThemeTokens } from '@jeffi/site-blocks'
import CodeSection, { planSections } from '@/components/visitor/site/code/CodeSection'
import PhotoCredits from '@/components/visitor/site/PhotoCredits'
import { pageCredits } from '@/lib/ai/stock-credits'
import type { ShowcaseBusiness, ShowcaseContent } from '@/lib/showcase/types'
import { showcaseSiteData } from '@/lib/showcase/site-data'
import { contentCredits } from '@/lib/showcase/views'
import type { CompiledSection } from '@/lib/site/code/compile'
import { runWithSiteData } from '@/lib/site/data'
import { previewView } from '@controller/lib/showcase-builder/site'

// A Showcase page drawn as the live site draws it (showcase-service) over the given details and content, the lead form
// inert: the owner's previews and the look check's camera page draw the same thing.

export interface Drawn {
  page: PageDoc
  theme: ThemeTokens | null | undefined
  revised: { business: ShowcaseBusiness; content: ShowcaseContent }
  banner: string | null
}

export async function drawShowcase(shown: Drawn, siteTheme: ThemeTokens | null | undefined) {
  const { page, revised, banner } = shown
  const data = showcaseSiteData(previewView(revised))
  const theme = normalizeTheme(shown.theme ?? siteTheme ?? null)
  const css = `${cssVarsRule('.studio-preview.studio-preview', themeCssVars(theme))}
.studio-preview{font-family:var(--font-body),system-ui,sans-serif;background:var(--color-surface);color:var(--color-foreground);min-height:100vh}
html{scroll-behavior:smooth}`

  const blocks = topBlocks(page).filter(b => b.type === 'code_section' && b.props.compiled && !b.visibility?.hidden)
  // As the live page draws them (showcase-service): header and opening always, links only to sections that draw.
  const plan = await planSections(blocks.map(b => b.props.compiled as CompiledSection), data)
  const body = await runWithSiteData(data, async () => (
    <main>
      {blocks.map((b, i) => (
        <CodeSection key={b.id} section={b.props.compiled as CompiledSection} id={b.id} page="showcase" data={data} priority={i === 0} always={plan.always[i]} anchors={plan.anchors} />
      ))}
    </main>
  ))

  return (
    <>
      <link rel="stylesheet" href={googleFontsHref(theme)} />
      <style dangerouslySetInnerHTML={{ __html: css }} />
      {banner && (
        <div role="status" className="sticky top-0 z-50 px-4 py-2 text-center text-sm" style={{ background: '#1c1917', color: '#fafaf9' }}>
          {banner}
        </div>
      )}
      <div className="studio-preview">
        {body}
        <PhotoCredits credits={[...contentCredits(revised.content), ...pageCredits(page)]} className="px-4 py-4 text-center text-xs text-foreground-muted" />
      </div>
    </>
  )
}
