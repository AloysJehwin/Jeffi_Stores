import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { EXEC_STATUS_LABEL, REPEAT_LABEL, startedToast, type ExecStatus, type ExecutionRow, type Repeat } from './types'

// i18n-keys: controller.workflows.executions.status.*
// i18n-keys: controller.workflows.executions.repeat.*

/** The words for the value maps in types.ts and for the created-execution toast. */
export function useExecText() {
  const t = useTranslations('controller.workflows.executions')
  return useMemo(
    () => ({
      status: (s: ExecStatus): string => (t.has(`status.${s}`) ? t(`status.${s}`) : EXEC_STATUS_LABEL[s]),
      repeat: (r: Repeat): string => (t.has(`repeat.${r}`) ? t(`repeat.${r}`) : REPEAT_LABEL[r]),
      startedToast: (e: ExecutionRow, ok: string) => startedToast(e, ok, { noRun: t('toast.noRun'), partly: values => t('toast.partly', values) }),
    }),
    [t],
  )
}
