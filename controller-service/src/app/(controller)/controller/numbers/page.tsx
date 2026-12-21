import { redirect } from 'next/navigation'
import { controllerPageArea } from '@/lib/controller-auth/page'

// Numbers moved under Providers; old links and bookmarks land there.
export default async function NumbersPage() {
  await controllerPageArea('numbers')
  redirect('/providers/numbers')
}
