import { redirect } from 'next/navigation'

// My profile became Settings; old links and bookmarks land there.
export default function ControllerProfilePage() {
  redirect('/settings')
}
