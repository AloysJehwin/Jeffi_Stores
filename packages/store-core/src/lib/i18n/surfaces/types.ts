export type Surface = {
  /** Catalog files this app's server code can translate from. */
  namespaces: readonly string[]
  /** Those the root layout also sends to the browser (a catalog, or a path inside one: `admin.marketing.insights`);
   *  a segment adds more with <IntlProvider namespaces>. */
  client: readonly string[]
}
