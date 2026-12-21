// THIS PAGE IS PREPARED ONCE, THEN SERVED FROM THE CACHE (same recipe as src/app/my-incentive/pod/[userId]/layout.tsx).
//
// The page under this route is a client component that reads its content in the browser from /api/incentives/owner/docs/*,
// under the signed-in person's own session, so what the server sends is identical for every reader and holds no figure
// and no name. Nothing private is cached: the content arrives by a fetch with `Cache-Control: no-store`. Guard:
// src/lib/performance/recordPagesCached.test.ts.

export function generateStaticParams() {
  return []
}

export default function OwnerRecordLayout({ children }: { children: React.ReactNode }) {
  return children
}
