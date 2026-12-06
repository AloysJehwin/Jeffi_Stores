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

/** The same for the controller's routes, from `controller.api`. */
export const controllerApi = (key: string, values?: Values) => apiText('controller.api', key, values)
