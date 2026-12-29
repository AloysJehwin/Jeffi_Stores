const path = require('path')
const { getDefaultConfig } = require('expo/metro-config')
const { withNativeWind } = require('nativewind/metro')

const config = getDefaultConfig(__dirname)
// infra/shared/design-tokens, infra/shared/api-contracts (product sorts), infra/shared/i18n (languages and catalogs) and store-core's
// lib/shared (the app takes only address-formats.ts, which imports nothing but @jeffi/i18n) sit outside this project
// (shared with the web app); let Metro see them.
config.watchFolders = [
  ...(config.watchFolders ?? []),
  path.resolve(__dirname, '../../infra/shared/design-tokens'),
  path.resolve(__dirname, '../../infra/shared/api-contracts'),
  path.resolve(__dirname, '../../infra/shared/i18n'),
  path.resolve(__dirname, '../../infra/shared/store-core/src/lib/shared'),
]

// @jeffi/i18n is not installed here, and its `use-intl` import must come from this project's node_modules: the only
// ones an EAS build has, with the app's one copy of React.
const i18nEntry = path.resolve(__dirname, '../../infra/shared/i18n/src/index.ts')
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === '@jeffi/i18n') return { type: 'sourceFile', filePath: i18nEntry }
  if (moduleName === 'use-intl' || moduleName.startsWith('use-intl/')) {
    return context.resolveRequest({ ...context, originModulePath: __filename }, moduleName, platform)
  }
  return context.resolveRequest(context, moduleName, platform)
}

// inlineRem 16 = the browser root size, so text-sm / p-4 etc. match the storefront's pixel sizes.
module.exports = withNativeWind(config, { input: './global.css', inlineRem: 16 })
