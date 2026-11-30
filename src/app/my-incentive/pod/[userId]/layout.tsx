// THIS RECORD PAGE IS PREPARED ONCE, THEN SERVED FROM THE CACHE (same recipe as src/app/my-incentive/orders/[orderId]/layout.tsx).
//
// The page under this route is a client component that reads its data in the browser from /api/incentives/pod/*, under
// the signed-in person's own session, so what the server sends is identical for every reader and holds no figure and no
// name. Nothing private is cached: the figures arrive by a fetch with `Cache-Control: no-store`. Guard:
// src/lib/performance/recordPagesCached.test.ts.

export function generateStaticParams() {
  return []
}

export default function RecordLayout({ children }: { children: React.ReactNode }) {
  return children
}
