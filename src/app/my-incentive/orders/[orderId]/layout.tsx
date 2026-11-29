// THIS RECORD PAGE IS PREPARED ONCE, THEN SERVED FROM THE CACHE (same recipe as src/app/my-payroll/[periodId]/layout.tsx).
//
// The pages under this route (one order's working, and its details form) are client components that read
// their data in the browser from /api/incentives/*, under the signed-in person's own session, so what the server
// sends is identical for every reader and holds no figure. Nothing private is cached: the figures arrive by a
// fetch with `Cache-Control: no-store`, and if anything under this route ever read cookies or headers on the
// server, Next would refuse to cache it. Guard: src/lib/performance/recordPagesCached.test.ts.

export function generateStaticParams() {
  return []
}

export default function RecordLayout({ children }: { children: React.ReactNode }) {
  return children
}
