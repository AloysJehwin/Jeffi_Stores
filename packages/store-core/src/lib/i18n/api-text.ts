import { getTranslations } from 'next-intl/server'

// i18n-keys: admin.api.*
// i18n-keys: controller.api.*
type Values = Record<string, string | number>

async function apiText(namespace: 'admin.api' | 'controller.api', key: string, values?: Values): Promise<string> {
  const t = await getTranslations(namespace)
  return t(key, values)
}

/** A message an admin route sends back, in the caller's language: `await adminApi('unitNotFound')`. */
export const adminApi = (key: string, values?: Values) => apiText('admin.api', key, values)

// i18n-keys: admin.core.api.zod.*
/** The first issue of a zod error in the caller's language. A schema writes a code (`.min(1, 'gstUsername')`) and
 *  `admin.core` `api.zod.<code>` words it; any other text shows as written. */
export async function adminZod(error: { issues: readonly { message: string }[] }): Promise<string> {
  const message = error.issues[0]?.message
  if (!message) return adminApi('invalidRequest')
  const t = await getTranslations('admin.core')
  return t.has(`api.zod.${message}`) ? t(`api.zod.${message}`) : message
}

/** The same for the controller's routes, from `controller.api`. */
export const controllerApi = (key: string, values?: Values) => apiText('controller.api', key, values)
