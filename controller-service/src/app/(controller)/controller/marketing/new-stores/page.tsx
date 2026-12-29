import { controllerPageArea } from '@/lib/controller-auth/page'
import { PageBody } from '@/components/admin/kit/layout'
import { readSettings } from '@controller/lib/marketing/new-stores/settings'
import NewStoresClient from './NewStoresClient'

export const dynamic = 'force-dynamic'

// Marketing > New stores: what each way of reaching businesses brought, against the goal.
export default async function Page() {
  await controllerPageArea('marketing')
  // Only the name of the last tab depends on it.
  const hasGoal = await readSettings().then(s => !!s.goal, () => false)
  return (
    <PageBody>
      <NewStoresClient hasGoal={hasGoal} />
    </PageBody>
  )
}
