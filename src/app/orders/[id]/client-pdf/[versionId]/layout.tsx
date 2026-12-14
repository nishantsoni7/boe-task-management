// THIS PRINT PAGE IS PREPARED ONCE, THEN SERVED FROM THE CACHE: the same recipe and safety argument as
// src/app/orders/[id]/layout.tsx. The page is a client component that reads its data in the browser under the
// signed-in person's own access, so what the server sends is identical for every reader. Guard:
// src/lib/performance/recordPagesCached.test.ts.

export function generateStaticParams() {
  return []
}

export default function RecordLayout({ children }: { children: React.ReactNode }) {
  return children
}
