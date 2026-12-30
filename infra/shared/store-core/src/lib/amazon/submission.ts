/** Amazon's own problems with a Listings Items submission (status INVALID or ERROR issues). */
export function submissionProblems(res: any): string[] {
  const issues: any[] = res?.issues ?? []
  const errors = issues.filter(i => String(i?.severity).toUpperCase() === 'ERROR').map(i => String(i?.message ?? i?.code ?? 'Amazon rejected the change'))
  if (errors.length) return errors
  return res?.status === 'INVALID' ? ['Amazon rejected the change'] : []
}
