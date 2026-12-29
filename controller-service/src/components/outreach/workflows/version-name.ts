import type { useTranslations } from 'next-intl'

type Tw = ReturnType<typeof useTranslations<'controller.workflows'>>

/** "v3" for a published version. A test run freezes the draft as a negative version (-1, -2, ...): "draft test 16", never "v-16". */
export function versionName(version: number | null | undefined, tw: Tw): string {
  if (version == null) return '-'
  return version < 0 ? tw('versionName.test', { n: -version }) : tw('versionName.published', { n: version })
}
