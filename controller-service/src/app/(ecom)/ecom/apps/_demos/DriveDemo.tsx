'use client'

import { useTranslations } from 'next-intl'
import { Upload, FolderOpen, Users, Images, FileText, Folder } from 'lucide-react'
import { type DemoStep } from './kit'
import { Bar, Chip, Film, Head, Press, Row, Show, Status } from './motion-a'
import { Avatar } from './motion-b'

const FILES = [
  { name: 'product-shoot-01.jpg', size: '2.4 MB' },
  { name: 'supplier-rates.pdf', size: '310 KB' },
  { name: 'festive-banner.png', size: '1.1 MB' },
]

export default function DriveDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'upload', label: t('apps.demos.drive.stepUpload'), icon: Upload },
    { id: 'folders', label: t('apps.demos.drive.stepFolders'), icon: FolderOpen },
    { id: 'share', label: t('apps.demos.drive.stepShare'), icon: Users },
    { id: 'gallery', label: t('apps.demos.drive.stepGallery'), icon: Images },
  ]
  const folders = [t('apps.demos.drive.invoices'), t('apps.demos.drive.quotations'), t('apps.demos.drive.packingSlips')]
  return (
    <Film steps={STEPS} beats={[4, 4, 4, 4]} caption={t('apps.demos.drive.caption')}>
      {(step, beat) => (
        <>
          {step === 'upload' && (
            <>
              <Head title={t('apps.demos.drive.myFiles')} right={<Chip>{t('apps.demos.drive.private')}</Chip>} />
              <div className="mb-3 rounded-2xl border-2 border-dashed border-border-secondary p-3 text-center text-sm text-foreground-secondary">{t('apps.demos.drive.dropHere')}</div>
              <div className="space-y-2">
                {FILES.map((f, i) => (
                  <Show key={f.name} when={beat > i} y={-14}>
                    <Row lead={<FileText className="h-5 w-5 shrink-0 ecom-accent-text" aria-hidden />} title={f.name} sub={f.size} right={beat > i + 1 || beat >= 4 ? <Chip tone="ok">{t('apps.demos.drive.uploaded')}</Chip> : <Bar pct={60} className="w-16" />} />
                  </Show>
                ))}
              </div>
            </>
          )}

          {step === 'folders' && (
            <>
              <Head title={t('apps.demos.drive.documents')} right={<Chip>{t('apps.demos.drive.alwaysUpToDate')}</Chip>} />
              <div className="space-y-2">
                {folders.map((name, i) => (
                  <Show key={name} when={beat > i} x={-16} y={0}>
                    <Row lead={<Folder className="h-5 w-5 shrink-0 ecom-accent-text" aria-hidden />} title={name} sub={t('apps.demos.drive.items', { count: [48, 12, 63][i] })} />
                  </Show>
                ))}
              </div>
              <Show when={beat >= 4} className="mt-3"><p className="text-sm text-foreground-secondary">{t('apps.demos.drive.trashNote')}</p></Show>
            </>
          )}

          {step === 'share' && (
            <>
              <Head title={t('apps.demos.drive.shareTitle', { name: 'supplier-rates.pdf' })} />
              <div className="space-y-2">
                <Row lead={<Avatar name="Priya S." tone={0} />} title="Priya S." sub={t('apps.demos.drive.staff')} right={<Status tone="ok" label={beat >= 2 ? t('apps.demos.drive.canEdit') : t('apps.demos.drive.canView')} />} />
                <Show when={beat >= 1}><Row lead={<Avatar name="Dev P." tone={1} />} title="Dev P." sub={t('apps.demos.drive.staff')} right={<Status tone="neutral" label={t('apps.demos.drive.canView')} />} /></Show>
                <Show when={beat >= 3}><Row lead={<Users className="h-5 w-5 shrink-0 ecom-accent-text" aria-hidden />} title={t('apps.demos.drive.roleSupport')} right={<Status tone="neutral" label={t('apps.demos.drive.canView')} />} /></Show>
              </div>
              <Show when={beat >= 4} className="mt-3"><p className="text-sm text-foreground-secondary">{t('apps.demos.drive.signedLinks')}</p></Show>
            </>
          )}

          {step === 'gallery' && (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <div className="w-full max-w-sm text-start"><Row lead={<FileText className="h-5 w-5 shrink-0 ecom-accent-text" aria-hidden />} title="festive-banner.png" sub={t('apps.demos.drive.private')} right={<Status tone={beat >= 3 ? 'ok' : 'neutral'} label={beat >= 3 ? t('apps.demos.drive.public') : t('apps.demos.drive.private')} />} /></div>
              <Show when={beat >= 1}><Press icon={Images} label={t('apps.demos.drive.addGallery')} done={beat >= 3} doneLabel={t('apps.demos.drive.addedGallery')} /></Show>
              <Show when={beat >= 4} className="max-w-xs"><p className="text-sm text-foreground-secondary">{t('apps.demos.drive.copyNote')}</p></Show>
            </div>
          )}
        </>
      )}
    </Film>
  )
}
