import { redirect } from 'next/navigation'

// Numbers moved under Providers; old links and bookmarks land there.
export default function NumbersPage() {
  redirect('/providers/numbers')
}
