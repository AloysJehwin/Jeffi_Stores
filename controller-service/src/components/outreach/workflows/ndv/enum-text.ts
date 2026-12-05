// A status or other enum value from data, in the viewer's language; shown as it is when the catalog does not know it.
// `t` is the controller.workflows translator.
// i18n-keys: controller.workflows.ndv.runStatus.*
// i18n-keys: controller.workflows.ndv.runSource.*
// i18n-keys: controller.workflows.ndv.stepStatus.*
// i18n-keys: controller.workflows.params.status.*
// i18n-keys: controller.workflows.params.toolEffect.*
export function enumText(t: object, group: string, value: string): string {
  const translate = t as unknown as { (key: string): string; has(key: string): boolean }
  const key = `${group}.${value}`
  return translate.has(key) ? translate(key) : value
}
