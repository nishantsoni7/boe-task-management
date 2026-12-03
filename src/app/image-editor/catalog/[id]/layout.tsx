// THIS RECORD PAGE IS PREPARED ONCE, THEN SERVED FROM THE CACHE.
//
// Same recipe and same safety argument as src/app/tasks/[id]/layout.tsx: the page is a client component that
// reads its data in the browser with the signed-in person's own token, so what the server sends is identical for
// every reader. Nothing private is cached. Guard: src/lib/performance/recordPagesCached.test.ts.

export function generateStaticParams() {
  return []
}

export default function RecordLayout({ children }: { children: React.ReactNode }) {
  return children
}
