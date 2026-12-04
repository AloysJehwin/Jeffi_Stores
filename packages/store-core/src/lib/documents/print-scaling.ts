/** Viewers default to "fit to page", which shrinks bars below a scannable width. */
export function printAtActualSize(doc: any) {
  if (doc._root?.data) doc._root.data.ViewerPreferences = doc.ref({ PrintScaling: 'None' })
}
