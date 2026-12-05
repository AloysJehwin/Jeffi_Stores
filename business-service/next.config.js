const { baseConfig, withI18n } = require('../packages/store-core/next.base')

module.exports = withI18n(baseConfig({ app: 'business' }))
