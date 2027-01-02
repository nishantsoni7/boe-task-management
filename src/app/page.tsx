import { redirect } from 'next/navigation'

export default function RootPage() {
  // `start`: opening the app, as opposed to asking for All modules. Somebody on the Operations screen goes on to it from there.
  redirect('/modules?start=1')
}
